"""Read-only: capture the first scheduled runs of the two daily jobs, newsTick (8:00 AM New York) and
meetingPollTick (9:00 AM New York), after a time, and check them.

For each job it reads from Cloud Logging (project gayiclub):
  - Cloud Scheduler's own record of the first attempt after --since (AttemptStarted, AttemptFinished
    and the HTTP status the function answered);
  - the function's request log (HTTP status) and its "Automation completed" line with the site's answer;
  - the site's request log for the job's route (/api/cron/news, /api/cron/meeting-polls): the HTTP
    status and the App Hosting revision (build) that answered;
  - any ERROR or worse entry from the function or the site during the run.
Then it reads, without changing anything: App Hosting traffic (read-hosting.py), the live data
(inspect.mjs, compared with --baseline-state) and every mail row created since --since
(read-queue-since.mjs, recipients by domain only).

It keeps reading every two minutes until both runs are fully logged or --ready-by passes (with --ready-by, a
read that fails is repeated: the logs every two minutes up to 30 times, the helpers every minute up to 10
times, none after a deadline two hours past --ready-by or past the start if that is later; all of them
only read), then writes
<out-dir>/daily-jobs-first-runs.json (facts, every check and its result) and
<out-dir>/job-logs-daily-first-runs.log (the log lines, readable). Exit 0 when every check passed,
1 when a check failed, 2 when the capture itself failed.

Usage: python3 -I capture-daily-first-runs.py --since <iso> --out-dir <dir> --work <work-folder>
         --baseline-state <state.json> --expect-revision <revision> [--until <iso>] [--ready-by <iso>]
         [--label <label>]
"""
import argparse, json, os, re, subprocess, sys, time, traceback
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.request import Request, urlopen

SERVICE_ACCOUNT = "/Volumes/Projects/gay-i-concierge/service-account.json"
HERE = Path(__file__).resolve().parent
JOBS = [
    {"job": "newsTick", "service": "newstick", "route": "/api/cron/news"},
    {"job": "meetingPollTick", "service": "meetingpolltick", "route": "/api/cron/meeting-polls"},
]
SEVERITY = {"DEFAULT": 0, "DEBUG": 100, "INFO": 200, "NOTICE": 300, "WARNING": 400, "ERROR": 500,
            "CRITICAL": 600, "ALERT": 700, "EMERGENCY": 800}
EMAIL = re.compile(r"[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})")
TS = re.compile(r"^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(\.\d+)?(Z|[+-]\d\d:\d\d)$")
# Mail kinds that the meeting automation, poll closing or date picking create. A member's own RSVP
# creates rsvp_confirmation, which is listed but is not one of these.
RELEVANT_KINDS = {"poll_invite", "admin_poll_invite", "poll_result", "poll_owner_report"}


def ts(value):
    m = TS.match(value or "")
    if not m:
        raise ValueError(f"not a timestamp: {value!r}")
    frac = (m.group(2) or ".0")[1:7].ljust(6, "0")
    zone = "+00:00" if m.group(3) == "Z" else m.group(3)
    return datetime.fromisoformat(f"{m.group(1)}.{frac}{zone}").astimezone(timezone.utc)


def iso(dt):
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%fZ")


def short(text, limit=200):
    text = EMAIL.sub(lambda m: f"<address at {m.group(1)}>", str(text))
    return text if len(text) <= limit else text[:limit] + " [cut]"


def access_token():
    env = dict(os.environ, CLOUDSDK_AUTH_CREDENTIAL_FILE_OVERRIDE=SERVICE_ACCOUNT)
    return subprocess.check_output(["gcloud", "auth", "print-access-token"], text=True, env=env, timeout=120).strip()


