"""Long-output and failure cases for the corrected daily-jobs-wrapper.py: stub capture and record steps that
print long output and fail, a stand-in bridge with long answers, the exact receipt request logged before the
call, and a fake clock for the wait. Each case keeps the wrapper's complete outputs in its folder under
<out-dir> (child.log, result.json, wrapper-stdout.log); the transcript shows facts about them and whole lines,
never a cut. The long test texts are longer than the cuts the version in commit e093a36 made at the same
points (the last 40 lines of the capture's output, 3,000 characters of the record step's, 2,000 of a wrapper
traceback, 1,500 of a bookkeeping traceback, 1,800 of the summary, 2,000 of the bridge's answer), so a cut
shows as a missing marker.
Usage: python3 -I -B verify_new_wrapper.py <wrapper.py> <out-dir>"""
import contextlib, importlib.util, io, json, os, shutil, socket, sys, threading
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, HTTPServer
sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
wrapper, OUT = sys.argv[1], sys.argv[2]
spec = importlib.util.spec_from_file_location("wrap", wrapper)
wrap = importlib.util.module_from_spec(spec); spec.loader.exec_module(wrap)
real_sleep = wrap.time.sleep
sleeps = []; wrap.time.sleep = lambda s: sleeps.append(s)
LONG = "BRIDGE-BODY-START " + "b" * 4000 + " BRIDGE-BODY-END"
plan, calls = [], []
class H(BaseHTTPRequestHandler):
    def do_POST(self):
        calls.append(json.loads(self.rfile.read(int(self.headers["Content-Length"]))))
        kind = plan.pop(0) if plan else "ok"
        if kind == "ok":
            status, out = 200, json.dumps({"ok": True, "result": json.dumps({"ok": True, "note": LONG})})
        elif kind == "tool-refused":
            status, out = 200, json.dumps({"ok": True, "result": json.dumps({"ok": False, "error": LONG})})
        else:
            status, out = int(kind), LONG
        out = out.encode()
        self.send_response(status); self.send_header("Content-Length", str(len(out))); self.end_headers(); self.wfile.write(out)
    def log_message(self, *a): pass
srv = HTTPServer(("127.0.0.1", 0), H); threading.Thread(target=srv.serve_forever, daemon=True).start()
s = socket.socket(); s.bind(("127.0.0.1", 0)); closed_port = s.getsockname()[1]; s.close()  # nothing listens here
failures = []
def expect(cond, what):
    if not cond:
        failures.append(what)
    return cond

def scenario(name, responses, bridge=None, precreate=False, **over):
    d = os.path.join(OUT, name); shutil.rmtree(d, ignore_errors=True); os.makedirs(d)
    cfg = {"task_id": "t", "execution_id": "e", "child_id": name, "done_path": f"{d}/done.json", "result_path": f"{d}/result.json",
           "log_path": f"{d}/child.log", "bridge_url": bridge or f"http://127.0.0.1:{srv.server_address[1]}/agent-tool",
           "wait_until": "2026-01-01T00:00:00Z", "since": "2026-01-01T00:00:00Z",
           "expect_revision": "x", "label": "x", "python": sys.executable, "path_env": "/opt/homebrew/bin:/usr/bin:/bin",
           "capture_script": f"{HERE}/stubs/long_capture.py", "record_script": f"{HERE}/stubs/long_record.py",
           "copy_tool": "-", "work": d, "capture_dir": d, "worktree": d, "note": "note.md", "evidence": "ev", "baseline_state": "-"}
    cfg.update(over)
    if cfg["note"] == "note.md":
        open(f"{d}/note.md", "w").write("n\n")
    if precreate:
        open(cfg["done_path"], "w").write("{}")
    json.dump(cfg, open(f"{d}/config.json", "w"))
    plan[:] = responses; calls.clear(); sleeps.clear(); sys.argv = ["wrapper", f"{d}/config.json"]
    buf = io.StringIO()
    with contextlib.redirect_stdout(buf):
        try:
            wrap.main()
        except SystemExit as e:
            code = e.code
    stdout = buf.getvalue(); open(f"{d}/wrapper-stdout.log", "w").write(stdout)
    log = open(cfg["log_path"]).read()
    res = json.load(open(cfg["result_path"]))
    print(f"== {name}: exit {code}, bridge calls {len(calls)}, sleeps {sleeps}, unused responses {plan}")
    return d, code, log, res, stdout

