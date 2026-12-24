"""Single entry point for the analysis: data -> replication -> sensitivity -> diagnosis.

Usage (from the repository root):
    python main.py                    # run every step in order
    python main.py --from replicate   # start at a later step (data already processed)
    python main.py --list             # show the steps and what each one writes
"""
from __future__ import annotations

import argparse
import hashlib
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent
ZIP = ROOT / "data" / "raw" / "HDFS_v1.zip"
ZIP_URL = "https://zenodo.org/api/records/8196385/files/HDFS_v1.zip/content"
ZIP_MD5 = "76a24b4d9a6164d543fb275f89773260"  # published by Zenodo, record 8196385

STEPS = [
    ("data", "src/data.py", "data/processed/hdfs_counts.npz, results/auditoria.json, table t1"),
    ("replicate", "src/replicate.py", "tables t2-t5, results/replica.json, figures f1-f4"),
    ("sensitivity", "src/sensitivity.py", "tables t6-t11 and t15, results/sensibilidad.json, figures f5-f6"),
    ("diagnosis", "src/raw_diagnosis.py", "tables t12-t14, results/diagnostico_raw.json"),
    ("web", "src/export_web.py", "web/data/scene.json (data of the 3D presentation)"),
]


def md5sum(path: Path) -> str:
    h = hashlib.md5()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def ensure_raw_data() -> None:
    """Download the Loghub HDFS_v1 archive if it is missing and check its MD5."""
    ZIP.parent.mkdir(parents=True, exist_ok=True)
    if not ZIP.exists():
        print(f">> downloading {ZIP_URL} (178 MiB)")
        urllib.request.urlretrieve(ZIP_URL, ZIP)
    digest = md5sum(ZIP)
    if digest != ZIP_MD5:
        sys.exit(f"MD5 mismatch for {ZIP.name}: {digest} != {ZIP_MD5}")
    print(f">> {ZIP.relative_to(ROOT)} OK (MD5 {digest})")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--from", dest="start", choices=[s[0] for s in STEPS], default="data",
                        help="first step to run (default: data)")
    parser.add_argument("--list", action="store_true", help="list the steps and exit")
    args = parser.parse_args()

    if args.list:
        for name, script, outputs in STEPS:
            print(f"{name:12s} {script:22s} -> {outputs}")
        return

    first = [s[0] for s in STEPS].index(args.start)
    if first == 0:
        ensure_raw_data()
    for name, script, _ in STEPS[first:]:
        t0 = time.perf_counter()
        print(f">> {name}: python {script}")
        subprocess.run([sys.executable, str(ROOT / script)], cwd=ROOT, check=True)
        print(f"   {name} done in {time.perf_counter() - t0:.1f} s")
    print(">> analysis finished; outputs are in results/ and figures/")


if __name__ == "__main__":
    main()
