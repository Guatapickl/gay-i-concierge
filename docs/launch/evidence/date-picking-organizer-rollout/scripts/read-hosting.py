"""Read-only: App Hosting backend, traffic, recent builds and rollouts for gayiclub-web.
Usage: python3 read-hosting.py <label>   (writes hosting-<label>.json beside this script)"""
import json, os, subprocess, sys
from datetime import datetime, timezone
from pathlib import Path
from urllib.request import Request, urlopen

HERE = Path(__file__).resolve().parent
BACKEND = "projects/gayiclub/locations/us-east4/backends/gayiclub-web"
API = "https://firebaseapphosting.googleapis.com/v1beta/"
os.environ["CLOUDSDK_AUTH_CREDENTIAL_FILE_OVERRIDE"] = "/Volumes/Projects/gay-i-concierge/service-account.json"
token = subprocess.check_output(["gcloud", "auth", "print-access-token"], text=True).strip()

def get(path):
    with urlopen(Request(API + path, headers={"Authorization": f"Bearer {token}"}), timeout=30) as r:
        return json.load(r)

out = {"read_at": datetime.now(timezone.utc).isoformat()}
backend = get(BACKEND)
out["backend"] = {k: backend.get(k) for k in ("name", "uri", "createTime", "updateTime", "servingLocality", "appId", "managedResources")}
out["traffic"] = get(BACKEND + "/traffic")
builds = get(BACKEND + "/builds?pageSize=100").get("builds", [])
builds.sort(key=lambda b: b.get("createTime", ""), reverse=True)
out["recent_builds"] = [{"name": b["name"].split("/")[-1], "state": b.get("state"), "createTime": b.get("createTime"), "image": b.get("image"),
                         "source_archive": b.get("source", {}).get("archive", {}).get("userStorageUri"), "source": b.get("source")} for b in builds[:6]]
rollouts = get(BACKEND + "/rollouts?pageSize=100").get("rollouts", [])
rollouts.sort(key=lambda r: r.get("createTime", ""), reverse=True)
out["recent_rollouts"] = [{"name": r["name"].split("/")[-1], "build": r.get("build", "").split("/")[-1], "state": r.get("state"), "createTime": r.get("createTime"), "error": r.get("error")} for r in rollouts[:6]]
label = sys.argv[1] if len(sys.argv) > 1 else "adhoc"
(HERE / f"hosting-{label}.json").write_text(json.dumps(out, indent=2) + "\n", encoding="utf-8")
print(json.dumps(out, indent=2))
