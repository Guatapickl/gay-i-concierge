"""Local cases for the corrected capture-daily-first-runs.py, with Cloud Logging and the helpers replaced:
long log text kept in full (addresses become their domain), run windows from scheduledTime to AttemptFinished
with both ends included, an unfinished attempt with and without --until, an unfinished attempt followed by
the job's next attempt, a helper failing with long output, and a token failure. The fake log entries copy the November 28 runs' timestamps. Test addresses use the
reserved domain example.org and are built at run time, so this file holds no address. Nothing outside
<out-dir> is written and nothing is read from the live project. Each case keeps the capture's complete files
in its folder under <out-dir>; the transcript shows facts about them, never a cut. The long test texts are
longer than the cuts the version in commit e093a36 made at the same points (120 characters of a logged error,
800 of a helper's output and of an error message, 1,500 of a traceback, 900 of the news refresh's result), so a
cut shows as a missing end marker.

Usage: python3 -I -B verify_new_capture.py <capture.py> <out-dir> <evidence-folder>
(<evidence-folder> supplies state-report-time.json as the baseline and the hosting and state files the stub
helpers copy.)
"""
import contextlib, importlib.util, io, json, shutil, sys
from pathlib import Path
sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
STUBS = HERE / "stubs"
script, OUT, EVIDENCE = sys.argv[1], Path(sys.argv[2]), Path(sys.argv[3])
BASELINE = str(EVIDENCE / "state-report-time.json")
spec = importlib.util.spec_from_file_location("cap", script)
cap = importlib.util.module_from_spec(spec); spec.loader.exec_module(cap)
AT = chr(64)
SOMEONE, MEMBER = "someone" + AT + "example.org", "member" + AT + "example.org"
TOKEN_TEXT = "TOKEN-ERROR-START " + "t" * 3000 + " TOKEN-ERROR-END"
LONG_RESULT = {"ok": True, "inserted": 9, "updated": 218, "skipped": 0, "partial": False,
               "sources": [{"ok": True, "name": f"source {i}", "note": "RESULT-START " + "r" * 400 + " RESULT-END"} for i in range(16)]}
ERROR_TEXT = "SITE-ERROR-START " + "e" * 4000 + " " + SOMEONE + " SITE-ERROR-END"
filters = []


def rev(name):
    return {"labels": {"revision_name": name}}


