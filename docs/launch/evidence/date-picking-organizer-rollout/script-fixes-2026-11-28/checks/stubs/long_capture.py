"""Stub capture for the wrapper checks: 100 numbered output lines of 300 characters, 30 failed checks with
long names, a last line on stderr, exit 1 (a check failed). Accepts the capture's arguments."""
import argparse, json, sys
from pathlib import Path
p = argparse.ArgumentParser()
for a in ("--since", "--ready-by", "--until", "--out-dir", "--work", "--baseline-state", "--expect-revision", "--label"):
    p.add_argument(a)
a = p.parse_args()
print("CAPTURE-FIRST-LINE")
for i in range(1, 101):
    print(f"capture line {i:03d} " + "x" * 300)
failed = [f"check_{i:02d}_" + "y" * 90 for i in range(30)]
Path(a.out_dir).mkdir(parents=True, exist_ok=True)
Path(a.out_dir, "daily-jobs-first-runs.json").write_text(json.dumps({"verdict": "fail", "failed_checks": failed,
    "checks": [{"id": n, "ok": False} for n in failed], "jobs": {}}))
print("CAPTURE-LAST-LINE", file=sys.stderr)
sys.exit(1)
