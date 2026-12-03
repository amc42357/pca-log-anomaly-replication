"""F1: acquire, audit and reconstruct the HDFS_v1 event count matrix.

Steps
  1. Check the Loghub archive (MD5 published by Zenodo) and unpack it into data/raw/HDFS_v1/.
  2. Parse HDFS.log ourselves (src/log_parsing.py) -> block x event count matrix.
  3. Compare it, block by block, with Loghub's preprocessed Event_occurrence_matrix.csv.
  4. Attach the labels (anomaly_label.csv) and the anomaly type codes; save
     data/processed/hdfs_counts.npz (git-ignored) and data/processed/distinct_vectors.csv (versioned).
  5. Write results/auditoria.json and table t1 (our data vs the data described in the papers).
"""
from __future__ import annotations

import csv
import hashlib
import json
import sys
import time
import zipfile
from pathlib import Path

import numpy as np
import pandas as pd

from log_parsing import TemplateSet, parse_lines
from paper_reference import HE_DATA, XU_DATA, XU_TABLE5
from utils import PROCESSED, RAW, RESULTS, ROOT, write_table

ZIP = RAW / "HDFS_v1.zip"
ZIP_MD5 = "76a24b4d9a6164d543fb275f89773260"          # Zenodo record 8196385
ZIP_URL = "https://zenodo.org/api/records/8196385/files/HDFS_v1.zip/content"
UNPACKED = RAW / "HDFS_v1"


def md5sum(path: Path) -> str:
    h = hashlib.md5()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def ensure_raw() -> None:
    if not ZIP.exists():
        sys.exit(f"Missing {ZIP}. Download it with:\n  curl -L -o '{ZIP}' {ZIP_URL}")
    digest = md5sum(ZIP)
    if digest != ZIP_MD5:
        sys.exit(f"MD5 mismatch for {ZIP}: {digest} != {ZIP_MD5}")
    if not (UNPACKED / "HDFS.log").exists():
        with zipfile.ZipFile(ZIP) as z:
            members = [m for m in z.namelist() if not m.endswith(".npz")]   # .npz is not needed
            z.extractall(UNPACKED, members=members)


def main() -> None:
    t0 = time.time()
    ensure_raw()
    pre = UNPACKED / "preprocessed"
    with open(pre / "HDFS.log_templates.csv", newline="") as f:
        pairs = [(r["EventId"], r["EventTemplate"]) for r in csv.DictReader(f)]
    templates = TemplateSet.from_pairs(pairs)

    with open(UNPACKED / "HDFS.log", encoding="utf-8", errors="replace") as f:
        parsed = parse_lines(f, templates)
    print(f"parsed {parsed.n_lines:,} lines into {parsed.counts.shape} in {time.time() - t0:.0f} s")

    ref = pd.read_csv(pre / "Event_occurrence_matrix.csv")
    labels = pd.read_csv(pre / "anomaly_label.csv")
    events = [p[0] for p in pairs]
    ours = pd.DataFrame(parsed.counts, columns=events)
    ours.insert(0, "BlockId", parsed.block_ids)
    ours = ours.set_index("BlockId")
    ref_idx = ref.set_index("BlockId")
    common = ours.index.intersection(ref_idx.index)
    diff = (ours.loc[common, events].to_numpy() != ref_idx.loc[common, events].to_numpy()).any(axis=1)

    # Final matrix: our own parse, in Loghub's row order, with labels and type codes.
    X = ours.loc[ref["BlockId"], events].to_numpy(dtype=np.int32)
    y = (labels.set_index("BlockId").loc[ref["BlockId"], "Label"] == "Anomaly").to_numpy()
    types = ref["Type"].fillna(-1).astype(int).to_numpy()
    first_seen = ours.index.get_indexer(ref["BlockId"])           # order of first appearance in log
    np.savez_compressed(PROCESSED / "hdfs_counts.npz", X=X, y=y, types=types, first_seen=first_seen,
                        events=np.array(events), block_ids=ref["BlockId"].to_numpy().astype(str))

    uniq, inv, mult = np.unique(X, axis=0, return_inverse=True, return_counts=True)
    inv = inv.ravel()
    n_anom = np.bincount(inv, weights=y.astype(float), minlength=len(uniq)).astype(int)
    dv = pd.DataFrame(uniq, columns=events)
    dv.insert(0, "n_blocks", mult)
    dv.insert(1, "n_anomalous", n_anom)
    dv.sort_values("n_blocks", ascending=False).to_csv(PROCESSED / "distinct_vectors.csv", index=False)
    mixed = int(np.sum((n_anom > 0) & (n_anom < mult)))

    col_nonzero = int(np.sum(X.sum(axis=0) > 0))
    audit = {
        "zip_md5": ZIP_MD5,
        "log_lines": parsed.n_lines,
        "unmatched_lines": parsed.n_unmatched,
        "lines_without_block": parsed.n_without_block,
        "lines_with_several_blocks": parsed.n_multi_block,
        "blocks_parsed": int(len(ours)),
        "blocks_loghub": int(len(ref)),
        "blocks_in_both": int(len(common)),
        "blocks_with_different_vector": int(diff.sum()),
        "event_types": len(events),
        "event_types_nonzero": col_nonzero,
        "anomalous_blocks": int(y.sum()),
        "anomaly_rate": float(y.mean()),
        "distinct_vectors": int(len(uniq)),
        "distinct_vectors_with_mixed_labels": mixed,
        "total_event_count": int(X.sum()),
        "seconds": round(time.time() - t0, 1),
    }
    (RESULTS / "auditoria.json").write_text(json.dumps(audit, indent=2))

    rows = [
        ("Líneas de log con identificador de bloque", f"{XU_DATA['messages_with_blockid']:,}",
         f"{HE_DATA['log_messages']:,}", f"{parsed.n_lines:,}"),
        ("Bloques (filas de la matriz)", f"{XU_DATA['distinct_blocks']:,}",
         f"{HE_DATA['event_count_vectors']:,}", f"{len(ref):,}"),
        ("Tipos de evento (columnas)", f"{XU_DATA['message_types']} (Tabla 5: {XU_TABLE5['n']})",
         f"{HE_DATA['event_types']}", f"{len(events)}"),
        ("Bloques anómalos", "16,916", f"{HE_DATA['anomalies']:,}", f"{int(y.sum()):,}"),
        ("Vectores distintos", f"{XU_DATA['distinct_vectors']}", "---", f"{len(uniq)}"),
    ]
    t1 = pd.DataFrame(rows, columns=["Magnitud", "Xu et al. (2009)", "He et al. (2016)", "Esta réplica"])
    write_table(t1, "t1_datos", align="lrrr")
    print(json.dumps(audit, indent=2))
    print(f"wrote {PROCESSED.relative_to(ROOT)}/hdfs_counts.npz and distinct_vectors.csv")


if __name__ == "__main__":
    main()