def logs(finished=True):
    def sched(scheduled, started, finished_at):
        rows = [{"timestamp": started, "severity": "INFO", "resource": {"labels": {}},
                 "jsonPayload": {"@type": "type.googleapis.com/google.cloud.scheduler.logging.AttemptStarted", "scheduledTime": scheduled}}]
        if finished:
            rows.append({"timestamp": finished_at, "severity": "INFO", "httpRequest": {"status": 200}, "resource": {"labels": {}},
                         "jsonPayload": {"@type": "type.googleapis.com/google.cloud.scheduler.logging.AttemptFinished"}})
        return rows
    return {
        "newsTick": sched("2026-11-28T13:00:02.274417Z", "2026-11-28T13:00:02.898013064Z", "2026-11-28T13:00:14.443645647Z"),
        "meetingPollTick": sched("2026-11-28T14:00:02.305617Z", "2026-11-28T14:00:02.688190425Z", "2026-11-28T14:00:06.413505407Z"),
        "newstick": [
            {"timestamp": "2026-11-28T13:00:02.292354Z", "severity": "INFO", "resource": rev("newstick-00001"),
             "httpRequest": {"status": 200, "latency": "8.6s", "requestMethod": "POST", "requestUrl": "https://newstick.example/", "userAgent": "Google-Cloud-Scheduler"}},
            {"timestamp": "2026-11-28T13:00:11.461556Z", "severity": "INFO", "resource": rev("newstick-00001"),
             "jsonPayload": {"message": "Automation completed", "path": "/api/cron/news", "result": LONG_RESULT}}],
        "meetingpolltick": [
            {"timestamp": "2026-11-28T14:00:02.329367Z", "severity": "INFO", "resource": rev("meetingpolltick-00001"),
             "httpRequest": {"status": 200, "latency": "0.3s", "requestMethod": "POST", "requestUrl": "https://meetingpolltick.example/", "userAgent": "Google-Cloud-Scheduler"}},
            {"timestamp": "2026-11-28T14:00:05.644518Z", "severity": "INFO", "resource": rev("meetingpolltick-00001"),
             "jsonPayload": {"message": "Automation completed", "path": "/api/cron/meeting-polls", "result": {"created": 0, "enabled": False}}}],
        "/api/cron/news": [{"timestamp": "2026-11-28T13:00:04.336938Z", "severity": "INFO", "resource": rev("gayiclub-web-build-2026-11-27-003"),
                            "httpRequest": {"status": 200, "latency": "7.102662s", "requestMethod": "POST", "requestUrl": "https://gayiclub.com/api/cron/news"}}],
        "/api/cron/meeting-polls": [{"timestamp": "2026-11-28T14:00:05.527356Z", "severity": "INFO", "resource": rev("gayiclub-web-build-2026-11-27-003"),
                                     "httpRequest": {"status": 200, "latency": "0.088005s", "requestMethod": "POST", "requestUrl": "https://gayiclub.com/api/cron/meeting-polls"}}],
        "errors-news": [{"timestamp": "2026-11-28T13:00:09.000001Z", "severity": "ERROR", "resource": rev("gayiclub-web-build-2026-11-27-003"), "textPayload": ERROR_TEXT}],
    }


def logs_with_next_run():
    """The 13:00 newsTick attempt never logged AttemptFinished; the next day's attempt did."""
    data = logs()
    started, nxt_started, nxt_finished = data["newsTick"][0], dict(data["newsTick"][0]), dict(data["newsTick"][1])
    nxt_started.update(timestamp="2026-11-29T13:00:02.912345678Z",
                       jsonPayload=dict(started["jsonPayload"], scheduledTime="2026-11-29T13:00:02.301234Z"))
    nxt_finished.update(timestamp="2026-11-29T13:00:13.123456789Z")
    data["newsTick"] = [started, nxt_started, nxt_finished]
    return data


def fake_entries_factory(finished=True, news_error=False, next_run=False):
    data = logs_with_next_run() if next_run else logs(finished)
    def fake(token, flt):
        filters.append(flt)
        for job in ("newsTick", "meetingPollTick"):
            if f"firebase-schedule-{job}-us-east4" in flt:
                return data[job]
        for service in ("newstick", "meetingpolltick"):
            if f'service_name="{service}"' in flt:
                return data[service]
        for route in ("/api/cron/news", "/api/cron/meeting-polls"):
            if f'requestUrl:"{route}"' in flt:
                return data[route]
        if "severity>=ERROR" in flt:
            return data["errors-news"] if news_error and "13:00:02.274417Z" in flt else []
        raise AssertionError(flt)
    return fake


