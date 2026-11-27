"""Read-only: list the scheduled jobs' calls to the site (/api/cron/...) since a time, with the App
Hosting revision (build) that served each one and its HTTP status, from the request logs of the Cloud
Run service gayiclub-web. Shows which build each scheduled run reached.
Usage: python3 -I read-cron-requests.py <since-iso> <out.json>"""
import json, os, subprocess, sys
from urllib.request import Request, urlopen

since, out = sys.argv[1], sys.argv[2]
env = dict(os.environ, CLOUDSDK_AUTH_CREDENTIAL_FILE_OVERRIDE="/Volumes/Projects/gay-i-concierge/service-account.json")
token = subprocess.check_output(["gcloud", "auth", "print-access-token"], text=True, env=env).strip()
request = {"resourceNames": ["projects/gayiclub"], "orderBy": "timestamp asc", "pageSize": 1000,
           "filter": f'resource.type="cloud_run_revision" AND resource.labels.service_name="gayiclub-web" AND timestamp >= "{since}" '
                     'AND httpRequest.requestUrl:"/api/cron/"'}
rows = []
while True:
    req = Request("https://logging.googleapis.com/v2/entries:list", data=json.dumps(request).encode(),
                  headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"})
    page = json.load(urlopen(req, timeout=60))
    for e in page.get("entries", []):
        http = e.get("httpRequest", {})
        rows.append({"timestamp": e["timestamp"], "revision": e.get("resource", {}).get("labels", {}).get("revision_name"),
                     "method": http.get("requestMethod"), "path": "/" + http.get("requestUrl", "").split("://", 1)[-1].split("/", 1)[-1].split("?")[0],
                     "status": http.get("status"), "latency": http.get("latency")})
    if not page.get("nextPageToken"):
        break
    request["pageToken"] = page["nextPageToken"]
with open(out, "w", encoding="utf-8") as f:
    json.dump({"since": since, "service": "gayiclub-web", "cron_requests": rows}, f, indent=2)
for r in rows:
    print(r["timestamp"], r["revision"], r["method"], r["path"], r["status"], r["latency"])
