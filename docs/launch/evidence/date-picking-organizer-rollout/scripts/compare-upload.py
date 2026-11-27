# Read-only: compares the source archive App Hosting received for build-2026-11-27-002 with the
# clean copy of 24aae96 it was made from, applying firebase.json apphosting.ignore, so the build
# reproduction below is known to run on exactly what Cloud Build compiled.
# Usage: python3 -I compare-upload.py <clean-copy-dir> <extracted-archive-dir> <firebase.json> <out.json>
import fnmatch, hashlib, json, os, sys
src, arc, fb, out = sys.argv[1:5]
patterns = json.load(open(fb))["apphosting"]["ignore"]
def files(root):
    res = {}
    for d, _, fs in os.walk(root):
        for f in fs:
            p = os.path.join(d, f)
            if os.path.islink(p):
                continue
            rel = os.path.relpath(p, root)
            res[rel] = hashlib.sha256(open(p, "rb").read()).hexdigest()
    return res
def ignored_by(rel):
    parts = rel.split(os.sep)
    for pat in patterns:
        if any(fnmatch.fnmatchcase(seg, pat) for seg in parts):
            return pat
    return None
s, a = files(src), files(arc)
expected = {k: v for k, v in s.items() if not ignored_by(k)}
dropped = {}
for k in s:
    pat = ignored_by(k)
    if pat:
        dropped.setdefault(pat, []).append(k)
res = {
    "clean_copy_files": len(s),
    "archive_files": len(a),
    "expected_after_ignore": len(expected),
    "in_archive_not_expected": sorted(set(a) - set(expected)),
    "expected_not_in_archive": sorted(set(expected) - set(a)),
    "content_differs": sorted(k for k in set(a) & set(expected) if a[k] != expected[k]),
    "dropped_by_pattern": {p: len(v) for p, v in sorted(dropped.items())},
    "tests_dir_in_archive": any(k.split(os.sep)[0] == "tests" for k in a),
    "scripts_in_archive": sorted(k for k in a if k.split(os.sep)[0] == "scripts"),
    "files_importing_tests_dir": sorted(k for k in a if k.endswith((".ts", ".tsx")) and "../tests/" in open(os.path.join(arc, k), encoding="utf-8", errors="replace").read()),
}
json.dump(res, open(out, "w"), indent=2)
print(json.dumps(res, indent=2))
