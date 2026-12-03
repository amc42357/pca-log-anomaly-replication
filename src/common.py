"""Feature variants and the mapping between Loghub anomaly codes and Xu et al.'s Table 7 rows."""
from __future__ import annotations

import csv

import numpy as np

from pca_manual import l2_rows, tfidf
from utils import RAW

# Loghub's ``Type`` codes do not carry a description. The rows below are matched to Xu et al.'s
# Table 7 (PDF p. 12) by their counts: nine rows coincide exactly (row 1 as the sum of codes 5 and
# 12). This mapping is inferred by us; Loghub does not document it. Rows 9 and 11 cannot be told
# apart and are merged.
XU_ROW_TO_TYPES: dict[str, list[int]] = {
    "1": [5, 12], "2": [31], "3": [3], "4": [0], "5": [4], "6": [1], "7": [21], "8": [7], "10": [8],
}
MERGED_ROWS = "9+11"


def row_of_type(types: np.ndarray) -> np.ndarray:
    """Xu row label for every block ('' for normal blocks)."""
    out = np.full(types.shape, "", dtype=object)
    out[types >= 0] = MERGED_ROWS
    for row, codes in XU_ROW_TO_TYPES.items():
        out[np.isin(types, codes)] = row
    return out


def features(X: np.ndarray, variant: str) -> np.ndarray:
    """Feature matrices compared in the report.

    raw            event counts (Xu et al., "Raw")
    tfidf_l2       TF-IDF, then each row scaled to unit length (Xu et al., "TF-IDF")
    tfidf          TF-IDF only (what loglizer does before zero-mean centring)
    l2             unit-length rows without TF-IDF
    tfidf_literal  TF-IDF with log(n_event_types / df_j), the literal formula of the paper, then L2
    """
    X = np.asarray(X, dtype=float)
    if variant == "raw":
        return X
    if variant == "tfidf_l2":
        return l2_rows(tfidf(X))
    if variant == "tfidf":
        return tfidf(X)
    if variant == "l2":
        return l2_rows(X)
    if variant == "tfidf_literal":
        return l2_rows(tfidf(X, n_docs=X.shape[1]))
    raise ValueError(variant)


def event_labels() -> dict[str, str]:
    """Short readable label of every event id, taken from Loghub's template file."""
    path = RAW / "HDFS_v1" / "preprocessed" / "HDFS.log_templates.csv"
    labels = {}
    with open(path, newline="") as f:
        for r in csv.DictReader(f):
            text = " ".join(t.strip() for t in r["EventTemplate"].split("[*]") if t.strip())
            labels[r["EventId"]] = text.replace("BLOCK* ", "").replace("NameSystem ", "")
    return labels