def full_output_checks(name, log, res):
    for marker in ("CAPTURE-FIRST-LINE", "capture line 001", "capture line 100", "CAPTURE-LAST-LINE", "RECORD-START-MARKER",
                   "RECORD-END-OF-STDOUT", "RECORD-ERROR-START", "RECORD-ERROR-END", "Traceback (most recent call last)"):
        expect(marker in log, f"{name}: {marker} missing from child.log")
    cap_out, rec_out = res.get("capture_output", {}), res.get("record_output", {})
    expect("CAPTURE-FIRST-LINE" in cap_out.get("stdout", "") and "CAPTURE-LAST-LINE" in cap_out.get("stderr", ""), f"{name}: capture output not stored in full")
    expect("RECORD-START-MARKER" in rec_out.get("stdout", "") and "RECORD-ERROR-END" in rec_out.get("stderr", "")
           and rec_out.get("stderr", "").lstrip().startswith("Traceback"), f"{name}: record output not stored in full")
    expect(len(res.get("failed_checks", [])) == 30, f"{name}: failed checks not all kept")

def summary_checks(name, res, d):
    summ = res["summary"]
    expect(summ.endswith(f"Details: {d}/result.json."), f"{name}: summary lost its Details pointer")
    expect(all(f"check_{i:02d}_" in summ for i in range(30)), f"{name}: summary lost failed checks")
    if calls:
        expect(calls[0]["args"]["result_summary"] == summ, f"{name}: summary sent to the bridge differs from the stored one")
    print(f"   summary {len(summ)} chars, complete and sent unchanged: {not [f for f in failures if f.startswith(name + ': summary')]}")

# 1. Long output, the receipt is written: one call, complete answer printed, no manual request.
d, code, log, res, out = scenario("long-output-receipt-written", ["ok"])
full_output_checks("long-output-receipt-written", log, res); summary_checks("long-output-receipt-written", res, d)
expect(code == 3 and len(calls) == 1 and "BRIDGE-BODY-START" in out and "BRIDGE-BODY-END" in out and "To file it by hand" not in out, "receipt-written: call or answer")
expect(log.rstrip().endswith(json.dumps(calls[0])), "receipt-written: the exact request is not the last entry of child.log")
# 2. The bridge refuses with HTTP 400: one call, complete body, manual request printed, not repeated.
d, code, log, res, out = scenario("bridge-refused-400", ["400"])
expect(len(calls) == 1 and "BRIDGE-BODY-END" in out and "To file it by hand" in out and sleeps == [], "refused-400: not exactly one call with full body and manual request")
# 3. The bridge answers HTTP 500: one call, never repeated.
d, code, log, res, out = scenario("bridge-server-error-500", ["500", "ok"])
expect(len(calls) == 1 and plan == ["ok"] and "To file it by hand" in out and sleeps == [], "server-error-500: repeated or no manual request")
# 4. The tool refuses inside an HTTP 200 answer: one call, complete answer, manual request printed.
d, code, log, res, out = scenario("tool-refused-in-200", ["tool-refused"])
expect(len(calls) == 1 and "BRIDGE-BODY-END" in out and "To file it by hand" in out, "tool-refused: manual request missing")
manual = out.split("application/json:\n", 1)[-1].strip()
expect(json.loads(manual)["args"]["result_summary"] == res["summary"], "tool-refused: manual request is not the exact request")
# 5. The bridge cannot be reached: no repeat, the complete error and the manual request printed.
d, code, log, res, out = scenario("bridge-unreachable", [], bridge=f"http://127.0.0.1:{closed_port}/agent-tool")
expect("could not reach the bridge" in out and "To file it by hand" in out and sleeps == [], "unreachable: no manual request or a wait")
logged = log.split("application/json:\n", 1)[-1].strip()
expect("file it by hand" in log and json.loads(logged)["args"]["result_summary"] == res["summary"], "unreachable: the exact request is not in child.log")
def traceback_facts(name, text, d, log):
    """What the transcript shows of a stored traceback: whole lines only, and where the complete text is."""
    last = text.rstrip().splitlines()[-1] if text.strip() else ""
    print(f"   {name}: {len(text)} characters, stored complete in {d}/result.json, the same text in child.log: {text in log}; "
          f"it starts with the traceback header line: {text.startswith('Traceback (most recent call last):')}; its last line, complete: {last!r}")
    return last


