"""Read-only: confirm the build(s) taking gayiclub-web traffic were made from a given commit.
Compares every file in each serving build's source archive with the commit, byte for byte, the
same way docs/launch/meeting-details-2026-11-25.md did for the site files (app, components,
hooks, lib, public, middleware.ts), and also checks the whole archive.
Usage (from the task worktree): python3 verify-serving.py <commit> <label>  (writes serving-<label>.json)"""
import hashlib, io, json, os, subprocess, sys, zipfile
from datetime import datetime, timezone
from pathlib import Path
from urllib.request import Request, urlopen

HERE = Path(__file__).resolve().parent
commit, label = sys.argv[1], sys.argv[2]
BACKEND = "projects/gayiclub/locations/us-east4/backends/gayiclub-web"
API = "https://firebaseapphosting.googleapis.com/v1beta/"
env = dict(os.environ, CLOUDSDK_AUTH_CREDENTIAL_FILE_OVERRIDE="/Volumes/Projects/gay-i-concierge/service-account.json")
token = subprocess.check_output(["gcloud", "auth", "print-access-token"], text=True, env=env).strip()
get = lambda path: json.load(urlopen(Request(API + path, headers={"Authorization": f"Bearer {token}"}), timeout=30))
show = lambda path: subprocess.check_output(["git", "show", f"{commit}:{path}"])
rows = subprocess.check_output(["git", "ls-tree", "-r", "-z", commit]).decode("utf-8").rstrip("\0").split("\0")
tracked = {r.split("\t", 1)[1] for r in rows}
SITE = ("app", "components", "hooks", "lib", "public")
site_paths = {p for p in tracked if p.split("/")[0] in SITE or p == "middleware.ts"}
out = {"read_at": datetime.now(timezone.utc).isoformat(), "commit": commit, "splits": []}
splits = get(BACKEND + "/traffic")["current"]["splits"]
for split in splits:
    build_id = split["build"].split("/")[-1]
    build = get(f"{BACKEND}/builds/{build_id}")
    uri = build["source"]["archive"]["userStorageUri"]
    dest = HERE / "serving-archive" / f"{build_id}.zip"
    if not dest.exists():
        dest.write_bytes(subprocess.check_output(["gcloud", "storage", "cat", uri], env=env))
    with zipfile.ZipFile(dest) as z:
        names = {n for n in z.namelist() if not n.endswith("/")}
        deployed_site = {n for n in names if n.split("/")[0] in SITE or n == "middleware.ts"}
        site_differs = sorted(p for p in site_paths & deployed_site if z.read(p) != show(p))
        archive_differs = sorted(n for n in names if n not in tracked or z.read(n) != show(n))
    not_uploaded = sorted({p.split("/")[0] if "/" in p else p for p in tracked - names})
    row = {"build": build_id, "percent": split["percent"], "state": build.get("state"), "create_time": build.get("createTime"), "archive": uri,
           "archive_sha256": hashlib.sha256(dest.read_bytes()).hexdigest(), "archive_files": len(names),
           "site_files_in_commit": len(site_paths), "site_files_in_archive": len(deployed_site), "site_path_sets_equal": deployed_site == site_paths,
           "site_files_differing": site_differs, "archive_files_not_matching_commit": archive_differs, "tracked_but_not_uploaded": not_uploaded}
    row["site_files_match_byte_for_byte"] = row["site_path_sets_equal"] and not site_differs
    row["whole_archive_matches_commit"] = not archive_differs
    out["splits"].append(row)
    print(f"Serving {build_id} {split['percent']}% traffic; {len(deployed_site)} of {len(site_paths)} site files present and "
          f"{'all match' if row['site_files_match_byte_for_byte'] else 'MISMATCH'} {commit[:7]} byte for byte; "
          f"whole archive ({len(names)} files) {'matches' if not archive_differs else 'DIFFERS from'} the commit")
out["total_percent"] = sum(s["percent"] for s in splits)
(HERE / f"serving-{label}.json").write_text(json.dumps(out, indent=2) + "\n", encoding="utf-8")
print(json.dumps({k: v for k, v in out["splits"][0].items()}, indent=2))
sys.exit(0 if out["total_percent"] == 100 and all(s["site_files_match_byte_for_byte"] and s["whole_archive_matches_commit"] for s in out["splits"]) else 1)
