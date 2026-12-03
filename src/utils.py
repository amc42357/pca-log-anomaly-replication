"""Shared paths, LaTeX table writer and figure style."""
from __future__ import annotations

from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "data" / "raw"
PROCESSED = ROOT / "data" / "processed"
RESULTS = ROOT / "results"
FIGURES = ROOT / "figures"
for _d in (RAW, PROCESSED, RESULTS, FIGURES):
    _d.mkdir(parents=True, exist_ok=True)

SEED = 20091011          # SOSP 2009 publication date; used by every random step
TEXT_WIDTH_IN = 6.3      # \linewidth of the report (16 cm)

_LATEX_ESCAPES = {"&": r"\&", "%": r"\%", "$": r"\$", "#": r"\#", "_": r"\_", "{": r"\{", "}": r"\}",
                  "~": r"\textasciitilde{}", "^": r"\textasciicircum{}"}


def latex_escape(text: str) -> str:
    return "".join(_LATEX_ESCAPES.get(c, c) for c in str(text))


def write_table(df: pd.DataFrame, name: str, align: str | None = None, float_fmt: str = "{:.3f}",
                csv: bool = True) -> None:
    """Write ``results/<name>.csv`` and a booktabs ``tabular`` in ``results/<name>.tex``.

    Pass ``csv=False`` when the caller already saved the complete table as CSV and ``df`` is only the
    trimmed or formatted version shown in the report.
    """
    if csv:
        df.to_csv(RESULTS / f"{name}.csv", index=False)
    align = align or ("l" + "r" * (df.shape[1] - 1))

    def fmt(v):
        if isinstance(v, (float, np.floating)):
            return "---" if np.isnan(v) else float_fmt.format(v)
        return latex_escape(v)

    lines = [rf"\begin{{tabular}}{{{align}}}", r"\toprule",
             " & ".join(latex_escape(c) for c in df.columns) + r" \\", r"\midrule"]
    lines += [" & ".join(fmt(v) for v in row) + r" \\" for row in df.itertuples(index=False)]
    lines += [r"\bottomrule", r"\end{tabular}"]
    (RESULTS / f"{name}.tex").write_text("\n".join(lines) + "\n")


def setup_style() -> None:
    plt.rcParams.update({
        "figure.dpi": 110, "savefig.dpi": 200, "font.size": 9, "axes.titlesize": 9,
        "axes.labelsize": 9, "legend.fontsize": 8, "xtick.labelsize": 8, "ytick.labelsize": 8,
        "axes.spines.top": False, "axes.spines.right": False, "axes.grid": True, "grid.alpha": 0.3,
    })


def save_figure(fig, name: str) -> None:
    fig.tight_layout()
    # No creation date in the files, so a rerun produces byte-identical figures.
    fig.savefig(FIGURES / f"{name}.pdf", bbox_inches="tight", metadata={"CreationDate": None})
    fig.savefig(FIGURES / f"{name}.png", bbox_inches="tight", metadata={"Software": None})
    plt.close(fig)


def load_counts() -> dict:
    """Load the matrix written by src/data.py."""
    z = np.load(PROCESSED / "hdfs_counts.npz", allow_pickle=False)
    return {k: z[k] for k in z.files}
