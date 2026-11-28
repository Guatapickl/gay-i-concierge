"""Reproduces the November 28 review's finding about daily-jobs-wrapper.py: run a version of the wrapper with
stub capture and record steps that print long output and fail, and a stand-in bridge that answers with a long
body, then report what survives in child.log, wrapper-result.json and stdout. Waits are skipped (time.sleep is
replaced); nothing outside <out-dir> is written. The transcript shows facts about what survives, never a cut of
its own; each case's folder under <out-dir> keeps everything the wrapper wrote (child.log, result.json,
wrapper-stdout.log). The long test texts are longer than the cuts the version in commit e093a36 made (the last
40 lines of the capture's output, 3,000 characters of the record step's, 2,000 of a wrapper traceback, 1,500 of
a bookkeeping traceback, 1,800 of the summary, 2,000 of the bridge's answer), so its cuts show as missing markers.

Usage: python3 -I -B repro_old_wrapper.py <wrapper.py> <out-dir>
For the version that ran on November 28:
  git show e093a36:docs/launch/evidence/date-picking-organizer-rollout/scripts/daily-jobs-wrapper.py > <scratch>/old-wrapper.py
"""
import contextlib, importlib.util, io, json, os, shutil, sys, threading
from http.server import BaseHTTPRequestHandler, HTTPServer
sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
wrapper, OUT = sys.argv[1], sys.argv[2]
spec = importlib.util.spec_from_file_location("wrap", wrapper)
wrap = importlib.util.module_from_spec(spec); spec.loader.exec_module(wrap)
sleeps = []; wrap.time.sleep = lambda s: sleeps.append(s)
plan, calls = [], []
BODY = "BRIDGE-BODY-START " + "b" * 4000 + " BRIDGE-BODY-END"


class H(BaseHTTPRequestHandler):
    def do_POST(self):
        calls.append(json.loads(self.rfile.read(int(self.headers["Content-Length"]))))
        status = plan.pop(0) if plan else 200
        out = BODY.encode()
        self.send_response(status); self.send_header("Content-Length", str(len(out))); self.end_headers(); self.wfile.write(out)

    def log_message(self, *a):
        pass


srv = HTTPServer(("127.0.0.1", 0), H); threading.Thread(target=srv.serve_forever, daemon=True).start()


def scenario(name, responses, **over):
    d = os.path.join(OUT, name); shutil.rmtree(d, ignore_errors=True); os.makedirs(d)
    cfg = {"task_id": "t", "execution_id": "e", "child_id": name, "done_path": f"{d}/done.json", "result_path": f"{d}/result.json",
           "log_path": f"{d}/child.log", "bridge_url": f"http://127.0.0.1:{srv.server_address[1]}/agent-tool",
           "wait_until": "2026-01-01T00:00:00Z", "ready_by": "2026-01-01T00:00:00Z", "since": "2026-01-01T00:00:00Z",
           "expect_revision": "x", "label": "x", "python": sys.executable, "path_env": "/opt/homebrew/bin:/usr/bin:/bin",
           "capture_script": f"{HERE}/stubs/long_capture.py", "record_script": f"{HERE}/stubs/long_record.py",
           "copy_tool": "-", "work": d, "capture_dir": d, "worktree": d, "note": "note.md", "evidence": "ev", "baseline_state": "-"}
    cfg.update(over)
    if cfg["note"] == "note.md":
        open(f"{d}/note.md", "w").write("n\n")
    json.dump(cfg, open(f"{d}/config.json", "w"))
    plan[:] = responses; calls.clear(); sleeps.clear(); sys.argv = ["wrapper", f"{d}/config.json"]
    buf = io.StringIO()
    with contextlib.redirect_stdout(buf):
        try:
            wrap.main()
        except SystemExit as e:
            code = e.code
    stdout = buf.getvalue(); open(f"{d}/wrapper-stdout.log", "w").write(stdout)
    log = open(cfg["log_path"]).read() if os.path.exists(cfg["log_path"]) else ""
    res = json.load(open(cfg["result_path"])) if os.path.exists(cfg["result_path"]) else {}
    summary = res.get("summary", "")
    sent = calls[0]["args"]["result_summary"] if calls else ""
    print(f"== {name}: exit {code}, bridge calls {len(calls)}")
    for marker in ("CAPTURE-FIRST-LINE", "capture line 001", "CAPTURE-LAST-LINE", "RECORD-START-MARKER", "RECORD-END-OF-STDOUT",
                   "RECORD-ERROR-START", "RECORD-ERROR-END", "Traceback (most recent call last)"):
        print(f"   {marker!r} in child.log: {marker in log}")
    for key in ("wrapper_error", "bookkeeping_error"):
        if key in res:
            v = res[key]
            print(f"   result[{key!r}]: {len(v)} characters, starts with the Traceback header: {v.startswith('Traceback')}; "
                  f"the value as this wrapper stored it is in {d}/result.json")
    if summary:
        print(f"   summary: {len(summary)} characters, sent to the bridge: {len(sent)} characters, keeps its 'Details:' pointer: {'Details:' in summary}")
    print(f"   stdout: bridge body start shown {'BRIDGE-BODY-START' in stdout}, bridge body end shown {'BRIDGE-BODY-END' in stdout}, "
          f"the shortening announced: {any(w in stdout for w in ('[cut]', 'shortened', 'truncated'))}")


scenario("long-output-ok-answer", [200])
scenario("long-output-refused", [400])
scenario("wrapper-error", [200], python="/nonexistent/" + "p" * 240 + "/" + "q" * 240 + "/" + "s" * 240 + "/python3")
scenario("bookkeeping-error", [200], note="/".join(["n" * 240] * 9))
srv.shutdown()
