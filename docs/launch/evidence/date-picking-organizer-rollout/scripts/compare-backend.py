"""Read-only: compare the deployed Firestore rules, Firestore indexes and scheduled functions
with a git commit. Usage (from the task worktree): python3 compare-backend.py <commit> <label>
Writes backend-<label>.json beside this script. Changes nothing."""
import hashlib, io, json, os, subprocess, sys, zipfile
from datetime import datetime, timezone
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

HERE = Path(__file__).resolve().parent
commit, label = sys.argv[1], sys.argv[2]
P = "projects/gayiclub"
env = dict(os.environ, CLOUDSDK_AUTH_CREDENTIAL_FILE_OVERRIDE="/Volumes/Projects/gay-i-concierge/service-account.json")
token = subprocess.check_output(["gcloud", "auth", "print-access-token"], text=True, env=env).strip()
def get(url, tok=None):
    with urlopen(Request(url, headers={"Authorization": f"Bearer {tok or token}"}), timeout=60) as r:
        return json.load(r)
show = lambda path: subprocess.check_output(["git", "show", f"{commit}:{path}"])
sha = lambda b: hashlib.sha256(b).hexdigest()
out = {"read_at": datetime.now(timezone.utc).isoformat(), "commit": commit}

# 1. Firestore rules
releases = get(f"https://firebaserules.googleapis.com/v1/{P}/releases").get("releases", [])
rel = next(r for r in releases if r["name"].endswith("/releases/cloud.firestore") or r["name"].endswith("/releases/cloud.firestore/(default)"))
ruleset = get(f"https://firebaserules.googleapis.com/v1/{rel['rulesetName']}")
files = ruleset["source"]["files"]
deployed = files[0]["content"].encode("utf-8")
repo = show("firestore.rules")
out["rules"] = {"release": rel["name"], "ruleset": rel["rulesetName"].split("/")[-1], "release_update_time": rel.get("updateTime"),
                "ruleset_create_time": ruleset.get("createTime"), "files": [f["name"] for f in files],
                "deployed_sha256": sha(deployed), "repo_sha256": sha(repo), "byte_for_byte_equal": deployed == repo}

# 2. Firestore composite indexes and field overrides
spec = json.loads(show("firestore.indexes.json"))
norm_fields = lambda fields: [(f["fieldPath"], f.get("order"), f.get("arrayConfig")) for f in fields if f["fieldPath"] != "__name__"]
deployed_idx = get(f"https://firestore.googleapis.com/v1/{P}/databases/(default)/collectionGroups/-/indexes").get("indexes", [])
dep = sorted(json.dumps([i["name"].split("/collectionGroups/")[1].split("/")[0], i.get("queryScope"), norm_fields(i["fields"])]) for i in deployed_idx)
rep = sorted(json.dumps([i["collectionGroup"], i.get("queryScope", "COLLECTION"), norm_fields(i["fields"])]) for i in spec.get("indexes", []))
out["indexes"] = {"deployed_count": len(dep), "repo_count": len(rep), "states": sorted({i.get("state") for i in deployed_idx}),
                  "only_deployed": sorted(set(dep) - set(rep)), "only_repo": sorted(set(rep) - set(dep)), "equal": dep == rep}
overrides = get(f"https://firestore.googleapis.com/v1/{P}/databases/(default)/collectionGroups/-/fields?filter=indexConfig.usesAncestorConfig:false").get("fields", [])
out["field_overrides"] = {"deployed": [o["name"].split("/collectionGroups/")[1] for o in overrides if "__default__" not in o["name"]],
                          "repo": [f"{o['collectionGroup']}/fields/{o['fieldPath']}" for o in spec.get("fieldOverrides", [])]}

# 3. Scheduled functions: deployed source archive vs the repo's functions/ directory
fns = get(f"https://cloudfunctions.googleapis.com/v2/{P}/locations/-/functions").get("functions", [])
out["functions"] = []
for f in sorted(fns, key=lambda x: x["name"]):
    s = f.get("buildConfig", {}).get("source", {}).get("storageSource", {})
    row = {"name": f["name"].split("/")[-1], "state": f.get("state"), "update_time": f.get("updateTime"), "runtime": f.get("buildConfig", {}).get("runtime"),
           "labels": {k: v for k, v in f.get("labels", {}).items() if k.startswith(("deployment", "firebase"))}, "source": s}
    try:
        uri = f"gs://{s['bucket']}/{s['object']}"
        data = subprocess.check_output(["gcloud", "storage", "cat", uri], env=env, stderr=subprocess.DEVNULL)
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            names = sorted(n for n in z.namelist() if not n.endswith("/"))
            compared = {}
            for path in ("src/index.ts", "package.json", "package-lock.json", "tsconfig.json"):
                compared[path] = (z.read(path) == show(f"functions/{path}")) if path in names else "not in archive"
            row["archive_files"] = names
            row["matches_repo"] = compared
    except Exception as error:
        row["archive_error"] = str(error)[:200]
    out["functions"].append(row)

# 4. Cloud Scheduler jobs (the service account could not list them on Nov 26; try it, then Application Default Credentials)
for who, tok in (("service-account", None), ("application-default", "ADC")):
    try:
        t = tok and subprocess.check_output(["gcloud", "auth", "application-default", "print-access-token"], text=True).strip()
        jobs = get(f"https://cloudscheduler.googleapis.com/v1/{P}/locations/us-east4/jobs", t or None).get("jobs", [])
        out["scheduler"] = {"read_with": who, "jobs": [{"name": j["name"].split("/")[-1], "schedule": j.get("schedule"), "timeZone": j.get("timeZone"), "state": j.get("state"),
                                                        "lastAttemptTime": j.get("lastAttemptTime"), "target": (j.get("httpTarget") or {}).get("uri")} for j in jobs]}
        break
    except HTTPError as error:
        out.setdefault("scheduler_errors", []).append(f"{who}: HTTP {error.code}")
    except Exception as error:
        out.setdefault("scheduler_errors", []).append(f"{who}: {str(error)[:120]}")
(HERE / f"backend-{label}.json").write_text(json.dumps(out, indent=2) + "\n", encoding="utf-8")
print(json.dumps(out, indent=2))
