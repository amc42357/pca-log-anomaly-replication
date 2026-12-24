"""F3: diagnose the discrepancies and test the robustness of the replication.

Outputs
  results/t6_rejilla.{csv,tex}       design grid: weighting x normalisation x centring x c_alpha
  results/t7_k.{csv,tex}             number of retained components k = 1..12
  results/t8_columnas.{csv,tex}      Raw detector after dropping one event type (Table 5 says n = 28)
  results/t9_alfa.{csv,tex}          alpha: nominal vs observed false-alarm rate on normal blocks
  results/t10_corte.{csv,tex}        cross-section checks: permutation, chronological and random splits
  results/t11_bootstrap.{csv,tex}    block bootstrap of k, precision, recall and F
  results/t15_umbral.{csv,tex}       Q statistic vs the 99th percentile of the reconstruction error
  results/sensibilidad.json
  figures/f5_k, f6_alfa
"""
from __future__ import annotations

import json

import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from scipy.stats import norm

from common import XU_ROW_TO_TYPES, features, row_of_type
from paper_reference import XU_ALPHA, XU_TABLE7, XU_TABLE7_FP, XU_TABLE7_TOTAL
from pca_manual import confusion, detect, l2_rows, n_components_for, pca_manual, pca_weighted, q_statistic
from utils import RESULTS, SEED, TEXT_WIDTH_IN, load_counts, save_figure, setup_style, write_table

N_BOOT = 300


def metrics_row(det, y) -> dict:
    c = confusion(det.flagged, y)
    return {"k": det.k, "Q": det.threshold, "VP": c["tp"], "FP": c["fp"], "Precisión": c["precision"],
            "Exhaustividad": c["recall"], "F": c["f1"]}


def fmt_ints(df: pd.DataFrame, cols) -> pd.DataFrame:
    df = df.copy()
    for c in cols:
        df[c] = df[c].map(lambda v: "---" if pd.isna(v) else f"{int(v):,}")
    return df


