"""Read-only: print what the deployed scheduled jobs logged since a time (Cloud Logging).
Usage: python3 read-job-logs.py <since-iso> <label>   (writes job-logs-<label>.log beside this script)"""
import json, os, subprocess, sys
from pathlib import Path
from urllib.request import Request, urlopen

HERE = Path(__file__).resolve().parent
since, label = sys.argv[1], sys.argv[2]
env = dict(os.environ, CLOUDSDK_AUTH_CREDENTIAL_FILE_OVERRIDE="/Volumes/Projects/gay-i-concierge/service-account.json")
token = subprocess.check_output(["gcloud", "auth", "print-access-token"], text=True, env=env).strip()
lines = [f"Scheduled job log lines since {since} (Cloud Logging, project gayiclub)"]
for service in ("meetingpolltick", "pollresultstick", "reminderstick", "newstick"):
    request = {"resourceNames": ["projects/gayiclub"], "orderBy": "timestamp asc", "pageSize": 200,
               "filter": f'resource.type="cloud_run_revision" AND resource.labels.service_name="{service}" AND timestamp >= "{since}" AND (jsonPayload.message:* OR severity>=ERROR)'}
    while True:
        req = Request("https://logging.googleapis.com/v2/entries:list", data=json.dumps(request).encode(), headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"})
        page = json.load(urlopen(req, timeout=30))
        for e in page.get("entries", []):
            p = e.get("jsonPayload", {})
            lines.append(" ".join([service, e["timestamp"], e.get("severity", ""), str(p.get("message")), json.dumps(p.get("result", p.get("body")))]))
        if not page.get("nextPageToken"):
            break
        request["pageToken"] = page["nextPageToken"]
(HERE / f"job-logs-{label}.log").write_text("\n".join(lines) + "\n", encoding="utf-8")
print("\n".join(lines))
