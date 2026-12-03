"""F2-F3: replicate Table 5, Table 7 (Xu et al., 2009) and Figure 9(a) (He et al., 2016).

Outputs
  results/validacion_sklearn.json   manual PCA vs scikit-learn on the real matrices
  results/t2_varianza.{csv,tex}     eigenvalues and explained variance (scree data)
  results/t3_tabla7.{csv,tex}       anomalies detected per Table 7 row, paper vs replication
  results/t4_metricas.{csv,tex}     precision / recall / F-measure, paper vs replication
  results/t5_cargas.{csv,tex}       loadings of the normal subspace (what each component means)
  results/replica.json              every number quoted in the report
  figures/f1_scree, f2_cargas, f3_spe, f4_tabla7
"""
from __future__ import annotations

import json

import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from sklearn.decomposition import PCA

from common import MERGED_ROWS, XU_ROW_TO_TYPES, event_labels, features, row_of_type
from paper_reference import (
    HE_FIG9_PCA_HDFS,
    XU_ALPHA,
    XU_TABLE5,
    XU_TABLE7,
    XU_TABLE7_FP,
    XU_TABLE7_TOTAL,
    xu_metrics,
)
from pca_manual import confusion, detect, pca_manual
from utils import RESULTS, SEED, TEXT_WIDTH_IN, load_counts, save_figure, setup_style, write_table

LOGLIZER_C_ALPHA = 3.2905   # loglizer's default (two-sided z for alpha = 0.001)


def validate_against_sklearn(M: np.ndarray, name: str) -> dict:
    res = pca_manual(M, compute_scores=False)
    sk = PCA(svd_solver="full").fit(M)
    p = M.shape[1]
    dot = np.abs(np.sum(res.eigvec.T * sk.components_, axis=1))   # |cos| between matching axes
    keep = res.var_ratio > 1e-10                                   # axes with non-null variance
    return {
        "matrix": name,
        "max_abs_diff_eigenvalues": float(np.max(np.abs(res.eigval - sk.explained_variance_))),
        "max_abs_diff_variance_ratio": float(np.max(np.abs(res.var_ratio - sk.explained_variance_ratio_))),
        "min_abs_cosine_components_nonnull": float(dot[keep][: min(p, 10)].min()),
        "trace_check": res.checks["trace_S_minus_sum_lambda"],
        "orthonormality_check": res.checks["orthonormality_max_error"],
    }