def tfidf_fit_apply(X_fit: np.ndarray, X_eval: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """TF-IDF + L2 with the IDF estimated on the fitting blocks only (no look-ahead)."""
    df = np.count_nonzero(X_fit > 0, axis=0)
    idf = np.log(X_fit.shape[0] / np.maximum(df, 1))
    return l2_rows(X_fit * idf), l2_rows(X_eval * idf)


def main() -> None:
    setup_style()
    d = load_counts()
    X, y, types, first_seen = d["X"].astype(float), d["y"], d["types"], d["first_seen"]
    events = [str(e) for e in d["events"]]
    rows = row_of_type(types)
    out: dict = {"seed": SEED}
    c_one = float(norm.ppf(1 - XU_ALPHA))

    # --- t6 design grid ----------------------------------------------------------------------
    names = {"raw": "Conteos", "l2": "L2", "tfidf": "TF-IDF", "tfidf_l2": "TF-IDF + L2",
             "tfidf_literal": "TF-IDF literal + L2"}
    grid = []
    for v, label in names.items():
        M = features(X, v)
        for center in (True, False):
            for _c_name, c_val in (("una cola", None), ("loglizer", 3.2905)):
                det = detect(M, alpha=XU_ALPHA, c_alpha=c_val, center=center)
                grid.append({"Variables": label, "Centrado": "sí" if center else "no",
                             "c_alpha": f"{c_one if c_val is None else c_val:.4f}", **metrics_row(det, y)})
        det = detect(M, alpha=XU_ALPHA, standardize=True)
        grid.append({"Variables": label, "Centrado": "z (correl.)", "c_alpha": f"{c_one:.4f}",
                     **metrics_row(det, y)})
    t6 = pd.DataFrame(grid)
    t6.to_csv(RESULTS / "t6_rejilla.csv", index=False)
    write_table(fmt_ints(t6.drop(columns="Q"), ["k", "VP", "FP"]), "t6_rejilla", align="lllrrrrrr")
    out["grid"] = grid

    # --- t7 number of components -------------------------------------------------------------
    ks = []
    for v in ("raw", "tfidf_l2"):
        M = features(X, v)
        res = pca_manual(M, compute_scores=False)
        k95 = n_components_for(res.var_cum, 0.95)
        for k in range(1, 13):
            det = detect(M, k=k, alpha=XU_ALPHA)
            ks.append({"Variables": names[v], "k": k, "% acum.": 100 * res.var_cum[k - 1],
                       "k(95%)": "←" if k == k95 else "", **{a: b for a, b in metrics_row(det, y).items()
                                                             if a not in ("k",)}})
    t7 = pd.DataFrame(ks)
    t7.to_csv(RESULTS / "t7_k.csv", index=False)
    t7_tex = t7[t7["k"] <= 8].drop(columns="Q")
    write_table(fmt_ints(t7_tex, ["VP", "FP"]), "t7_k", align="lrrlrrrrr", float_fmt="{:.3f}", csv=False)

    fig, ax = plt.subplots(1, 2, figsize=(TEXT_WIDTH_IN, 2.4), sharey=True)
    for a, v in zip(ax, ("Conteos", "TF-IDF + L2"), strict=True):
        sub = t7[t7["Variables"] == v]
        a.plot(sub["k"], sub["Precisión"], "s-", ms=3, label="precisión")
        a.plot(sub["k"], sub["Exhaustividad"], "^-", ms=3, label="exhaustividad")
        a.plot(sub["k"], sub["F"], "o-", ms=3, color="k", label="F")
        k95 = int(sub.loc[sub["k(95%)"] == "←", "k"].iloc[0])
        a.axvline(k95, color="0.4", ls=":", lw=0.9)
        a.text(k95 + 0.2, 0.05, "95 %", fontsize=7)
        a.set_title(v)
        a.set_xlabel("k (componentes del subespacio normal)")
        a.set_xticks(range(1, 13))
    ax[0].set_ylabel("métrica")
    ax[0].legend(frameon=False, loc="lower right")
    save_figure(fig, "f5_k")

    # --- t8 dropping one column from the Raw detector ------------------------------------------
    xu_raw = {str(r[0]): r[3] for r in XU_TABLE7}
    xu_raw["9+11"] = xu_raw.pop("9") + xu_raw.pop("11")
    keys = list(XU_ROW_TO_TYPES) + ["9+11"]

    def raw_profile(det):
        return np.array([det.flagged[rows == key].sum() for key in keys])

    target = np.array([xu_raw[k] for k in keys])
    drop_rows = []
    base = detect(X, alpha=XU_ALPHA)
    drop_rows.append({"Columna omitida": "ninguna (n = 29)", **metrics_row(base, y),
                      "Distancia L1 a Xu": int(np.abs(raw_profile(base) - target).sum())})
    for j in range(X.shape[1]):
        det = detect(np.delete(X, j, axis=1), alpha=XU_ALPHA)
        drop_rows.append({"Columna omitida": events[j], **metrics_row(det, y),
                          "Distancia L1 a Xu": int(np.abs(raw_profile(det) - target).sum())})
    t8_all = pd.DataFrame(drop_rows)
    t8_all.to_csv(RESULTS / "t8_columnas.csv", index=False)
    t8 = pd.concat([t8_all.iloc[:1], t8_all.iloc[1:].sort_values("Distancia L1 a Xu").head(6)])
    xu_line = pd.DataFrame([{"Columna omitida": "Xu et al. (2009), Tablas 5 y 7", "k": 4, "Q": np.nan,
                             "VP": XU_TABLE7_TOTAL["raw"], "FP": XU_TABLE7_FP["raw"],
                             "Precisión": np.nan, "Exhaustividad": np.nan, "F": np.nan,
                             "Distancia L1 a Xu": 0}])
    t8 = pd.concat([xu_line, t8])
    write_table(fmt_ints(t8.drop(columns=["Q", "Precisión", "Exhaustividad"]),
                         ["k", "VP", "FP", "Distancia L1 a Xu"]), "t8_columnas", align="lrrrrr", csv=False)
    out["column_drop_best"] = t8.iloc[2:].to_dict(orient="records")

    # --- t9 alpha and the Gaussian assumption ---------------------------------------------------
    alphas = [0.05, 0.01, 0.001, 1e-4, 1e-5]
    arows = []
    for v in ("raw", "tfidf_l2"):
        M = features(X, v)
        for a in alphas:
            det = detect(M, alpha=a)
            arows.append({"Variables": names[v], "alfa": a, **metrics_row(det, y),
                          "FP / normales": float(det.flagged[~y].mean())})
    t9 = pd.DataFrame(arows)
    t9.to_csv(RESULTS / "t9_alfa.csv", index=False)
    t9_tex = t9.drop(columns=["Q", "k"]).copy()
    t9_tex["alfa"] = t9_tex["alfa"].map(lambda a: f"{a:g}")
    t9_tex["FP / normales"] = t9_tex["FP / normales"].map(lambda a: f"{a:.4f}")
    write_table(fmt_ints(t9_tex, ["VP", "FP"]), "t9_alfa", align="lrrrrrrr")
    fig, ax = plt.subplots(figsize=(TEXT_WIDTH_IN * 0.55, 2.4))
    for v, mk in (("Conteos", "o-"), ("TF-IDF + L2", "s-")):
        sub = t9[t9["Variables"] == v]
        ax.loglog(sub["alfa"], sub["FP / normales"].clip(lower=1e-6), mk, ms=3, label=v)
    ax.loglog(alphas, alphas, "k--", lw=0.8, label="nominal (FP = α)")
    ax.set_xlabel(r"$\alpha$ nominal")
    ax.set_ylabel("tasa de falsas alarmas observada")
    ax.legend(frameon=False, fontsize=7)
    save_figure(fig, "f6_alfa")

    # --- t10 cross-section, not time series ------------------------------------------------------
    rng = np.random.default_rng(SEED)
    M = features(X, "tfidf_l2")
    res = pca_manual(M, compute_scores=False)
    perm = rng.permutation(len(M))
    res_p = pca_manual(M[perm], compute_scores=False)
    out["permutation_max_eigen_diff"] = float(np.max(np.abs(res.eigval - res_p.eigval)))
    crows = [{"Ajuste": "Todos los bloques (Xu et al.)", "Evaluación": "los mismos",
              **metrics_row(detect(M, alpha=XU_ALPHA), y)}]
    crows.append({"Ajuste": "Filas permutadas al azar", "Evaluación": "los mismos",
                  **metrics_row(detect(M[perm], alpha=XU_ALPHA), y[perm])})
    order = np.argsort(first_seen)
    half = len(order) // 2
    early, late = order[:half], order[half:]
    for fit_idx, ev_idx, a, b in ((early, late, "Primera mitad cronológica", "segunda mitad"),
                                  (late, early, "Segunda mitad cronológica", "primera mitad")):
        Mf, Me = tfidf_fit_apply(X[fit_idx], X[ev_idx])
        crows.append({"Ajuste": a, "Evaluación": b, **metrics_row(detect(Mf, Me, alpha=XU_ALPHA), y[ev_idx])})
    idx = rng.permutation(len(X))
    fit_idx, ev_idx = idx[:half], idx[half:]
    Mf, Me = tfidf_fit_apply(X[fit_idx], X[ev_idx])
    crows.append({"Ajuste": "Mitad al azar", "Evaluación": "otra mitad",
                  **metrics_row(detect(Mf, Me, alpha=XU_ALPHA), y[ev_idx])})
    normal = np.flatnonzero(~y)
    Mf, Me = tfidf_fit_apply(X[normal], X)
    crows.append({"Ajuste": "Sólo bloques normales", "Evaluación": "todos",
                  **metrics_row(detect(Mf, Me, alpha=XU_ALPHA), y)})
    t10 = pd.DataFrame(crows)
    t10.to_csv(RESULTS / "t10_corte.csv", index=False)
    write_table(fmt_ints(t10.drop(columns="Q"), ["k", "VP", "FP"]), "t10_corte", align="llrrrrrr")
    out["anomaly_rate_early_late"] = [float(y[early].mean()), float(y[late].mean())]

    # --- t11 bootstrap over blocks ---------------------------------------------------------------
    cells, _, cell_n = np.unique(np.column_stack([X, y]), axis=0, return_inverse=True,
                                       return_counts=True)
    Xc, yc = cells[:, :-1], cells[:, -1].astype(bool)
    boot = []
    for _ in range(N_BOOT):
        w = rng.multinomial(len(X), cell_n / cell_n.sum()).astype(float)
        for v in ("raw", "tfidf_l2"):
            if v == "raw":
                F = Xc
            else:
                present = w > 0
                df = ((Xc > 0) * w[:, None]).sum(axis=0)
                idf = np.log(w.sum() / np.maximum(df, 1))
                F = l2_rows(Xc * idf)
                F[~present] = 0.0
            mean, lam, V = pca_weighted(F[w > 0], w[w > 0])
            k = n_components_for(np.cumsum(lam) / lam.sum(), 0.95)
            thr = q_statistic(lam, k, alpha=XU_ALPHA)
            Z = F - mean
            P = V[:, :k]
            r = Z - Z @ P @ P.T
            flag = np.einsum("ij,ij->i", r, r) > thr
            tp = float(w[flag & yc].sum())
            fp = float(w[flag & ~yc].sum())
            pos = float(w[yc].sum())
            prec = tp / (tp + fp) if tp + fp else 0.0
            rec = tp / pos
            boot.append({"Variables": names[v], "k": k, "Precisión": prec, "Exhaustividad": rec,
                         "F": 2 * prec * rec / (prec + rec) if prec + rec else 0.0})
    bdf = pd.DataFrame(boot)
    bdf.to_csv(RESULTS / "t11_bootstrap_replicas.csv", index=False)
    summ = []
    for v in ("Conteos", "TF-IDF + L2"):
        sub = bdf[bdf["Variables"] == v]
        kv = sub["k"].value_counts(normalize=True).sort_index()
        summ.append({"Variables": v, "k (frecuencia)": ", ".join(f"{int(a)}: {b:.0%}" for a, b in kv.items()),
                     **{f"{m} [2.5 %, 97.5 %]": f"{sub[m].median():.3f} [{sub[m].quantile(.025):.3f}, "
                        f"{sub[m].quantile(.975):.3f}]" for m in ("Precisión", "Exhaustividad", "F")}})
    t11 = pd.DataFrame(summ)
    t11.to_csv(RESULTS / "t11_bootstrap.csv", index=False)
    write_table(t11, "t11_bootstrap", align="lp{2.6cm}lll")
    out["bootstrap"] = summ
    out["n_boot"] = N_BOOT

    # --- t15 parametric threshold (Q) vs empirical threshold (99th percentile) ---------------------
    # The SPE is the squared reconstruction error of a block from its k scores, so sorting by either
    # gives the same order and only the cut-off changes.
    trows = []
    for v in ("raw", "tfidf_l2"):
        det = detect(features(X, v), alpha=XU_ALPHA)
        p99 = float(np.quantile(det.spe, 0.99))
        for label, thr in (("Q (α = 0.001)", det.threshold), ("percentil 99", p99)):
            flagged = det.spe > thr
            c = confusion(flagged, y)
            trows.append({"Variables": names[v], "Umbral": label, "Valor": thr,
                          "% marcado": 100 * float(flagged.mean()), "VP": c["tp"], "FP": c["fp"],
                          "Precisión": c["precision"], "Exhaustividad": c["recall"], "F": c["f1"]})
    t15 = pd.DataFrame(trows)
    t15.to_csv(RESULTS / "t15_umbral.csv", index=False)
    write_table(fmt_ints(t15, ["VP", "FP"]), "t15_umbral", align="llrrrrrrr", csv=False)
    out["threshold_q_vs_p99"] = trows
    (RESULTS / "sensibilidad.json").write_text(json.dumps(out, indent=2, default=float))
    for t in (t6, t7, t8, t9, t10, t11, t15):
        print(t.to_string(max_colwidth=60))
        print()
    print("permutation diff", out["permutation_max_eigen_diff"], "anomaly rate early/late",
          out["anomaly_rate_early_late"])


if __name__ == "__main__":
    main()
