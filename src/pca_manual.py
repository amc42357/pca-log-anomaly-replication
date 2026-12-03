"""Step-by-step principal component analysis and the PCA subspace anomaly detector.

Every step is exposed so it can be audited in the report:

    1. Centering           X_c = X - mean(X)
    2. (Optional) scaling  Z   = X_c / std(X)            -> PCA on the correlation matrix
    3. Covariance          S   = Z' Z / (n - 1)
    4. Eigendecomposition  S v_k = lambda_k v_k          (S symmetric -> numpy.linalg.eigh)
    5. Ordering            lambda_1 >= lambda_2 >= ... >= lambda_p
    6. Explained variance  lambda_k / sum(lambda); cumulative = partial sums
    7. Sign                v_k and -v_k are equally valid: fix a convention
    8. Scores              T = Z V
    9. SVD check           Z = U Sigma V'  ->  lambda_k = sigma_k^2 / (n - 1)

The detector of Xu et al. (2009, Sec. 5) splits the space into a normal subspace spanned by the
first k components and an abnormal (residual) subspace. A vector is anomalous when its squared
prediction error SPE = ||(I - P P') y||^2 exceeds the Q-statistic threshold of Jackson and
Mudholkar (1979), as written by Lakhina et al. (2004, p. 6 of the PDF).
"""
from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np
from scipy.stats import norm


@dataclass
class PCAResult:
    mean: np.ndarray
    scale: np.ndarray
    cov: np.ndarray
    eigval: np.ndarray
    eigvec: np.ndarray          # columns = components
    scores: np.ndarray
    var_ratio: np.ndarray
    var_cum: np.ndarray
    checks: dict = field(default_factory=dict)


def pca_manual(X, standardize: bool = False, center: bool = True, compute_scores: bool = True) -> PCAResult:
    """PCA of X (n observations x p variables), step by step.

    ``center=False`` reproduces the "second moment" variant (S = X'X / (n-1)) used when the data are
    assumed to be already centred; it is kept only for the sensitivity analysis.
    """
    X = np.asarray(X, dtype=float)
    n, p = X.shape
    mean = X.mean(axis=0) if center else np.zeros(p)               # step 1
    Xc = X - mean
    scale = Xc.std(axis=0, ddof=1) if standardize else np.ones(p)
    scale = np.where(scale > 0, scale, 1.0)                        # constant columns stay as they are
    Z = Xc / scale                                                 # step 2
    S = Z.T @ Z / (n - 1)                                          # step 3
    lam, V = np.linalg.eigh(S)                                     # step 4
    order = np.argsort(lam)[::-1]                                  # step 5
    lam, V = lam[order], V[:, order]
    lam = np.clip(lam, 0.0, None)                                  # numerical noise
    var_ratio = lam / lam.sum()                                    # step 6
    var_cum = np.cumsum(var_ratio)
    for k in range(p):                                             # step 7
        j = np.argmax(np.abs(V[:, k]))                             # largest loading is positive
        if V[j, k] < 0:
            V[:, k] *= -1.0
    checks = {"n": n, "p": p, "trace_S_minus_sum_lambda": float(abs(np.trace(S) - lam.sum())),
              "orthonormality_max_error": float(np.max(np.abs(V.T @ V - np.eye(p))))}
    T = np.empty((0, p))
    if compute_scores:
        T = Z @ V                                                  # step 8
        checks["scores_var_minus_lambda"] = float(np.max(np.abs(T.var(axis=0, ddof=1) - lam)))
        checks["reconstruction_max_error"] = float(np.max(np.abs(T @ V.T - Z)))
        if n <= 50_000:                                            # step 9 (SVD of the data matrix)
            sig = np.linalg.svd(Z, compute_uv=False)
            checks["lambda_eigh_minus_svd"] = float(np.max(np.abs(lam - sig**2 / (n - 1))))
    return PCAResult(mean, scale, S, lam, V, T, var_ratio, var_cum, checks)


def pca_weighted(X, w) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """PCA of a matrix given as distinct rows ``X`` repeated ``w`` times (frequency weights).

    Equivalent to ``pca_manual(np.repeat(X, w, axis=0))`` but works on the few hundred distinct
    rows, which makes the bootstrap cheap. Returns (mean, eigenvalues, eigenvectors).
    """
    X = np.asarray(X, dtype=float)
    w = np.asarray(w, dtype=float)
    n = w.sum()
    mean = (w[:, None] * X).sum(axis=0) / n
    Xc = X - mean
    S = (Xc * w[:, None]).T @ Xc / (n - 1)
    lam, V = np.linalg.eigh(S)
    order = np.argsort(lam)[::-1]
    return mean, np.clip(lam[order], 0.0, None), V[:, order]


