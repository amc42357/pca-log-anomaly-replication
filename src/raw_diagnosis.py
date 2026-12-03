"""F3: why the Raw (count) detector diverges from Xu et al.'s Table 7 while TF-IDF + L2 matches it.

Evidence collected (all on the full HDFS_v1 matrix, alpha = 0.001, one-sided c_alpha):
  t12  per-row detections of the Raw detector for k = 3, 4, 5, for the 95 % rule after dropping
       event E2 (Table 5 of Xu et al. reports n = 28 columns, we have 29), and Xu et al.'s Raw column;
  t13  the write-path events of the anomalies of rows 2 and 3 vs normal blocks, and the share of
       their deviation from the mean that falls in the normal subspace (hence not in the SPE);
  t14  false positives of the Raw detector by the value of E2 ("Verification succeeded").

Outputs: results/t12_raw_filas, t13_raw_mecanismo, t14_raw_e2 (.csv/.tex), results/diagnostico_raw.json
"""
from __future__ import annotations

import json

import numpy as np
import pandas as pd

from common import MERGED_ROWS, XU_ROW_TO_TYPES, event_labels, row_of_type
from paper_reference import XU_ALPHA, XU_TABLE7, XU_TABLE7_FP, XU_TABLE7_TOTAL
from pca_manual import confusion, detect
from utils import RESULTS, load_counts, write_table

WRITE_PATH = ("E9", "E11", "E26")   # Received block / PacketResponder terminating / addStoredBlock


def main() -> None:
    d = load_counts()
    X, y, types = d["X"].astype(float), d["y"], d["types"]
    events = [str(e) for e in d["events"]]
    rows = row_of_type(types)
    keys = list(XU_ROW_TO_TYPES) + [MERGED_ROWS]
    j_e2 = events.index("E2")

    xu_raw = {str(r[0]): r[3] for r in XU_TABLE7}
    xu_raw[MERGED_ROWS] = xu_raw.pop("9") + xu_raw.pop("11")
    xu_vec = np.array([xu_raw[k] for k in keys])

    configs = {
        "k = 3": detect(X, k=3, alpha=XU_ALPHA),
        "k = 4 (95 %)": detect(X, alpha=XU_ALPHA),
        "k = 5": detect(X, k=5, alpha=XU_ALPHA),
        "sin E2, k = 3 (95 %)": detect(np.delete(X, j_e2, axis=1), alpha=XU_ALPHA),
    }
    out: dict = {"alpha": XU_ALPHA, "configs": {}}
    table = {"Fila": keys + ["Total VP", "FP"], "Raw Xu": list(xu_vec) + [XU_TABLE7_TOTAL["raw"],
                                                                         XU_TABLE7_FP["raw"]]}
    for name, det in configs.items():
        prof = np.array([int(det.flagged[rows == k].sum()) for k in keys])
        c = confusion(det.flagged, y)
        table[name] = list(prof) + [c["tp"], c["fp"]]
        out["configs"][name] = {"k": det.k, "Q": det.threshold, "per_row": dict(zip(keys, prof.tolist(),
                                                                                     strict=True)),
                                "tp": c["tp"], "fp": c["fp"], "f1": c["f1"],
                                "l1_distance_to_xu_rows": int(np.abs(prof - xu_vec).sum())}
    t12 = pd.DataFrame(table)
    t12_tex = t12.copy()
    for col in t12_tex.columns[1:]:
        t12_tex[col] = t12_tex[col].map(lambda v: f"{int(v):,}")
    write_table(t12_tex, "t12_raw_filas", align="lrrrrr")

    # --- mechanism: where the deviation of rows 2 and 3 lives -----------------------------------
    labels = event_labels()
    mech = []
    for e in WRITE_PATH + ("E3", "E4"):
        i = events.index(e)
        mech.append({"Evento": e, "Plantilla": labels[e], "Media normales": X[~y, i].mean(),
                     "Media fila 2": X[rows == "2", i].mean(), "Media fila 3": X[rows == "3", i].mean()})
    t13a = pd.DataFrame(mech)
    det4 = configs["k = 4 (95 %)"]
    V, mean = det4.pca.eigvec, det4.pca.mean
    share = {}
    for key in ("2", "3"):
        D = X[rows == key] - mean
        tot = np.einsum("ij,ij->i", D, D)
        share[key] = {}
        for k in (3, 4, 5):
            P = V[:, :k]
            proj = np.einsum("ij,ij->i", D @ P, D @ P)
            share[key][k] = float(np.median(proj / tot))
        share[key]["median_spe_over_Q_k4"] = float(np.median(det4.spe[rows == key] / det4.threshold))
    out["rows_2_3_share_of_deviation_in_normal_subspace"] = share
    out["raw_cp4_top_loadings"] = {events[i]: float(V[i, 3]) for i in np.argsort(-np.abs(V[:, 3]))[:4]}
    for key in ("2", "3"):
        t13a[f"% en subesp. normal, fila {key} (k=3/4/5)"] = ""
    t13a.loc[0, "% en subesp. normal, fila 2 (k=3/4/5)"] = " / ".join(
        f"{100 * share['2'][k]:.0f}" for k in (3, 4, 5))
    t13a.loc[0, "% en subesp. normal, fila 3 (k=3/4/5)"] = " / ".join(
        f"{100 * share['3'][k]:.0f}" for k in (3, 4, 5))
    t13a.to_csv(RESULTS / "t13_raw_mecanismo.csv", index=False)
    write_table(t13a.iloc[:, :5], "t13_raw_mecanismo", align="lp{5.2cm}rrr", float_fmt="{:.2f}")

    # --- E2 and the false positives of the Raw detector -----------------------------------------
    e2 = X[:, j_e2]
    e2rows = []
    for v in np.unique(e2[~y]):
        m = (~y) & (e2 == v)
        e2rows.append({"E2 (verificaciones)": int(v), "Bloques normales": int(m.sum()),
                       "FP k=4 (29 col.)": int(det4.flagged[m].sum()),
                       "FP sin E2": int(configs["sin E2, k = 3 (95 %)"].flagged[m].sum())})
    t14 = pd.DataFrame(e2rows)
    t14.to_csv(RESULTS / "t14_raw_e2.csv", index=False)
    write_table(t14.astype(object).map(lambda v: f"{int(v):,}"), "t14_raw_e2", align="rrrr")
    out["fp_by_e2"] = e2rows
    out["e2_template"] = labels["E2"]
    out["e2_variance_share_raw"] = float(det4.pca.cov[j_e2, j_e2] / np.trace(det4.pca.cov))
    (RESULTS / "diagnostico_raw.json").write_text(json.dumps(out, indent=2, default=float))
    print(t12.to_string())
    print(t13a.to_string())
    print(t14.to_string())
    print(json.dumps(share, indent=2))


if __name__ == "__main__":
    main()
