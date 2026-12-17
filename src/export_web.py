"""Export the data behind the interactive 3D presentation (``web/``).

Reads only the versioned table ``data/processed/distinct_vectors.csv`` (589 distinct event-count
vectors and their multiplicity), so it runs without downloading the raw logs. Every block with the
same vector gets the same features and the same SPE, so a PCA with frequency weights on the distinct
rows is exactly the PCA on the 575,061 blocks.

Writes ``web/data/scene.json`` and checks, before writing, that the counts it exports at
alpha = 0.001 equal the replication tables (results/t4_metricas.csv, results/t14_raw_e2.csv), also when they
are recomputed from the per-k tables the presentation uses for its sliders (k = 1..8).

    python src/export_web.py
"""
from __future__ import annotations

import csv
import json
import subprocess

import numpy as np

from paper_reference import XU_TABLE7_FP, XU_TABLE7_TOTAL
from pca_manual import n_components_for, q_statistic
from utils import PROCESSED, RAW, RESULTS, ROOT

OUT = ROOT / "web" / "data" / "scene.json"
ALPHAS = np.logspace(-5, -1, 41)   # slider range of the significance level; index 20 is 0.001
ALPHA_PAPER = 0.001
K_RANGE = range(1, 9)   # components of the normal subspace the presentation lets the audience explore
N_PC = 5                # principal components exported for the axis selector

# Counts the replication reports at alpha = 0.001 (README and results/t4, t8, t14).
EXPECTED = {
    "tfidf_l2": (16_763, 1_748),
    "raw29": (4_374, 14_496),
    "raw28": (10_173, 1_793),
    "raw29_k5": (10_360, 1_796),
}


def load_distinct() -> tuple[np.ndarray, np.ndarray, np.ndarray, list[str]]:
    with open(PROCESSED / "distinct_vectors.csv", newline="") as f:
        rows = list(csv.reader(f))
    header, body = rows[0], np.array(rows[1:], dtype=float)
    return body[:, 2:], body[:, 0], body[:, 1], header[2:]


