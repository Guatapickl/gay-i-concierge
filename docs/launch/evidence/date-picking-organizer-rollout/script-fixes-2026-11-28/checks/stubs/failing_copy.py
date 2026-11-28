"""Stub copy tool for the record checks: long stdout and stderr between markers, exit 5."""
import sys
print("COPY-STDOUT-START " + "c" * 3000 + " COPY-STDOUT-END")
print("COPY-STDERR-START " + "d" * 3000 + " COPY-STDERR-END", file=sys.stderr)
sys.exit(5)