def run_case(name, *, finished=True, news_error=False, fail_hosting=False, token_error=False, until=None, next_run=False):
    work, out, helpers = OUT / name / "work", OUT / name / "out", OUT / name / "helpers"
    shutil.rmtree(OUT / name, ignore_errors=True)
    for d in (work, out, helpers):
        d.mkdir(parents=True)
    shutil.copy(STUBS / "stub-read-hosting.py", work / "read-hosting.py")
    shutil.copy(STUBS / "stub-inspect.mjs", work / "inspect.mjs")
    shutil.copy(EVIDENCE / "hosting-after-daily-jobs.json", work / "hosting-source.json")
    shutil.copy(EVIDENCE / "state-after-daily-jobs.json", work / "state-source.json")
    shutil.copy(STUBS / "stub-read-queue-since.mjs", helpers / "read-queue-since.mjs")
    cap.HERE = helpers
    if fail_hosting:
        (work / "FAIL_HOSTING").write_text("")
    if token_error:
        def boom():
            raise RuntimeError(TOKEN_TEXT)
        cap.access_token = boom
    else:
        cap.access_token = lambda: "token"
    cap.entries = fake_entries_factory(finished, news_error, next_run)
    filters.clear()
    sys.argv = ["capture", "--since", "2026-11-27T16:00:00Z", "--out-dir", str(out), "--work", str(work), "--baseline-state", BASELINE,
                "--expect-revision", "gayiclub-web-build-2026-11-27-003", "--label", "test"] + (["--until", until] if until else [])
    buf = io.StringIO()
    with contextlib.redirect_stdout(buf):
        try:
            cap.main()
        except SystemExit as e:
            code = e.code
    result = json.loads((out / "daily-jobs-first-runs.json").read_text(encoding="utf-8"))
    log = (out / "job-logs-daily-first-runs.log").read_text(encoding="utf-8")
    return code, result, log, list(filters)


failures = []
def expect(cond, what):
    if not cond:
        failures.append(what)


# 1. Both runs logged, a long result and a long site error holding an address: all kept, the address reduced to its domain.
code, r, log, flt = run_case("long-text-with-error", news_error=True)
both = json.dumps(r) + log
print(f"== long-text-with-error: exit {code}, verdict {r['verdict']}, failed {r['failed_checks']}")
expect(code == 1 and r["failed_checks"] == ["newsTick.no_errors"], "long-text: wrong verdict")
expect(log.count("RESULT-END") == 16 and "SITE-ERROR-END" in log, "long-text: log text cut")
nd = next(c for c in r["checks"] if c["id"] == "newsTick.no_errors")["detail"]
expect("SITE-ERROR-START" in nd and "SITE-ERROR-END" in nd, "long-text: no_errors detail cut")
expect(SOMEONE not in both and "<address at example.org>" in both, "long-text: address not reduced to its domain")
expect("[cut]" not in both, "long-text: a [cut] marker is present")
win = r["jobs"]["newsTick"]["run_window"]
expect(win == ["2026-11-28T13:00:02.274417Z", "2026-11-28T13:00:14.443645647Z"], f"long-text: window {win}")
expect(any('timestamp >= "2026-11-28T13:00:02.274417Z" AND timestamp <= "2026-11-28T13:00:14.443645647Z"' in f for f in flt), "long-text: filter bounds")
expect(any('firebase-schedule-newsTick-us-east4" AND timestamp >= "2026-11-27T16:00:00.000000Z"' in f and "<=" not in f for f in flt), "long-text: scheduler filter")
mail = next(c for c in r["checks"] if c["id"] == "mail.none_during_runs")["detail"]
expect("not counted: 1" in mail, f"long-text: the RSVP at the run's last millisecond is not counted as during the run: {mail}")
print(f"   no_errors detail {len(nd)} characters, complete; run window {win}; {mail}")
# 2. The same logs with no error: every check passes.
code, r, log, flt = run_case("all-pass")
print(f"== all-pass: exit {code}, verdict {r['verdict']}, checks {len(r['checks'])}")
expect(code == 0 and r["verdict"] == "pass" and len(r["checks"]) == 25, "all-pass: not 25 of 25")
# 3. Attempts not finished, with --until: the run window ends at --until and the checks fail (exit 1).
code, r, log, flt = run_case("unfinished-with-until", finished=False, until="2026-11-28T14:16:08.960724Z")
print(f"== unfinished-with-until: exit {code}, verdict {r['verdict']}, failed {r['failed_checks']}, window {r['jobs']['newsTick']['run_window']}")
expect(code == 1 and "newsTick.scheduler_http_200" in r["failed_checks"] and r["jobs"]["newsTick"]["run_window"][1] == "2026-11-28T14:16:08.960724Z", "unfinished-with-until")
expect(any('timestamp <= "2026-11-28T14:16:08.960724Z"' in f for f in flt), "unfinished-with-until: scheduler filter end")
# 4. Attempts not finished, no --until: the run window has no end (up to the read).
code, r, log, flt = run_case("unfinished-no-until", finished=False)
print(f"== unfinished-no-until: exit {code}, window {r['jobs']['newsTick']['run_window']}")
expect(code == 1 and r["jobs"]["newsTick"]["run_window"][1] is None, "unfinished-no-until")
# 5. A helper fails with long output: capture error, its complete stderr and stdout and the complete traceback kept.
code, r, log, flt = run_case("helper-fails", fail_hosting=True)
errs = r["errors"]
print(f"== helper-fails: exit {code}, verdict {r['verdict']}, error entries {len(errs)}, first {len(errs[0])} characters, second {len(errs[1])} characters "
      f"and starts with the traceback header line: {errs[1].startswith('Traceback (most recent call last):')}; both complete under errors in "
      f"{OUT / 'helper-fails' / 'out' / 'daily-jobs-first-runs.json'}")
