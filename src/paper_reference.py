"""Figures reported by the replicated articles, transcribed from their PDFs with page and table.

Xu et al. (2009): author version, sosp09.pdf (16 pages). Page numbers below are the PDF pages;
the proceedings pages are 117-132 (DOI 10.1145/1629575.1629587).
He et al. (2016): ISSRE 2016, proceedings pages 207-218 (DOI 10.1109/ISSRE.2016.21); page numbers
below are the printed proceedings pages.
"""

XU_SOURCE = "Xu et al. (2009)"
HE_SOURCE = "He et al. (2016)"

# Xu et al. (2009), Sec. 6.3, PDF p. 11 and Table 6 (PDF p. 9).
XU_DATA = {
    "log_lines_total": 24_396_061,      # Table 6, HDFS row ("Total Log")
    "messages_with_blockid": 11_197_954,  # p. 11
    "message_types": 29,                # p. 11
    "distinct_blocks": 575_139,         # p. 11 (rows of Y_m)
    "distinct_vectors": 680,            # p. 11
    "ec2_nodes": 203,                   # p. 11
    "hours": 48,                        # p. 11
}

# Xu et al. (2009), Table 5 (PDF p. 8): HDFS message count feature.
XU_TABLE5 = {"n": 28, "k": 4, "var_target": 0.95}

# Xu et al. (2009), Sec. 5 (PDF p. 9): alpha = 0.001.
XU_ALPHA = 0.001

# Xu et al. (2009), Table 7 (PDF p. 12): anomalies labelled manually ("Actual") and detected by
# PCA on raw counts ("Raw") and on TF-IDF data normalised by vector length ("TF-IDF").
XU_TABLE7 = [
    # row, description, actual, raw, tfidf
    (1, "Namenode not updated after deleting block", 4297, 475, 4297),
    (2, "Write exception client give up", 3225, 3225, 3225),
    (3, "Write failed at beginning", 2950, 2950, 2950),
    (4, "Replica immediately deleted", 2809, 2803, 2788),
    (5, "Received block that does not belong to any file", 1240, 20, 1228),
    (6, "Redundant addStoredBlock", 953, 33, 953),
    (7, "Delete a block that no longer exists on data node", 724, 18, 650),
    (8, "Empty packet for block", 476, 476, 476),
    (9, "Receive block exception", 89, 89, 89),
    (10, "Replication Monitor timedout", 45, 37, 45),
    (11, "Other anomalies", 108, 91, 107),
]
XU_TABLE7_TOTAL = {"actual": 16916, "raw": 10217, "tfidf": 16808}
XU_TABLE7_FP = {"raw": 1797, "tfidf": 1746}   # false positives, Table 7 lower part

# He et al. (2016), Table I (p. 212) and Sec. IV-A (p. 212).
HE_DATA = {"log_messages": 11_175_629, "anomalies": 16_838, "event_count_vectors": 575_061,
           "event_types": 29}   # 29 event types: p. 213
# He et al. (2016), Sec. III-D-2 (p. 211): alpha = 0.001 and k at 95 % of the variance.
# He et al. (2016), Figure 9(a) (p. 214): PCA on HDFS.
HE_FIG9_PCA_HDFS = {"precision": 0.98, "recall": 0.67, "f1": 0.79}


def xu_metrics(which: str) -> dict:
    """Precision / recall / F-measure implied by Xu et al.'s Table 7 (our computation)."""
    tp = XU_TABLE7_TOTAL[which]
    fp = XU_TABLE7_FP[which]
    actual = XU_TABLE7_TOTAL["actual"]
    precision = tp / (tp + fp)
    recall = tp / actual
    return {"tp": tp, "fp": fp, "precision": precision, "recall": recall,
            "f1": 2 * precision * recall / (precision + recall)}
