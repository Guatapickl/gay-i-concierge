"""Read-only: list warning and error log entries from the App Hosting site (Cloud Run service
gayiclub-web) since a time, and count all its entries, so a release can be checked for new server
errors. Messages are cut to 200 characters and any email address is replaced by its domain.
Usage: python3 -I read-site-errors.py <since-iso> <out.json>"""
import json, os, re, subprocess, sys
from urllib.request import Request, urlopen

since, out = sys.argv[1], sys.argv[2]
env = dict(os.environ, CLOUDSDK_AUTH_CREDENTIAL_FILE_OVERRIDE="/Volumes/Projects/gay-i-concierge/service-account.json")
token = subprocess.check_output(["gcloud", "auth", "print-access-token"], text=True, env=env).strip()
base = f'resource.type="cloud_run_revision" AND resource.labels.service_name="gayiclub-web" AND timestamp >= "{since}"'
EMAIL = re.compile(r"[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})")


def entries(flt):
    request = {"resourceNames": ["projects/gayiclub"], "orderBy": "timestamp asc", "pageSize": 1000, "filter": flt}
    while True:
        req = Request("https://logging.googleapis.com/v2/entries:list", data=json.dumps(request).encode(),
                      headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"})
        page = json.load(urlopen(req, timeout=60))
        yield from page.get("entries", [])
        if not page.get("nextPageToken"):
            return
        request["pageToken"] = page["nextPageToken"]


def message(e):
    p = e.get("jsonPayload") or {}
    text = p.get("message") or e.get("textPayload") or json.dumps(p)[:400]
    http = e.get("httpRequest")
    if http:
        text = f'{http.get("requestMethod")} {http.get("requestUrl", "").split("?")[0]} {http.get("status")}'
    return EMAIL.sub(lambda m: f"address at {m.group(1)}", str(text))[:200]


all_entries = list(entries(base))
revisions = sorted({e.get("resource", {}).get("labels", {}).get("revision_name", "") for e in all_entries})
bad = [{"timestamp": e["timestamp"], "severity": e.get("severity"), "revision": e.get("resource", {}).get("labels", {}).get("revision_name"),
        "message": message(e)} for e in all_entries if e.get("severity") in ("WARNING", "ERROR", "CRITICAL", "ALERT", "EMERGENCY")]
http_status = {}
for e in all_entries:
    s = (e.get("httpRequest") or {}).get("status")
    if s is not None:
        http_status[str(s)] = http_status.get(str(s), 0) + 1
res = {"since": since, "service": "gayiclub-web", "entries": len(all_entries), "revisions_seen": revisions,
       "http_status_counts": dict(sorted(http_status.items())), "warnings_and_errors": bad}
with open(out, "w", encoding="utf-8") as f:
    json.dump(res, f, indent=2)
print(json.dumps({k: v for k, v in res.items() if k != "warnings_and_errors"}, indent=2))
print(f"{len(bad)} warning or error entries")
for b in bad[:40]:
    print(b)
