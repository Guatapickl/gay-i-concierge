"""Read the active Gay I Club deployment, upcoming events, and delivery history."""
import argparse
import io
import json
import os
import subprocess
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo

PROJECT = "gayiclub"
BACKEND = f"projects/{PROJECT}/locations/us-east4/backends/gayiclub-web"
DATABASE = f"https://firestore.googleapis.com/v1/projects/{PROJECT}/databases/(default)/documents"
LOCATION = "LGBTQ center, 208 W 13th St, room 304"
WINDOW_START = "2026-11-25T19:00:00Z"
WINDOW_END = "2026-11-25T19:21:00Z"
BASE = "c304bb8a3414be192117fe90fab9d8f62ebff9f3"


def verify_release_diff():
    # Include the complete dispatch-to-checkout change, including unstaged additions.
    diff = ["git", "diff", "--no-renames", "--name-only", "-z", BASE, "--"]
    untracked = ["git", "ls-files", "--others", "--exclude-standard", "-z"]
    names = subprocess.check_output(diff) + subprocess.check_output(untracked)
    for name in sorted(set(names.decode("utf-8").split("\0")) - {""}):
        path = Path(name)
        if not path.is_file():
            raise ValueError(f"Review removed path: {name}")
        count = path.read_text(encoding="utf-8", errors="strict").count(chr(0x2014))
        print(f"Cumulative change: {name} (U+2014 count: {count})")
        if count:
            raise ValueError(f"U+2014 found in {name}")


def read_json(url, token, body=None):
    data = None if body is None else json.dumps(body).encode("utf-8")
    headers = {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}
    with urlopen(Request(url, data=data, headers=headers), timeout=30) as response:
        return json.load(response)


def verify_source(token):
    hosting = "https://firebaseapphosting.googleapis.com/v1beta/"
    traffic = read_json(hosting + BACKEND + "/traffic", token)["current"]["splits"]
    site_dirs = ("app", "components", "hooks", "lib", "public")
    tracked = subprocess.check_output(["git", "ls-files", "-z", *site_dirs, "middleware.ts"])
    paths = set(tracked.decode("utf-8").rstrip("\0").split("\0"))
    for split in traffic:
        build = read_json(hosting + split["build"], token)
        uri = build["source"]["archive"]["userStorageUri"]
        archive = subprocess.check_output(["gcloud", "storage", "cat", uri])
        with zipfile.ZipFile(io.BytesIO(archive)) as source:
            deployed = {p for p in source.namelist() if not p.endswith("/") and
                        (p.split("/")[0] in site_dirs or p == "middleware.ts")}
            assert deployed == paths, f"Different deployed paths: {sorted(paths ^ deployed)}"
            for path in sorted(paths):
                assert Path(path).read_bytes() == source.read(path), f"Deployment differs: {path}"
        print("Serving", split["build"], f'{split["percent"]}% traffic, {len(paths)} matching site files')
    assert sum(split["percent"] for split in traffic) == 100

    rules = "https://firebaserules.googleapis.com/v1/"
    name = read_json(rules + "projects/gayiclub/releases/cloud.firestore", token)["rulesetName"]
    files = read_json(rules + name, token)["source"]["files"]
    assert [f["content"] for f in files] == [Path("firestore.rules").read_text(encoding="utf-8")]
    print("Serving Firestore rules match firestore.rules:", name)


def query(token, collection, **clauses):
    body = {"structuredQuery": {"from": [{"collectionId": collection}], **clauses}}
    rows = read_json(DATABASE + ":runQuery", token, body)
    return [row["document"] for row in rows if "document" in row]


def value(doc, field):
    return next(iter(doc["fields"][field].values()))