def n_components_for(var_cum: np.ndarray, target: float = 0.95) -> int:
    """Smallest k whose cumulative explained variance reaches ``target`` (Xu et al., Table 5)."""
    return int(np.searchsorted(var_cum, target - 1e-12) + 1)


def q_statistic(eigval: np.ndarray, k: int, alpha: float = 0.001, c_alpha: float | None = None) -> float:
    """Jackson-Mudholkar threshold for the SPE at confidence 1 - alpha.

    phi_i = sum_{j>k} lambda_j^i,  h0 = 1 - 2 phi1 phi3 / (3 phi2^2),
    Q = phi1 [ c_a sqrt(2 phi2 h0^2) / phi1 + 1 + phi2 h0 (h0 - 1) / phi1^2 ]^(1/h0),
    with c_a the (1 - alpha) percentile of the standard normal (Lakhina et al., 2004).
    ``c_alpha`` overrides it (loglizer uses 3.2905, the two-sided value for alpha = 0.001).
    """
    lam = np.asarray(eigval, dtype=float)[k:]
    phi1, phi2, phi3 = (np.sum(lam**i) for i in (1, 2, 3))
    if phi1 <= 0:
        return 0.0
    h0 = 1.0 - 2.0 * phi1 * phi3 / (3.0 * phi2**2)
    c = norm.ppf(1.0 - alpha) if c_alpha is None else c_alpha
    inner = c * np.sqrt(2.0 * phi2 * h0**2) / phi1 + 1.0 + phi2 * h0 * (h0 - 1.0) / phi1**2
    return float(phi1 * inner ** (1.0 / h0))


def spe(Z: np.ndarray, V: np.ndarray, k: int) -> np.ndarray:
    """Squared prediction error ||(I - P P') z||^2 of every row of the centred matrix Z."""
    P = V[:, :k]
    resid = Z - (Z @ P) @ P.T
    return np.einsum("ij,ij->i", resid, resid)


def tfidf(X: np.ndarray, n_docs: float | None = None) -> np.ndarray:
    """Xu et al. (2009, Sec. 5): w_ij = y_ij * log(N / df_j), df_j = groups containing event j.

    ``n_docs`` defaults to the number of message groups (rows). Passing the number of event types
    reproduces the literal reading of the paper's formula, log(n / df_j), kept as a sensitivity case.
    """
    X = np.asarray(X, dtype=float)
    df = np.count_nonzero(X > 0, axis=0)
    N = X.shape[0] if n_docs is None else n_docs
    idf = np.log(N / np.maximum(df, 1))
    return X * idf


def l2_rows(X: np.ndarray) -> np.ndarray:
    """Normalise every row to unit Euclidean length ("normalized by vector length", Table 7)."""
    X = np.asarray(X, dtype=float)
    norms = np.linalg.norm(X, axis=1, keepdims=True)
    return X / np.where(norms > 0, norms, 1.0)


@dataclass
class Detection:
    k: int
    threshold: float
    spe: np.ndarray
    flagged: np.ndarray
    pca: PCAResult


def detect(X_fit: np.ndarray, X_eval: np.ndarray | None = None, *, var_target: float = 0.95,
           k: int | None = None, alpha: float = 0.001, c_alpha: float | None = None,
           center: bool = True, standardize: bool = False) -> Detection:
    """Fit the PCA subspace on ``X_fit`` and flag rows of ``X_eval`` (default: the same matrix)."""
    res = pca_manual(X_fit, standardize=standardize, center=center, compute_scores=False)
    kk = n_components_for(res.var_cum, var_target) if k is None else k
    thr = q_statistic(res.eigval, kk, alpha=alpha, c_alpha=c_alpha)
    X_eval = X_fit if X_eval is None else X_eval
    Z = (np.asarray(X_eval, float) - res.mean) / res.scale
    s = spe(Z, res.eigvec, kk)
    return Detection(kk, thr, s, s > thr, res)


def confusion(flagged: np.ndarray, y_true: np.ndarray) -> dict:
    """Precision, recall and F-measure as defined by He et al. (2016, p. 213)."""
    flagged, y_true = np.asarray(flagged, bool), np.asarray(y_true, bool)
    tp = int(np.sum(flagged & y_true))
    fp = int(np.sum(flagged & ~y_true))
    fn = int(np.sum(~flagged & y_true))
    precision = tp / (tp + fp) if tp + fp else 0.0
    recall = tp / (tp + fn) if tp + fn else 0.0
    f1 = 2 * precision * recall / (precision + recall) if precision + recall else 0.0
    return {"tp": tp, "fp": fp, "fn": fn, "precision": precision, "recall": recall, "f1": f1}