# 6. A wrapper error with a long message: complete traceback stored and logged, its last line naming the whole path.
long_python = "/nonexistent/" + "p" * 240 + "/" + "q" * 240 + "/" + "s" * 240 + "/python3"
d, code, log, res, out = scenario("wrapper-error", ["ok"], python=long_python)
we = res.get("wrapper_error", "")
last = traceback_facts("wrapper_error", we, d, log)
expect(code == 4 and we.startswith("Traceback (most recent call last)") and we.rstrip().endswith("/python3'") and long_python in last and we in log,
       "wrapper-error: traceback not complete")
# 7. A bookkeeping error with a long path: complete traceback stored and logged, exit status unchanged.
long_note = "/".join(["n" * 240] * 9)
d, code, log, res, out = scenario("bookkeeping-error", ["ok"], note=long_note)
be = res.get("bookkeeping_error", "")
last = traceback_facts("bookkeeping_error", be, d, log)
expect(code == 3 and be.startswith("Traceback (most recent call last)") and long_note in last and be in log, "bookkeeping-error: traceback not complete")
# 8. The receipt file already exists: no call.
d, code, log, res, out = scenario("receipt-exists", ["ok"], precreate=True)
expect(len(calls) == 0 and "already exists" in out, "receipt-exists: the bridge was called")
srv.shutdown()

# 9. The wait: wakes at every wall-clock minute boundary and ends at the target; after a system sleep it
#    goes on at once when the wall clock has passed the target.
clock = [datetime(2026, 11, 28, 14, 13, 17, 250000, tzinfo=timezone.utc)]
wrap.now = lambda: clock[0]
def fake_sleep(sec):
    sleeps.append(round(sec, 6)); clock[0] += timedelta(seconds=sec)
wrap.time.sleep = fake_sleep
sleeps.clear(); wrap.wait_for(datetime(2026, 11, 28, 14, 15, 0, tzinfo=timezone.utc))
print(f"== wait from 14:13:17.25 to 14:15:00: sleeps {sleeps}, ended at {clock[0].time()}")
expect(sleeps == [42.75, 60.0] and clock[0] == datetime(2026, 11, 28, 14, 15, tzinfo=timezone.utc), "wait: not minute boundaries")
clock[0] = datetime(2026, 11, 28, 14, 14, 30, tzinfo=timezone.utc); sleeps.clear()
wrap.time.sleep = lambda sec: (sleeps.append(round(sec, 6)), clock.__setitem__(0, clock[0] + timedelta(hours=3)))  # the Mac slept 3 hours
wrap.wait_for(datetime(2026, 11, 28, 14, 15, 0, tzinfo=timezone.utc))
print(f"== wait with a three-hour system sleep during the first sleep: sleeps {sleeps}, ended at {clock[0].time()}")
expect(sleeps == [30.0], "wait after system sleep: slept again")
clock[0] = datetime(2026, 11, 28, 14, 14, 59, 900000, tzinfo=timezone.utc); sleeps.clear(); wrap.time.sleep = fake_sleep
wrap.wait_for(datetime(2026, 11, 28, 14, 15, 0, 0, tzinfo=timezone.utc))
print(f"== wait from 14:14:59.9: sleeps {sleeps}")
expect(sleeps == [0.1], "wait near the target")
print("FAILURES:" if failures else "ALL CASES PASSED", *failures, sep="\n  ")
sys.exit(1 if failures else 0)
