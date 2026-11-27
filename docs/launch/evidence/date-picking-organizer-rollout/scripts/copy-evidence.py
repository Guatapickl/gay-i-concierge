# Copy evidence files from the work folder into the repository's evidence folder. Text files must be
# strict UTF-8; colour codes are stripped from .log files; nothing is overwritten; a file holding any
# email address is not copied and the run fails. PNG files are copied as they are.
# Usage: python3 -I copy-evidence.py <work-dir> <evidence-dir> <src>[=<dest>] ...
import os, re, shutil, sys

work, ev = sys.argv[1], sys.argv[2]
ANSI = re.compile(r"\x1b\[[0-9;?]*[ -/]*[@-~]")
EMAIL = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
problems = []
for spec in sys.argv[3:]:
    src, _, dest = spec.partition("=")
    dest = dest or src
    s, d = os.path.join(work, src), os.path.join(ev, dest)
    if os.path.exists(d):
        problems.append(f"exists, not overwritten: {dest}")
        continue
    os.makedirs(os.path.dirname(d), exist_ok=True)
    if s.endswith(".png"):
        shutil.copy2(s, d)
        print("copied", dest)
        continue
    raw = open(s, "rb").read().decode("utf-8")  # strict: raises on invalid UTF-8
    text = ANSI.sub("", raw) if s.endswith(".log") else raw
    hits = EMAIL.findall(text)
    if hits:
        problems.append(f"email address in {src} ({len(hits)}), not copied")
        continue
    with open(d, "w", encoding="utf-8", newline="") as f:
        f.write(text)
    print("copied", dest, "(colour codes removed)" if text != raw else "")
if problems:
    print("\n".join(problems))
    sys.exit(1)