def verify_meetings(token):
    date_field = {"fieldPath": "event_datetime"}
    lower_bound = {"timestampValue": datetime.now(timezone.utc).isoformat()}
    clauses = {"where": {"fieldFilter": {"field": date_field, "op": "GREATER_THAN_OR_EQUAL",
                                         "value": lower_bound}},
               "orderBy": [{"field": date_field, "direction": "ASCENDING"}]}
    events = query(token, "events", **clauses)
    assert events, "No upcoming meetings"
    for event in events:
        print(event["name"], value(event, "title"), value(event, "event_datetime"), value(event, "location"))
        assert value(event, "location") == LOCATION
        assert not event["fields"].get("recurrence_rule", {}).get("stringValue")
    first = events[0]
    local = datetime.fromisoformat(value(first, "event_datetime").replace("Z", "+00:00"))
    local = local.astimezone(ZoneInfo("America/New_York"))
    print("Next meeting in New York:", local.isoformat(), "committed:", first["createTime"])
    assert local.isoformat() == "2026-12-13T18:30:00-05:00"
    config = read_json(DATABASE + "/meeting_automation_config/default", token)
    print("Booking defaults:", value(config, "defaultMeetingLocation"), value(config, "defaultMeetingTime"))
    assert value(config, "defaultMeetingLocation") == LOCATION and value(config, "defaultMeetingTime") == "18:30"
    polls = query(token, "meeting_polls", where={"fieldFilter": {
        "field": {"fieldPath": "status"}, "op": "EQUAL", "value": {"stringValue": "open"}}})
    for poll in polls:
        override = poll["fields"].get("default_meeting_location", {}).get("stringValue")
        assert not override or override == LOCATION, f"Different location on {poll['name']}"
    print("Open booking polls checked:", len(polls))
    if member_token := os.environ.get("GAYICLUB_QA_MEMBER_ID_TOKEN"):
        member_rows = query(member_token, "events", **clauses)
        assert member_rows == events, "Member and server queries disagree"
        print("Signed-in member received the same upcoming records through deployed rules")


def verify_mail(token):
    fields = [{"fieldPath": key} for key in ("status", "sent_at")]
    queue = query(token, "email_reminders", select={"fields": fields})
    counts = {}
    for row in queue:
        status = value(row, "status")
        counts[status] = counts.get(status, 0) + 1
    print("Queue:", len(queue), counts, "latest server update:", max(r["updateTime"] for r in queue))
    sent = [r["fields"]["sent_at"]["timestampValue"] for r in queue
            if "timestampValue" in r["fields"].get("sent_at", {})]
    print("Latest recorded send:", max(sent))
    for row in queue:
        for instant in (row["createTime"], row["updateTime"], row["fields"].get("sent_at", {}).get("timestampValue")):
            if instant:
                assert not WINDOW_START[:19] <= instant[:19] < WINDOW_END[:19], "Queue activity in release window"

    log_filter = (f'resource.type="cloud_run_revision" AND resource.labels.service_name="reminderstick" '
                  f'AND timestamp >= "{WINDOW_START}" AND timestamp < "{WINDOW_END}"')
    request = {"resourceNames": ["projects/" + PROJECT], "filter": log_filter, "orderBy": "timestamp asc"}
    ticks = []
    while True:
        page = read_json("https://logging.googleapis.com/v2/entries:list", token, request)
        for entry in page.get("entries", []):
            assert entry.get("severity") not in ("ERROR", "CRITICAL", "ALERT", "EMERGENCY"), entry["timestamp"]
            payload = entry.get("jsonPayload", {})
            if payload.get("message") == "reminders tick ok":
                result = json.loads(payload["body"])
                print(entry["timestamp"], result)
                assert result["ok"] and all(result[k] == 0 for k in ("attempted", "sent", "failed"))
                ticks.append(entry["timestamp"][:16])
        if not page.get("nextPageToken"):
            break
        request["pageToken"] = page["nextPageToken"]
    assert set(ticks) == {f"2026-11-25T19:{minute}" for minute in ("00", "10", "20")}, "Missing worker ticks"


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--credentials", help="Project credential file for gcloud read access")
    args = parser.parse_args()
    if args.credentials:
        os.environ["CLOUDSDK_AUTH_CREDENTIAL_FILE_OVERRIDE"] = args.credentials
    verify_release_diff()
    token = subprocess.check_output(["gcloud", "auth", "print-access-token"], text=True).strip()
    verify_source(token)
    verify_meetings(token)
    verify_mail(token)
