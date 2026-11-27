"""The registered background child for the build 2 rollout's check of the two daily jobs (Nexus task
8cb5ae9a). It changes nothing on the live project.

1. Waits, looking at the clock once a minute (so a sleeping Mac only delays it), until `wait_until`,
   which is after the first scheduled runs of newsTick (8:00 AM New York) and meetingPollTick (9:00 AM
   New York) on build 2. It logs a heartbeat line every 30 minutes.
2. Runs capture-daily-first-runs.py (read-only; it keeps reading until both runs are logged or
   `ready_by`, and stops repeating failed reads two hours after that), then record-daily-first-runs.py
   --commit, which writes the result into the rollout note, copies the evidence and commits exactly
   those paths.
3. Writes `result_path` (exit codes, verdict, failed checks, commit, the SHA-256 of every evidence file)
   and its last log lines, and only then files the done receipt with the Praxis bridge's
   write_done_receipt and the real exit status: 0 all checks passed and the record was committed,
   1 a check failed, 2 the capture could not read, 3 the record step failed, 4 this wrapper failed.
   Registered files are never touched after the receipt; the bridge's answer goes to stdout only.
   The receipt call is repeated only while the bridge cannot be reached (or answers with a server
   error, at most three times), never once the receipt file exists or after the bridge refused it.

Usage: python3 -I daily-jobs-wrapper.py <config.json>
"""
import hashlib, json, os, subprocess, sys, time, traceback
from datetime import datetime, timezone
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

CAPTURE_LIMIT = 5 * 3600  # longer than the capture's own worst case (ready_by plus two hours, plus one last read)


def now():
    return datetime.now(timezone.utc)


def stamp():
    return now().strftime("%Y-%m-%dT%H:%M:%SZ")


