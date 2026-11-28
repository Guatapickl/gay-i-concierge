# Compare two unzipped App Hosting source archives file by file (what the live site was built from
# before and after a release). Usage: python3 -I compare-archives.py <old-dir> <new-dir> <out.json>
import hashlib, json, os, sys

old, new, out = sys.argv[1:4]


def files(root):
    found = {}
    for d, _, fs in os.walk(root):
        for f in fs:
            p = os.path.join(d, f)
            found[os.path.relpath(p, root)] = hashlib.sha256(open(p, "rb").read()).hexdigest()
    return found


a, b = files(old), files(new)
res = {"old": old, "new": new, "old_files": len(a), "new_files": len(b),
       "changed": sorted(k for k in a.keys() & b.keys() if a[k] != b[k]),
       "added": sorted(b.keys() - a.keys()), "removed": sorted(a.keys() - b.keys())}
res["unchanged"] = len(a.keys() & b.keys()) - len(res["changed"])
with open(out, "w", encoding="utf-8") as f:
    json.dump(res, f, indent=2)
print(json.dumps(res, indent=2))
