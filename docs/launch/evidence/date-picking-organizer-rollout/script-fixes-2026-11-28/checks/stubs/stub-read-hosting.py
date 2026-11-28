"""Stub read-hosting.py for the capture checks (copied into the work folder under that name): copies
hosting-source.json to hosting-<label>.json beside itself, or, when FAIL_HOSTING exists beside it, fails
with long stdout and stderr between markers. The stderr holds a test address on the reserved domain
example.org, built at run time so that this file holds no address."""
import shutil, sys
from pathlib import Path
HERE = Path(__file__).resolve().parent
if (HERE / "FAIL_HOSTING").exists():
    print("HOSTING-STDOUT-START " + "o" * 3000 + " HOSTING-STDOUT-END")
    print("HOSTING-STDERR-START " + "h" * 5000 + " member" + chr(64) + "example.org HOSTING-STDERR-END", file=sys.stderr)
    sys.exit(7)
shutil.copy(HERE / "hosting-source.json", HERE / f"hosting-{sys.argv[1]}.json")
