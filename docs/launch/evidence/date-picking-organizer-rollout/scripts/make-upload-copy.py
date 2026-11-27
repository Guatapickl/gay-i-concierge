# Make the copy Firebase App Hosting would receive: a clean copy of a commit minus that commit's own
# firebase.json apphosting.ignore list, each pattern matched against every part of a path (the model
# that matched the real upload of build-2026-11-27-002 exactly: compare-upload-build-2026-11-27-002.json).
# Usage: python3 -I make-upload-copy.py <clean-copy-dir> <new-dest-dir> <summary.json>
import fnmatch, json, os, shutil, sys
src, dest, out = sys.argv[1:4]
patterns = json.load(open(os.path.join(src, "firebase.json"), encoding="utf-8"))["apphosting"]["ignore"]
if os.path.exists(dest):
    sys.exit(f"{dest} exists; refusing to overwrite")
def ignored_by(rel):
    for pat in patterns:
        if any(fnmatch.fnmatchcase(seg, pat) for seg in rel.split(os.sep)):
            return pat
    return None
kept, dropped = 0, {}
for d, _, fs in os.walk(src):
    for f in fs:
        p = os.path.join(d, f)
        rel = os.path.relpath(p, src)
        pat = ignored_by(rel)
        if pat:
            dropped[pat] = dropped.get(pat, 0) + 1
            continue
        target = os.path.join(dest, rel)
        os.makedirs(os.path.dirname(target), exist_ok=True)
        shutil.copy2(p, target)
        kept += 1
res = {"source": src, "copy": dest, "ignore": patterns, "files_kept": kept, "dropped_by_pattern": dict(sorted(dropped.items())),
       "scripts_in_copy": os.path.exists(os.path.join(dest, "scripts")), "tests_in_copy": os.path.exists(os.path.join(dest, "tests")),
       "docs_in_copy": os.path.exists(os.path.join(dest, "docs"))}
json.dump(res, open(out, "w", encoding="utf-8"), indent=2)
print(json.dumps(res, indent=2))