expect(code == 2 and r["verdict"] == "capture_error", "helper-fails: verdict")
expect(all(m in errs[0] for m in ("HOSTING-STDERR-START", "HOSTING-STDERR-END", "HOSTING-STDOUT-START", "HOSTING-STDOUT-END", "exited 7")), "helper-fails: output cut")
expect(MEMBER not in json.dumps(r) and "<address at example.org>" in errs[0], "helper-fails: address")
expect(errs[1].startswith("Traceback (most recent call last)") and "HOSTING-STDERR-END" in errs[1], "helper-fails: traceback cut")
expect("HOSTING-STDERR-END" in log, "helper-fails: log cut")
# 6. The token cannot be read: capture error with the complete message.
code, r, log, flt = run_case("token-fails", token_error=True)
print(f"== token-fails: exit {code}, verdict {r['verdict']}, first error entry {len(r['errors'][0])} characters, the raised error in full: "
      f"{r['errors'][0] == 'RuntimeError: ' + TOKEN_TEXT}; complete under errors in {OUT / 'token-fails' / 'out' / 'daily-jobs-first-runs.json'}")
expect(code == 2 and r["errors"][0] == "RuntimeError: " + TOKEN_TEXT and r["errors"][1].startswith("Traceback"), "token-fails")
# 7. The first attempt never finished and the job's next attempt, a day later, did: the next attempt's finish is
#    not taken for the first, and the run ends at the next attempt's scheduledTime (excluded).
code, r, log, flt = run_case("unfinished-then-next-run", next_run=True)
j = r["jobs"]["newsTick"]
print(f"== unfinished-then-next-run: exit {code}, finished {j['attempt_finished']}, window {j['run_window']}, ends before {j.get('run_ends_before')}")
expect(code == 1 and j["attempt_finished"] is None and "newsTick.scheduler_http_200" in r["failed_checks"], "next-run: the next attempt's finish was taken")
expect(j["run_window"] == ["2026-11-28T13:00:02.274417Z", None] and j.get("run_ends_before") == "2026-11-29T13:00:02.301234Z", f"next-run: window {j['run_window']}")
expect(any('timestamp >= "2026-11-28T13:00:02.274417Z" AND timestamp < "2026-11-29T13:00:02.301234Z"' in f for f in flt), "next-run: filter bounds")
m = r["jobs"]["meetingPollTick"]
expect(m["run_window"] == ["2026-11-28T14:00:02.305617Z", "2026-11-28T14:00:06.413505407Z"] and "run_ends_before" not in m, "next-run: the other job's window changed")
print("FAILURES:" if failures else "ALL CASES PASSED", *failures, sep="\n  ")
sys.exit(1 if failures else 0)