def parse(value):
    return datetime.fromisoformat(value.replace("Z", "+00:00")).astimezone(timezone.utc)


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def main():
    cfg = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
    log_path, result_path, done_path = Path(cfg["log_path"]), Path(cfg["result_path"]), Path(cfg["done_path"])
    log_path.parent.mkdir(parents=True, exist_ok=True)

    def log(message):
        try:
            with open(log_path, "a", encoding="utf-8") as f:
                f.write(f"{stamp()} {message}\n")
        except OSError as exc:  # never let logging stop the work or the receipt
            print(f"{stamp()} could not write the log ({exc}): {message}", flush=True)

    env = dict(os.environ, PATH=cfg["path_env"])
    result = {"child_id": cfg["child_id"], "started": stamp(), "wait_until": cfg["wait_until"], "pid": os.getpid()}
    log(f"started, pid {os.getpid()}, waiting until {cfg['wait_until']} (config {sys.argv[1]})")
    code, rec_stdout = 4, ""
    try:
        target, last_beat = parse(cfg["wait_until"]), now()
        while now() < target:
            time.sleep(60)
            if (now() - last_beat).total_seconds() >= 1800:
                log("waiting")
                last_beat = now()
        result["ran_at"] = stamp()
        log("capture: starting")
        cap = subprocess.run([cfg["python"], "-I", cfg["capture_script"], "--since", cfg["since"], "--ready-by", cfg["ready_by"],
                              "--out-dir", cfg["capture_dir"], "--work", cfg["work"], "--baseline-state", cfg["baseline_state"],
                              "--expect-revision", cfg["expect_revision"], "--label", cfg["label"]],
                             capture_output=True, text=True, env=env, cwd=cfg["work"], timeout=CAPTURE_LIMIT)
        result["capture_exit"] = cap.returncode
        log(f"capture: exit {cap.returncode}; last lines:\n" + "\n".join((cap.stdout + cap.stderr).strip().splitlines()[-40:]))
        rec = subprocess.run([cfg["python"], "-I", cfg["record_script"], "--capture-dir", cfg["capture_dir"], "--work", cfg["work"],
                              "--worktree", cfg["worktree"], "--note", cfg["note"], "--evidence", cfg["evidence"],
                              "--copy-tool", cfg["copy_tool"], "--task-id", cfg["task_id"], "--commit"],
                             capture_output=True, text=True, env=env, cwd=cfg["work"], timeout=1800)
        result["record_exit"], rec_stdout = rec.returncode, rec.stdout
        log(f"record: exit {rec.returncode}; output:\n" + (rec.stdout + rec.stderr).strip()[-3000:])
        code = 0 if cap.returncode == 0 and rec.returncode == 0 else (3 if rec.returncode != 0 else cap.returncode)
        if code not in (0, 1, 2, 3):
            code = 4
    except Exception:
        result["wrapper_error"] = traceback.format_exc()[-2000:]
        log("wrapper error:\n" + result["wrapper_error"])
        code = 4
    try:  # bookkeeping only: it never changes the exit status decided above
        for out_line in rec_stdout.splitlines():
            if out_line.startswith('{"commit"'):
                result["commit"] = json.loads(out_line)["commit"]
        cap_file = Path(cfg["capture_dir"]) / "daily-jobs-first-runs.json"
        if cap_file.is_file():
            c = json.loads(cap_file.read_text(encoding="utf-8"))
            result.update(verdict=c.get("verdict"), failed_checks=c.get("failed_checks"), checks=len(c.get("checks", [])),
                          runs={k: {"scheduled": v.get("scheduled_time"), "scheduler_http": v.get("scheduler_http_status"),
                                    "site": [(r.get("status"), r.get("revision")) for r in v.get("site_requests", [])]}
                                for k, v in c.get("jobs", {}).items()})
        evidence = Path(cfg["worktree"]) / cfg["evidence"]
        result["evidence_sha256"] = {name: sha256(evidence / name) for name in
                                     ("daily-jobs-first-runs.json", "job-logs-daily-first-runs.log", f"hosting-{cfg['label']}.json",
                                      f"state-{cfg['label']}.json", f"queue-since-{cfg['label']}.json") if (evidence / name).is_file()}
        result["note_sha256"] = sha256(Path(cfg["worktree"]) / cfg["note"])
    except Exception:
        result["bookkeeping_error"] = traceback.format_exc()[-1500:]
        log("bookkeeping error (the exit status is unchanged):\n" + result["bookkeeping_error"])
    result["exit_code"] = code
    result["finished"] = stamp()
    try:
        runs = "; ".join(f"{k} scheduled {v['scheduled']}, scheduler HTTP {v['scheduler_http']}, site " +
                         (", ".join(f"HTTP {status} on {revision}" for status, revision in v["site"]) or "not logged")
                         for k, v in result.get("runs", {}).items())
        summary = (f"Daily jobs' first runs on build 2: verdict {result.get('verdict', 'unknown')}, exit {code} "
                   f"(capture {result.get('capture_exit')}, record {result.get('record_exit')}). {(runs + '.') if runs else 'No run facts.'} "
                   f"Failed checks: {', '.join(result.get('failed_checks') or []) or 'none'} of {result.get('checks', 0)}. "
                   f"Note and evidence committed as {result.get('commit', 'nothing (not committed)')}. Details: {result_path}.")[:1800]
    except Exception as exc:  # a summary must never stop the receipt
        summary = f"Daily jobs' first runs on build 2: exit {code}; the summary could not be built ({exc!r:.200}). Details: {result_path}."
    result["summary"] = summary
    try:
        result_path.write_text(json.dumps(result, indent=2, default=str) + "\n", encoding="utf-8")
    except OSError as exc:  # the receipt is still filed; write_done_receipt refuses it if a registered file is missing
        print(f"{stamp()} could not write the result: {exc}", flush=True)
    log(f"finished with exit {code}; filing the done receipt next. {summary}")
    # No registered file is written after this point.
    args = {"task_id": cfg["task_id"], "execution_id": cfg["execution_id"], "child_id": cfg["child_id"],
            "done_path": cfg["done_path"], "exit_code": code, "result_summary": summary}
    server_errors = 0
    for attempt in range(1, 25):
        if done_path.exists():  # an earlier call wrote it (for example one whose answer timed out)
            print(f"{stamp()} receipt attempt {attempt}: the receipt file exists; not calling again", flush=True)
            break
        try:
            req = Request(cfg["bridge_url"], data=json.dumps({"name": "write_done_receipt", "args": args}).encode(),
                          headers={"Content-Type": "application/json"})
            with urlopen(req, timeout=120) as r:
                answer = r.read().decode("utf-8", "replace")
            print(f"{stamp()} receipt attempt {attempt}: {answer[:2000]}", flush=True)
            break
        except HTTPError as exc:  # the bridge answered; show why
            body = exc.read().decode("utf-8", "replace")[:2000]
            print(f"{stamp()} receipt attempt {attempt}: the bridge answered HTTP {exc.code}: {body}", flush=True)
            server_errors += 1
            if exc.code < 500 or server_errors >= 3:  # a refusal will not change; a server error is tried three times
                break
            time.sleep(300)
        except (URLError, OSError) as exc:  # the bridge is down, restarting or slow; the tool writes a receipt once at most
            print(f"{stamp()} receipt attempt {attempt}: bridge unreachable or slow: {exc}", flush=True)
            time.sleep(300)
    sys.exit(code)


if __name__ == "__main__":
    main()