def main() -> None:
    setup_style()
    d = load_counts()
    X, y, types = d["X"].astype(float), d["y"], d["types"]
    events = [str(e) for e in d["events"]]
    labels = event_labels()
    rows = row_of_type(types)
    out: dict = {"seed": SEED}

    variants = {"raw": features(X, "raw"), "tfidf_l2": features(X, "tfidf_l2"), "tfidf": features(X, "tfidf")}
    out["validation"] = [validate_against_sklearn(M, n) for n, M in variants.items()]
    (RESULTS / "validacion_sklearn.json").write_text(json.dumps(out["validation"], indent=2))

    det_raw = detect(variants["raw"], alpha=XU_ALPHA)
    det_tfidf = detect(variants["tfidf_l2"], alpha=XU_ALPHA)
    det_he = detect(variants["tfidf"], alpha=XU_ALPHA, c_alpha=LOGLIZER_C_ALPHA)

    # --- Table 5: dimension n and components k at 95 % ---------------------------------------
    p = X.shape[1]
    t2 = pd.DataFrame({
        "Componente": np.arange(1, p + 1),
        "lambda (conteos)": det_raw.pca.eigval,
        "% var. (conteos)": 100 * det_raw.pca.var_ratio,
        "% acum. (conteos)": 100 * det_raw.pca.var_cum,
        "lambda (TF-IDF+L2)": det_tfidf.pca.eigval,
        "% var. (TF-IDF+L2)": 100 * det_tfidf.pca.var_ratio,
        "% acum. (TF-IDF+L2)": 100 * det_tfidf.pca.var_cum,
    })
    t2.to_csv(RESULTS / "t2_varianza.csv", index=False)
    write_table(t2.head(8), "t2_varianza", float_fmt="{:.4g}", csv=False)
    out["table5"] = {"paper": XU_TABLE5, "n_ours": p, "k_raw": det_raw.k, "k_tfidf_l2": det_tfidf.k,
                     "k_tfidf": det_he.k,
                     "var_cum_raw": det_raw.pca.var_cum[:8].round(4).tolist(),
                     "var_cum_tfidf_l2": det_tfidf.pca.var_cum[:8].round(4).tolist()}

    # --- Table 7: anomalies detected per row --------------------------------------------------
    t3_rows = []
    for row, desc, actual, raw, tf in XU_TABLE7:
        key = str(row)
        if key in ("9", "11"):
            continue
        m = rows == key
        t3_rows.append((key, desc, actual, int(m.sum()), raw, int(det_raw.flagged[m].sum()),
                        tf, int(det_tfidf.flagged[m].sum())))
    m = rows == MERGED_ROWS
    xu9, xu11 = XU_TABLE7[8], XU_TABLE7[10]
    t3_rows.append((MERGED_ROWS, "Receive block exception + other anomalies", xu9[2] + xu11[2],
                    int(m.sum()), xu9[3] + xu11[3], int(det_raw.flagged[m].sum()),
                    xu9[4] + xu11[4], int(det_tfidf.flagged[m].sum())))
    t3_rows.append(("", "Total", XU_TABLE7_TOTAL["actual"], int(y.sum()), XU_TABLE7_TOTAL["raw"],
                    int(det_raw.flagged[y].sum()), XU_TABLE7_TOTAL["tfidf"], int(det_tfidf.flagged[y].sum())))
    t3_rows.append(("FP", "Falsos positivos", np.nan, np.nan, XU_TABLE7_FP["raw"],
                    int(det_raw.flagged[~y].sum()), XU_TABLE7_FP["tfidf"], int(det_tfidf.flagged[~y].sum())))
    t3 = pd.DataFrame(t3_rows, columns=["Fila", "Anomalía (Xu et al.)", "Real Xu", "Real réplica",
                                        "Raw Xu", "Raw réplica", "TF-IDF Xu", "TF-IDF réplica"])
    t3_tex = t3.copy()
    for c in t3_tex.columns[2:]:
        t3_tex[c] = t3_tex[c].map(lambda v: "---" if pd.isna(v) else f"{int(v):,}")
    write_table(t3_tex, "t3_tabla7", align="llrrrrrr")
    t3.to_csv(RESULTS / "t3_tabla7.csv", index=False)
    out["table7_mapping_inferred"] = {"rows_to_loghub_type_codes": XU_ROW_TO_TYPES,
                                      "merged": MERGED_ROWS}
    exact = [r for r in t3_rows[:-3] if r[2] == r[3]]
    out["table7_rows_with_identical_actual_count"] = [r[0] for r in exact]
    out["table7_rows_with_identical_tfidf_detection"] = [r[0] for r in t3_rows[:-2] if r[6] == r[7]]

    # --- Precision / recall / F-measure --------------------------------------------------------
    rng = np.random.default_rng(SEED)
    train = np.zeros(len(y), bool)                     # loglizer's "uniform" 50 % split per class
    for cls in (True, False):
        idx = np.flatnonzero(y == cls)
        train[rng.choice(idx, size=len(idx) // 2, replace=False)] = True
    det_he_split = detect(variants["tfidf"][train], variants["tfidf"][~train], alpha=XU_ALPHA,
                          c_alpha=LOGLIZER_C_ALPHA)
    metric_rows = []

    def add(source, setting, met, k=np.nan):
        metric_rows.append((source, setting, k, met.get("tp", np.nan), met.get("fp", np.nan),
                            met["precision"], met["recall"], met["f1"]))

    add("Xu et al. (2009), Tabla 7", "Raw (conteos)", xu_metrics("raw"), XU_TABLE5["k"])
    add("Réplica", "Raw (conteos)", confusion(det_raw.flagged, y), det_raw.k)
    add("Xu et al. (2009), Tabla 7", "TF-IDF + L2", xu_metrics("tfidf"))
    add("Réplica", "TF-IDF + L2", confusion(det_tfidf.flagged, y), det_tfidf.k)
    add("He et al. (2016), Fig. 9(a)", "loglizer", HE_FIG9_PCA_HDFS)
    add("Réplica", "TF-IDF + centrado, c=3.2905", confusion(det_he.flagged, y), det_he.k)
    add("Réplica", "Ídem, 50 % entrenamiento, prueba", confusion(det_he_split.flagged, y[~train]),
        det_he_split.k)
    t4 = pd.DataFrame(metric_rows, columns=["Fuente", "Preprocesamiento", "k", "VP", "FP",
                                            "Precisión", "Exhaustividad", "F"])
    t4.to_csv(RESULTS / "t4_metricas.csv", index=False)
    t4_tex = t4.copy()
    for c in ("k", "VP", "FP"):
        t4_tex[c] = t4_tex[c].map(lambda v: "---" if pd.isna(v) else f"{int(v):,}")
    write_table(t4_tex, "t4_metricas", align="llrrrrrr", float_fmt="{:.3f}", csv=False)
    out["metrics"] = t4.replace({np.nan: None}).to_dict(orient="records")
    out["thresholds"] = {"raw": det_raw.threshold, "tfidf_l2": det_tfidf.threshold,
                         "tfidf_loglizer": det_he.threshold}

    # --- Loadings: what each retained component represents ------------------------------------
    k = det_tfidf.k
    V = det_tfidf.pca.eigvec[:, :k]
    load = pd.DataFrame(V, columns=[f"CP{j + 1}" for j in range(k)])
    load.insert(0, "Evento", events)
    load.insert(1, "Plantilla", [labels[e] for e in events])
    load.to_csv(RESULTS / "t5_cargas.csv", index=False)
    top_rows = []
    for j in range(k):
        order = np.argsort(-np.abs(V[:, j]))[:4]
        top_rows.append((f"CP{j + 1}", f"{100 * det_tfidf.pca.var_ratio[j]:.1f}",
                         "; ".join(f"{events[i]} ({V[i, j]:+.2f})" for i in order)))
    write_table(pd.DataFrame(top_rows, columns=["Componente", "% var.", "Eventos con mayor carga"]),
                "t5_cargas", align="lrp{10.5cm}")
    out["top_loadings_tfidf_l2"] = top_rows
    Vr = det_raw.pca.eigvec[:, :det_raw.k]
    out["top_loadings_raw"] = [
        (f"CP{j + 1}", "; ".join(f"{events[i]} ({Vr[i, j]:+.2f})" for i in np.argsort(-np.abs(Vr[:, j]))[:3]))
        for j in range(det_raw.k)]
    out["event_variance_share_raw"] = {
        events[i]: round(float(det_raw.pca.cov[i, i] / np.trace(det_raw.pca.cov)), 4)
        for i in np.argsort(-np.diag(det_raw.pca.cov))[:5]}
    (RESULTS / "replica.json").write_text(json.dumps(out, indent=2, default=float))

    # --- Figures --------------------------------------------------------------------------------
    fig, ax = plt.subplots(1, 2, figsize=(TEXT_WIDTH_IN, 2.5))
    for a, det, title in ((ax[0], det_raw, "Conteos (Raw)"), (ax[1], det_tfidf, "TF-IDF + L2")):
        comp = np.arange(1, p + 1)
        a.bar(comp, 100 * det.pca.var_ratio, color="#4C72B0", width=0.8, label="% de varianza")
        a.plot(comp, 100 * det.pca.var_cum, "o-", color="#C44E52", ms=2.5, lw=1, label="% acumulado")
        a.axhline(95, color="0.4", ls="--", lw=0.8)
        a.axvline(det.k + 0.5, color="0.4", ls=":", lw=0.8)
        a.text(det.k + 0.8, 50, f"k = {det.k}", fontsize=8)
        a.set_xlim(0.3, 12.7)
        a.set_xticks(range(1, 13))
        a.set_xlabel("Componente principal")
        a.set_title(title)
    ax[0].set_ylabel("% de la varianza total")
    ax[0].legend(loc="center right", frameon=False)
    save_figure(fig, "f1_scree")

    fig, ax = plt.subplots(figsize=(TEXT_WIDTH_IN, 3.1))
    show = np.flatnonzero(np.abs(V).max(axis=1) > 0.05)
    im = ax.imshow(V[show].T, cmap="RdBu_r", vmin=-1, vmax=1, aspect="auto")
    ax.set_yticks(range(k), [f"CP{j + 1} ({100 * det_tfidf.pca.var_ratio[j]:.0f} %)" for j in range(k)])
    ax.set_xticks(range(len(show)), [events[i] for i in show], rotation=90)
    ax.grid(False)
    for (r, c), v in np.ndenumerate(V[show].T):
        if abs(v) >= 0.3:
            ax.text(c, r, f"{v:.1f}", ha="center", va="center", fontsize=6,
                    color="white" if abs(v) > 0.6 else "black")
    fig.colorbar(im, ax=ax, shrink=0.8, label="carga")
    ax.set_title("Cargas del subespacio normal (TF-IDF + L2); eventos con |carga| > 0.05")
    save_figure(fig, "f2_cargas")

    fig, ax = plt.subplots(1, 2, figsize=(TEXT_WIDTH_IN, 2.5))
    for a, det, title in ((ax[0], det_raw, "Conteos (Raw)"), (ax[1], det_tfidf, "TF-IDF + L2")):
        s = np.log10(det.spe + 1e-12)
        bins = np.linspace(max(s.min(), -8), s.max(), 60)
        a.hist(s[~y], bins=bins, color="#4C72B0", alpha=0.7, label="normal", log=True)
        a.hist(s[y], bins=bins, color="#C44E52", alpha=0.7, label="anómalo", log=True)
        a.axvline(np.log10(det.threshold), color="k", ls="--", lw=1, label=r"$Q_\alpha$")
        a.set_xlabel(r"$\log_{10}$ SPE")
        a.set_title(title)
    ax[0].set_ylabel("bloques (escala log)")
    ax[1].legend(frameon=False, loc="upper right")
    save_figure(fig, "f3_spe")

    body = t3.iloc[:-2]
    fig, ax = plt.subplots(figsize=(TEXT_WIDTH_IN, 2.6))
    xpos = np.arange(len(body))
    w = 0.2
    bars = ((-1.5, "Raw Xu", "#B3C6E5"), (-0.5, "Raw réplica", "#4C72B0"),
            (0.5, "TF-IDF Xu", "#F1B6B7"), (1.5, "TF-IDF réplica", "#C44E52"))
    for off, col, color in bars:
        denom = body["Real Xu"] if col.endswith("Xu") else body["Real réplica"]
        ax.bar(xpos + off * w, body[col] / denom, width=w, color=color, label=col)
    ax.set_xticks(xpos, body["Fila"])
    ax.set_xlabel("Fila de la Tabla 7 de Xu et al. (2009)")
    ax.set_ylabel("detectadas / reales")
    ax.set_ylim(0, 1.15)
    ax.legend(ncol=4, frameon=False, loc="upper center", bbox_to_anchor=(0.5, 1.18))
    save_figure(fig, "f4_tabla7")

    print(json.dumps({k: out[k] for k in ("table5", "thresholds")}, indent=2, default=float))
    print(t3.to_string())
    print(t4.to_string())


if __name__ == "__main__":
    main()