def entries(token, flt):
    body = {"resourceNames": ["projects/gayiclub"], "orderBy": "timestamp asc", "pageSize": 1000, "filter": flt}
    out = []
    while True:
        req = Request("https://logging.googleapis.com/v2/entries:list", data=json.dumps(body).encode(),
                      headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"})
        with urlopen(req, timeout=60) as r:
            page = json.load(r)
        out.extend(page.get("entries", []))
        if not page.get("nextPageToken"):
            return out
        body["pageToken"] = page["nextPageToken"]


def window(start, end):
    text = f'timestamp >= "{iso(start)}"'
    return text + (f' AND timestamp < "{iso(end)}"' if end else "")


def rank(entry):
    return SEVERITY.get(entry.get("severity", "DEFAULT"), 0)


def line(source, e):
    p = e.get("jsonPayload") or {}
    h = e.get("httpRequest") or {}
    if p.get("@type", "").startswith("type.googleapis.com/google.cloud.scheduler"):
        what = p["@type"].rsplit(".", 1)[-1] + (f' scheduled {p["scheduledTime"]}' if p.get("scheduledTime") else "") + \
            (f' HTTP {h.get("status")}' if h else "") + (f' ({p["debugInfo"]})' if p.get("debugInfo") else "")
    elif h:
        what = f'HTTP {h.get("requestMethod", "")} {short(h.get("requestUrl", ""), 120)} -> {h.get("status")} in {h.get("latency")}'
    elif p:
        what = short(p.get("message", ""), 120) + (" " + short(json.dumps(p.get("result"), sort_keys=True), 900) if "result" in p else "")
    else:
        what = short(e.get("textPayload", ""), 300)
    rev = (e.get("resource") or {}).get("labels", {}).get("revision_name")
    return f'{e["timestamp"]} {source}{" " + rev if rev else ""} {e.get("severity", "")} {what}'


def capture_job(token, spec, since, until):
    """Everything logged about the first scheduled attempt of one job after `since`."""
    job, service, route = spec["job"], spec["service"], spec["route"]
    info = {"job": job, "route": route, "lines": []}
    sched = entries(token, f'resource.type="cloud_scheduler_job" AND resource.labels.job_id="firebase-schedule-{job}-us-east4" AND {window(since, until)}')
    starts = [e for e in sched if (e.get("jsonPayload") or {}).get("@type", "").endswith("AttemptStarted")]
    finishes = [e for e in sched if (e.get("jsonPayload") or {}).get("@type", "").endswith("AttemptFinished")]
    info["attempts_started_in_window"] = [e["jsonPayload"].get("scheduledTime") or e["timestamp"] for e in starts]
    if not starts:
        info["found"] = False
        return info
    first = starts[0]
    started = ts(first["timestamp"])
    finished = next((f for f in finishes if ts(f["timestamp"]) >= started), None)
    info.update(found=True, scheduled_time=first["jsonPayload"].get("scheduledTime"), attempt_started=first["timestamp"],
                attempt_finished=finished["timestamp"] if finished else None,
                scheduler_http_status=(finished.get("httpRequest") or {}).get("status") if finished else None,
                scheduler_debug=(finished.get("jsonPayload") or {}).get("debugInfo") if finished else None)
    w0 = ts(info["scheduled_time"] or first["timestamp"]) - timedelta(seconds=5)
    w1 = (ts(finished["timestamp"]) if finished else started + timedelta(seconds=200)) + timedelta(seconds=60)
    info["run_window"] = [iso(w0), iso(w1)]
    fn = entries(token, f'resource.type="cloud_run_revision" AND resource.labels.service_name="{service}" AND {window(w0, w1)}')
    site = entries(token, f'resource.type="cloud_run_revision" AND resource.labels.service_name="gayiclub-web" AND {window(w0, w1)} AND httpRequest.requestUrl:"{route}"')
    site_errors = entries(token, f'resource.type="cloud_run_revision" AND resource.labels.service_name="gayiclub-web" AND {window(w0, w1)} AND severity>=ERROR')
    requests_ = [e for e in fn if e.get("httpRequest")]
    completed = [e for e in fn if (e.get("jsonPayload") or {}).get("message") == "Automation completed"]
    info.update(
        function_requests=[{"timestamp": e["timestamp"], "status": e["httpRequest"].get("status"), "latency": e["httpRequest"].get("latency"),
                            "user_agent": e["httpRequest"].get("userAgent"), "revision": e.get("resource", {}).get("labels", {}).get("revision_name")} for e in requests_],
        function_completed=[{"timestamp": e["timestamp"], "path": e["jsonPayload"].get("path"), "result": e["jsonPayload"].get("result")} for e in completed],
        function_warnings_or_worse=[{"timestamp": e["timestamp"], "severity": e.get("severity"), "text": short(json.dumps(e.get("jsonPayload")) if e.get("jsonPayload") else e.get("textPayload", ""))} for e in fn if rank(e) >= SEVERITY["WARNING"]],
        site_requests=[{"timestamp": e["timestamp"], "revision": e.get("resource", {}).get("labels", {}).get("revision_name"),
                        "method": e["httpRequest"].get("requestMethod"), "path": "/" + e["httpRequest"].get("requestUrl", "").split("://", 1)[-1].split("/", 1)[-1].split("?")[0],
                        "status": e["httpRequest"].get("status"), "latency": e["httpRequest"].get("latency")} for e in site],
        site_errors=[{"timestamp": e["timestamp"], "severity": e.get("severity"), "revision": e.get("resource", {}).get("labels", {}).get("revision_name"),
                      "text": short(json.dumps(e.get("jsonPayload")) if e.get("jsonPayload") else e.get("textPayload", "") or json.dumps(e.get("httpRequest")))} for e in site_errors],
    )
    keep = []
    for source, rows in (("scheduler", [first] + ([finished] if finished else [])), (service, fn), ("gayiclub-web", site), ("gayiclub-web-error", site_errors)):
        keep.extend((ts(e["timestamp"]), line(source, e)) for e in rows
                    if source != service or e.get("httpRequest") or e.get("jsonPayload") or rank(e) >= SEVERITY["WARNING"])
    info["lines"] = [text for _, text in sorted(keep, key=lambda pair: pair[0])]
    return info


def complete(info):
    """True once the first attempt, its end, the function's result and the site's answer are all logged."""
    return bool(info.get("found") and info.get("attempt_finished") and (info.get("function_completed") or info.get("function_warnings_or_worse"))
                and info.get("site_requests"))


def job_checks(info, expect_revision):
    job, route = info["job"], info["route"]
    checks = []
    def add(name, ok, detail):
        checks.append({"id": f"{job}.{name}", "ok": bool(ok), "detail": detail})
    add("ran", info.get("found"), f'first scheduled attempt {info.get("scheduled_time")}' if info.get("found") else "no scheduled attempt logged in the window")
    if not info.get("found"):
        return checks
    add("scheduler_http_200", info.get("scheduler_http_status") == 200, f'Cloud Scheduler: finished {info.get("attempt_finished")}, HTTP {info.get("scheduler_http_status")}')
    statuses = [r["status"] for r in info.get("function_requests", [])]
    add("function_http_200", statuses == [200], "function answered " + (", ".join(f"HTTP {x}" for x in statuses) or "nothing logged"))
    done = [c for c in info.get("function_completed", []) if c.get("path") == route]
    result = done[0]["result"] if len(done) == 1 else None
    add("function_completed", len(done) == 1, f'"Automation completed" lines for {route}: {len(done)}')
    if job == "newsTick":
        ok = isinstance(result, dict) and result.get("ok") is True and "error" not in result
        detail = ("site answered ok: news items inserted %s, updated %s, skipped %s, partial %s, sources ok %s of %s" % (
            result.get("inserted"), result.get("updated"), result.get("skipped"), json.dumps(result.get("partial")),
            sum(1 for s in result.get("sources", []) if s.get("ok")), len(result.get("sources", [])))) if isinstance(result, dict) else f"result {result!r}"
    else:
        ok = isinstance(result, dict) and result.get("enabled") is False and result.get("created") == 0
        detail = f"site answered {json.dumps(result, sort_keys=True)}" if result is not None else "no result"
    add("result_as_expected", ok, detail)
    site = info.get("site_requests", [])
    add("site_http_200", len(site) == 1 and site[0]["status"] == 200 and site[0]["method"] == "POST",
        "; ".join(f'{r["method"]} {r["path"]} -> {r["status"]} in {r["latency"]}' for r in site) or "no site request logged")
    add("served_by_expected_build", len(site) == 1 and site[0]["revision"] == expect_revision,
        f'served by {", ".join(str(r["revision"]) for r in site) or "nothing"}; expected {expect_revision}')
    fn_errors = [w for w in info.get("function_warnings_or_worse", []) if SEVERITY.get(w["severity"], 0) >= SEVERITY["ERROR"]]
    site_errors = info.get("site_errors", [])
    # Site errors are counted for the whole run window, whichever request logged them (the site's log lines
    # do not name their request), so each one is listed for a reader to judge.
    named = [f'{e["timestamp"][11:19]} function: {e["text"][:120]}' for e in fn_errors[:3]] + \
            [f'{e["timestamp"][11:19]} site {e.get("revision")}: {e["text"][:120]}' for e in site_errors[:3]]
    add("no_errors", not fn_errors and not site_errors,
        f'function ERROR or worse: {len(fn_errors)}, site ERROR or worse during the run: {len(site_errors)}' + (f' ({"; ".join(named)})' if named else ""))
    return checks


def run(cmd, cwd=None, timeout=300, tries=1, retries=None, deadline=None):
    """Run a read-only helper; when tries > 1, a failed run is repeated a minute later (reads are safe to repeat),
    but not after `deadline`."""
    for attempt in range(1, tries + 1):
        try:
            p = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True, timeout=timeout)
            if p.returncode == 0:
                return p.stdout
            problem = f"{' '.join(cmd)} exited {p.returncode}: {short(p.stderr[-800:] or p.stdout[-800:], 800)}"
        except subprocess.TimeoutExpired:
            problem = f"{' '.join(cmd)} timed out after {timeout} s"
        if attempt == tries or (deadline and datetime.now(timezone.utc) >= deadline):
            raise RuntimeError(problem)
        if retries is not None:
            retries.append(f"{iso(datetime.now(timezone.utc))} {short(problem, 300)}")
        time.sleep(60)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--since", required=True)
    ap.add_argument("--until")
    ap.add_argument("--ready-by")
    ap.add_argument("--out-dir", required=True)
    ap.add_argument("--work", required=True)
    ap.add_argument("--baseline-state", required=True)
    ap.add_argument("--expect-revision", required=True)
    ap.add_argument("--label", default="after-daily-jobs")
    a = ap.parse_args()
    out_dir, work = Path(a.out_dir), Path(a.work)
    out_dir.mkdir(parents=True, exist_ok=True)
    since = ts(a.since)
    until = ts(a.until) if a.until else None
    ready_by = ts(a.ready_by) if a.ready_by else None
    out = {"captured_at": None, "since": iso(since), "until": iso(until) if until else None, "expect_revision": a.expect_revision,
           "baseline_state": a.baseline_state, "label": a.label, "reads": 0, "read_retries": [], "jobs": {}, "checks": [], "errors": []}
    # With --ready-by (the background run) a failed read is repeated: the Mac may just have woken without a network.
    # Every read here is read-only, so repeating one cannot change anything. A by-hand run fails on the first error.
    # Overall deadline, so the capture always writes its files well inside the wrapper's five-hour limit:
    # two hours after --ready-by, or after the start if it starts later (a Mac that slept).
    tries = 10 if ready_by else 1
    deadline = max(ready_by, datetime.now(timezone.utc)) + timedelta(hours=2) if ready_by else None
    out["deadline"] = iso(deadline) if deadline else None
    try:
        failures = 0
        while True:
            try:
                token = access_token()
                jobs = {spec["job"]: capture_job(token, spec, since, until) for spec in JOBS}
            except Exception as exc:
                failures += 1
                if failures >= (30 if ready_by else 1) or (deadline and datetime.now(timezone.utc) >= deadline):
                    raise
                out["read_retries"].append(f"{iso(datetime.now(timezone.utc))} {type(exc).__name__}: {short(exc, 300)}")
                time.sleep(120)
                continue
            out["reads"] += 1
            if all(complete(j) for j in jobs.values()) or not ready_by or datetime.now(timezone.utc) >= ready_by:
                break
            time.sleep(120)
        out["captured_at"] = iso(datetime.now(timezone.utc))
        out["jobs"] = jobs
        for j in jobs.values():
            out["checks"].extend(job_checks(j, a.expect_revision))

        run([sys.executable, "-I", str(work / "read-hosting.py"), a.label], cwd=str(work), tries=tries, retries=out["read_retries"], deadline=deadline)
        hosting = json.loads((work / f"hosting-{a.label}.json").read_text(encoding="utf-8"))
        splits = [{"build": s.get("build", "").split("/")[-1], "percent": s.get("percent")} for s in hosting.get("traffic", {}).get("current", {}).get("splits", [])]
        expect_build = a.expect_revision.removeprefix("gayiclub-web-")
        out["hosting"] = {"file": f"hosting-{a.label}.json", "read_at": hosting.get("read_at"), "splits": splits}
        out["checks"].append({"id": "hosting.all_traffic_on_expected_build", "ok": splits == [{"build": expect_build, "percent": 100}],
                              "detail": "traffic: " + (", ".join(f"{x['percent']}% on {x['build']}" for x in splits) or "none") + f" (read {hosting.get('read_at')})"})

        run(["node", str(work / "inspect.mjs"), a.label], cwd=str(work), tries=tries, retries=out["read_retries"], deadline=deadline)
        cur = json.loads((work / f"state-{a.label}.json").read_text(encoding="utf-8"))
        base = json.loads(Path(a.baseline_state).read_text(encoding="utf-8"))
        q = cur["queue"]
        out["state"] = {"file": f"state-{a.label}.json", "read_at": cur["read_at"], "baseline_read_at": base["read_at"],
                        "accounts": cur["auth"]["accounts"], "queue_total": q["total"], "queue_pending": len(q["pending"]),
                        "queue_newest_created_at": q["newest_created_at"], "december_questionnaire_sha256": cur["december_questionnaire"]["doc_sha256"],
                        "december_questionnaire_update_time": cur["december_questionnaire"]["update_time"], "enabled": cur["config"]["enabled"]}
        nothing = (cur["date_picking_cycles"] == [] and cur["date_picking_holds"] == [] and cur["date_picking_results"] == []
                   and cur["date_picking_bookings"] == [] and cur["date_picking_options"] == 0 and cur["date_picking_ballots"] == 0)
        out["checks"] += [
            {"id": "state.no_date_picking", "ok": nothing, "detail": "date picking cycles %d, options %d, ballots %d, holds %d, stored results %d, bookings %d" % (
                len(cur["date_picking_cycles"]), cur["date_picking_options"], cur["date_picking_ballots"], len(cur["date_picking_holds"]),
                len(cur["date_picking_results"]), len(cur["date_picking_bookings"]))},
            {"id": "state.no_date_picking_mail", "ok": q["date_picking_pending"] == 0 and q["real_cycle_rows"] == 0 and q["date_picking_to_club_account_addresses"] == 0,
             "detail": f'date picking mail pending {q["date_picking_pending"]}, for a real cycle {q["real_cycle_rows"]}, to a club account address {q["date_picking_to_club_account_addresses"]}'},
            {"id": "state.weekend_automation_off", "ok": cur["config"]["enabled"] is False and cur["config"]["other_fields_sha256"] == base["config"]["other_fields_sha256"]
             and cur["config"]["update_time"] == base["config"]["update_time"],
             "detail": f'enabled {json.dumps(cur["config"]["enabled"])}, last written {cur["config"]["update_time"]} (before: {base["config"]["update_time"]})'},
            {"id": "state.december_questionnaire_unchanged", "ok": cur["december_questionnaire"] == base["december_questionnaire"],
             "detail": f'{cur["december_questionnaire"]["state"]}, content hash {cur["december_questionnaire"]["doc_sha256"]}, last written {cur["december_questionnaire"]["update_time"]}'},
            {"id": "state.questionnaires_unchanged", "ok": cur["questionnaires"] == base["questionnaires"],
             "detail": f'{len(cur["questionnaires"])} questionnaires; IDs, states and last writes {"unchanged" if cur["questionnaires"] == base["questionnaires"] else "CHANGED"} since the read at {base["read_at"]}'},
            {"id": "state.polls_unchanged", "ok": cur["polls"] == base["polls"] and cur["open_polls"] == [] and cur["tie_decisions"] == base["tie_decisions"],
             "detail": f'{len(cur["polls"])} polls, {len(cur["open_polls"])} open; polls and tie decisions {"unchanged" if cur["polls"] == base["polls"] and cur["tie_decisions"] == base["tie_decisions"] else "CHANGED"} since the read at {base["read_at"]}'},
        ]

        queue_file = out_dir / f"queue-since-{a.label}.json"
        run(["node", str(HERE / "read-queue-since.mjs"), iso(since), str(queue_file)], cwd=str(work), tries=tries, retries=out["read_retries"], deadline=deadline)
        queue = json.loads(queue_file.read_text(encoding="utf-8"))
        rows, undated = queue["rows_since"], queue["rows_without_created_at"]
        out["queue_since"] = {"file": queue_file.name, "total_rows": queue["total_rows"], "rows": len(rows),
                              "kinds": sorted({str(r["kind"]) for r in rows}), "rows_without_created_at": len(undated)}
        relevant = [r for r in rows if r.get("kind") in RELEVANT_KINDS or str(r.get("kind", "")).startswith("date_picking")]
        in_runs = [r for r in rows for j in jobs.values() if j.get("run_window")
                   and ts(j["run_window"][0]) <= ts(r["created_at"]) < ts(j["run_window"][1])]
        # A member's own RSVP queues rsvp_confirmation (event reminders are off, so nothing else); it is listed
        # but not held against the daily jobs, which send no mail.
        member_rsvps = [r for r in in_runs if r.get("kind") == "rsvp_confirmation"]
        during = [r for r in in_runs if r.get("kind") != "rsvp_confirmation"]
        out["checks"] += [
            {"id": "mail.none_relevant_since", "ok": not relevant, "detail": f"{len(rows)} mail rows created since {iso(since)}; poll, poll result or date picking rows among them: {len(relevant)}"},
            {"id": "mail.none_during_runs", "ok": not during and not undated,
             "detail": f"mail rows created during the two runs: {len(during)}" + (f' ({", ".join(str(r["kind"]) + " " + r["created_at"] for r in during)})' if during else "")
                       + f"; RSVP confirmations from a member's own RSVP during them, not counted: {len(member_rsvps)}"
                       + f"; rows with no readable creation time: {len(undated)}"},
        ]
    except Exception as exc:  # recorded, never hidden
        out["errors"].append(f"{type(exc).__name__}: {short(exc, 800)}")
        out["errors"].append(short(traceback.format_exc()[-1500:], 1500))
    out["captured_at"] = out["captured_at"] or iso(datetime.now(timezone.utc))
    failed = [c["id"] for c in out["checks"] if not c["ok"]]
    out["verdict"] = "capture_error" if out["errors"] else ("pass" if not failed else "fail")
    out["failed_checks"] = failed
    log = [f"First scheduled runs of newsTick and meetingPollTick after {iso(since)}" + (f" and before {iso(until)}" if until else "") +
           f" (Cloud Logging, project gayiclub), captured {out['captured_at']}"]
    for j in out.get("jobs", {}).values():
        log.append(f"== {j['job']}: attempts started in the window: {', '.join(j.get('attempts_started_in_window', [])) or 'none'}")
        log.extend(j.get("lines", []))
    log.append("== checks")
    log.extend(f'{"ok  " if c["ok"] else "FAIL"} {c["id"]}: {c["detail"]}' for c in out["checks"])
    log.extend(f"== read repeated after an error: {r}" for r in out["read_retries"])
    log.append(f"== verdict: {out['verdict']}" + (f" (failed: {', '.join(failed)})" if failed else ""))
    log.extend(f"== error: {e}" for e in out["errors"])
    (out_dir / "job-logs-daily-first-runs.log").write_text("\n".join(log) + "\n", encoding="utf-8")
    (out_dir / "daily-jobs-first-runs.json").write_text(json.dumps(out, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print("\n".join(log))
    sys.exit(2 if out["errors"] else (1 if failed else 0))


if __name__ == "__main__":
    main()