def weighted_pca(F: np.ndarray, w: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Mean, eigenvalues and eigenvectors of the rows of F repeated w times (same sign rule as pca_manual)."""
    n = w.sum()
    mean = (w[:, None] * F).sum(axis=0) / n
    Fc = F - mean
    S = (Fc * w[:, None]).T @ Fc / (n - 1)
    lam, V = np.linalg.eigh(S)
    order = np.argsort(lam)[::-1]
    lam, V = np.clip(lam[order], 0.0, None), V[:, order]
    for k in range(V.shape[1]):
        j = np.argmax(np.abs(V[:, k]))
        if V[j, k] < 0:
            V[:, k] *= -1.0
    return mean, lam, V


def tfidf_l2(X: np.ndarray, w: np.ndarray) -> np.ndarray:
    """TF-IDF with document frequencies counted over blocks, then unit-length rows (common.features)."""
    df = (w[:, None] * (X > 0)).sum(axis=0)
    idf = np.log(w.sum() / np.maximum(df, 1))
    T = X * idf
    norms = np.linalg.norm(T, axis=1, keepdims=True)
    return T / np.where(norms > 0, norms, 1.0)


def variant(F: np.ndarray, w: np.ndarray, k: int | None = None) -> dict:
    mean, lam, V = weighted_pca(F, w)
    var_cum = np.cumsum(lam) / lam.sum()
    kk = n_components_for(var_cum) if k is None else k
    Z = F - mean
    P = V[:, :kk]
    resid = Z - (Z @ P) @ P.T
    spe = np.einsum("ij,ij->i", resid, resid)
    by_k = {}
    for kj in K_RANGE:   # SPE and the Q threshold for every k, so the sliders recount without approximations
        Pk = V[:, :kj]
        rk = Z - (Z @ Pk) @ Pk.T
        by_k[kj] = {"spe": sig(np.einsum("ij,ij->i", rk, rk)), "q": sig([q_statistic(lam, kj, alpha=a) for a in ALPHAS])}
    return {"k": kk, "lam": lam, "V": V, "var_cum": var_cum, "scores": Z @ V[:, :N_PC], "spe": spe,
            "q": [q_statistic(lam, kk, alpha=a) for a in ALPHAS], "q_paper": q_statistic(lam, kk, alpha=ALPHA_PAPER),
            "by_k": by_k}


def sig(values, digits: int = 6) -> list[float]:
    """Round to significant digits: a compact JSON that keeps every comparison against Q unchanged (checked)."""
    return [float(f"{x:.{digits}g}") for x in np.asarray(values, dtype=float)]


def counts(spe: np.ndarray, q: float, n: np.ndarray, anom: np.ndarray) -> tuple[int, int]:
    flagged = spe > q
    return int(anom[flagged].sum()), int((n - anom)[flagged].sum())


def event_labels(events: list[str]) -> dict[str, str]:
    """Readable template of every event, if the raw Loghub files were downloaded (main.py, step data)."""
    path = RAW / "HDFS_v1" / "preprocessed" / "HDFS.log_templates.csv"
    if not path.exists():
        return {}
    with open(path, newline="") as f:
        return {r["EventId"]: " ".join(t.strip() for t in r["EventTemplate"].split("[*]") if t.strip())
                for r in csv.DictReader(f) if r["EventId"] in events}


def table7_exact_rows() -> tuple[int, int]:
    """Rows of Table 7 where the TF-IDF replication equals the paper (results/t3_tabla7.csv)."""
    with open(RESULTS / "t3_tabla7.csv", newline="") as f:
        rows = [r for r in csv.DictReader(f) if r["Fila"] not in ("", "FP")]   # anomaly rows only
    return sum(float(r["TF-IDF Xu"]) == float(r["TF-IDF réplica"]) for r in rows), len(rows)


def he_metrics() -> dict:
    """He et al. (2016) Fig. 9(a) and the replication with a 50 % split (results/t4_metricas.csv)."""
    with open(RESULTS / "t4_metricas.csv", newline="") as f:
        rows = list(csv.DictReader(f))
    pick = lambda r: [round(float(r[c]), 3) for c in ("Precisión", "Exhaustividad", "F")]
    paper = next(r for r in rows if r["Fuente"].startswith("He et al."))
    repl = next(r for r in rows if r["Preprocesamiento"].startswith("Ídem, 50 %"))
    return {"paper": pick(paper), "replication": pick(repl)}


def git_commit() -> str:
    try:
        return subprocess.run(["git", "rev-parse", "--short", "HEAD"], cwd=ROOT, capture_output=True,
                              text=True, check=True).stdout.strip()
    except (OSError, subprocess.CalledProcessError):
        return "unknown"


def main() -> None:
    X, n, anom, events = load_distinct()
    e2 = events.index("E2")
    no_e2 = [j for j in range(X.shape[1]) if j != e2]
    variants = {
        "tfidf_l2": variant(tfidf_l2(X, n), n),
        "raw29": variant(X, n),
        "raw28": variant(X[:, no_e2], n),
        "raw29_k5": variant(X, n, k=5),
    }
    out_variants = {}
    assert abs(ALPHAS[20] - ALPHA_PAPER) < 1e-15
    for name, v in variants.items():
        tp, fp = counts(v["spe"], v["q_paper"], n, anom)
        if (tp, fp) != EXPECTED[name]:
            raise SystemExit(f"{name}: exported counts {tp}/{fp} differ from the replication {EXPECTED[name]}")
        bk = v["by_k"][v["k"]]   # the rounded per-k tables must give the same counts as the exact computation
        if counts(np.array(bk["spe"]), bk["q"][20], n, anom) != (tp, fp):
            raise SystemExit(f"{name}: rounded per-k tables change the counts at alpha = 0.001")
        out_variants[name] = {
            "k": v["k"],
            "var_cum": np.round(v["var_cum"], 6).tolist(),
            "q": np.round(v["q"], 8).tolist(),
            "q_paper": round(v["q_paper"], 8),
            "spe": np.round(v["spe"], 8).tolist(),
            "tp_fp_paper_alpha": [tp, fp],
            "by_k": {str(k): v["by_k"][k] for k in K_RANGE} if name != "raw29_k5" else None,
        }
    t = variants["tfidf_l2"]
    scale = float(np.abs(t["scores"][:, :3]).max())   # same scale as before for CP1-CP3; CP4-CP5 share it
    payload = {
        "generated_by": "src/export_web.py",
        "commit": git_commit(),
        "source": "data/processed/distinct_vectors.csv (Loghub HDFS_v1, Zenodo 10.5281/zenodo.8196385)",
        "totals": {"log_lines": 11_175_629, "blocks": int(n.sum()), "anomalous": int(anom.sum()),
                   "distinct_vectors": len(n), "event_types": len(events)},
        "paper": {"tfidf": [XU_TABLE7_TOTAL["tfidf"], XU_TABLE7_FP["tfidf"]],
                  "raw": [XU_TABLE7_TOTAL["raw"], XU_TABLE7_FP["raw"]], "actual": XU_TABLE7_TOTAL["actual"],
                  "k_counts": 4, "f_tfidf": 0.948, "message_types_text": 28},
        "table7_exact": list(table7_exact_rows()),
        "he2016": he_metrics(),
        "alphas": ALPHAS.tolist(),
        "alpha_paper": ALPHA_PAPER,
        "events": events,
        "event_labels": event_labels(events),
        "loadings_tfidf": np.round(t["V"][:, :N_PC].T, 4).tolist(),
        "pc_var": np.round(np.diff(np.concatenate([[0.0], t["var_cum"][:N_PC]])), 6).tolist(),
        "vectors": {
            "n": n.astype(int).tolist(),
            "anomalous": anom.astype(int).tolist(),
            "counts": X.astype(int).tolist(),
            "pc": np.round(t["scores"] / scale, 5).tolist(),   # PC1-PC5 of TF-IDF + L2 (PC1-PC3 span [-1, 1])
        },
        "variants": out_variants,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")))
    for name, v in out_variants.items():
        print(f"{name:9s} k={v['k']}  alpha=0.001: detected {v['tp_fp_paper_alpha'][0]:>6,}  false alarms {v['tp_fp_paper_alpha'][1]:>6,}")
    print(f">> {OUT.relative_to(ROOT)} ({OUT.stat().st_size / 1024:.0f} KiB)")


if __name__ == "__main__":
    main()
