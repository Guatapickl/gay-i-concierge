"""Read-only: download the serving build's source archive and compare it with git commits.
Usage (from the task worktree): python3 compare-serving.py <build-id> <archive-gs-uri> <release-commit>
Prints the commits whose tree matches every archive file, and the archive-vs-release diff."""
import hashlib, io, json, os, subprocess, sys, zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
build_id, uri, release = sys.argv[1], sys.argv[2], sys.argv[3]
os.environ["CLOUDSDK_AUTH_CREDENTIAL_FILE_OVERRIDE"] = "/Volumes/Projects/gay-i-concierge/service-account.json"
dest = HERE / "serving-archive" / f"{build_id}.zip"
if not dest.exists():
    dest.write_bytes(subprocess.check_output(["gcloud", "storage", "cat", uri]))
blob = lambda data: hashlib.sha1(b"blob %d\0" % len(data) + data).hexdigest()
with zipfile.ZipFile(dest) as z:
    archive = {n: blob(z.read(n)) for n in z.namelist() if not n.endswith("/")}
print("archive", dest.name, "sha256", hashlib.sha256(dest.read_bytes()).hexdigest(), "files", len(archive))

def tree(commit):
    out = subprocess.check_output(["git", "ls-tree", "-r", "-z", commit]).decode("utf-8")
    rows = {}
    for entry in out.rstrip("\0").split("\0"):
        meta, path = entry.split("\t", 1)
        rows[path] = meta.split()[2]
    return rows

IGNORED_TOP = {"node_modules", ".git", "functions", "netlify", "Internal Communications", "docs", "Gayiclub.com redesign review", "tests", ".next", ".next-audit"}
def uploaded(path):
    top = path.split("/")[0]
    name = path.split("/")[-1]
    return not (top in IGNORED_TOP or name.endswith(".sql") or name.startswith(".env") or (name.startswith("service-account") and name.endswith(".json")) or name.endswith(".log"))

commits = subprocess.check_output(["git", "log", "--format=%H %cI %s", "--since=2026-11-01", release]).decode().splitlines()
matches = []
for line in commits:
    sha = line.split()[0]
    t = tree(sha)
    same = all(t.get(p) == h for p, h in archive.items())
    extra = sorted(p for p in t if uploaded(p) and p not in archive)
    if same and not extra:
        matches.append(line)
print("commits since 2026-11-01 whose uploadable tree equals the archive exactly:")
for m in matches:
    print("  ", m)
rel = tree(release)
changed = sorted(p for p, h in archive.items() if p in rel and rel[p] != h)
removed = sorted(p for p in archive if p not in rel)
added = sorted(p for p in rel if uploaded(p) and p not in archive)
report = {"build": build_id, "archive_files": len(archive), "release_commit": release, "matching_commits": matches,
          "release_vs_archive": {"changed": changed, "added": added, "removed": removed}}
(HERE / f"compare-{build_id}-vs-{release[:7]}.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
print(json.dumps(report["release_vs_archive"], indent=2))
