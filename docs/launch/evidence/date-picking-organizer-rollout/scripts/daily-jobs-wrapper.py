"""The registered background child for the build 2 rollout's check of the two daily jobs (Nexus task
8cb5ae9a). It changes nothing on the live project. The run on November 28, 2026 used the version of this
file in commit e093a36; this version does the same steps with no limit of its own and keeps every
diagnostic in full.

1. Waits until `wait_until`, which should be after both runs have finished: after the later job's
   scheduled time plus the attempt deadline on its Cloud Scheduler job. It looks at the wall clock at
   every minute boundary, because unix-cron schedules run in whole minutes and because a sleeping Mac
   pauses the monotonic clock that time.sleep uses: after a wake it goes on at the next minute boundary.
2. Runs capture-daily-first-runs.py once (read-only; `until` in the config, if present, is passed on),
   then record-daily-first-runs.py --commit, which writes the result into the rollout note, copies the
   evidence and commits exactly those paths. Neither step is given a time limit.
3. Writes `result_path` (exit codes, verdict, failed checks, commit, the SHA-256 of every evidence file,
   the complete output of both steps and any complete traceback) and logs the same in full to `log_path`,
   with the exact receipt request to send by hand if no receipt appears; only then it files the done
   receipt with the Praxis bridge's write_done_receipt and the real exit status: 0 all checks passed and
   the record was committed, 1 a check failed, 2 the capture could not read, 3 the record step failed,
   4 this wrapper failed. The receipt is filed once and never repeated (the tool writes a receipt at most
   once): the bridge's complete answer goes to stdout, and if the receipt was not written, so does the
   exact request again. Praxis holds the task until a receipt exists. Registered files are never touched
   after the receipt.

Usage: python3 -I daily-jobs-wrapper.py <config.json>
"""
import hashlib, json, os, subprocess, sys, time, traceback
from datetime import datetime, timezone
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen


def now():
    return datetime.now(timezone.utc)


def stamp():
    return now().strftime("%Y-%m-%dT%H:%M:%SZ")


def parse(value):
    return datetime.fromisoformat(value.replace("Z", "+00:00")).astimezone(timezone.utc)


def sha256(path):
    with open(path, "rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def wait_for(target):
    """Sleep until `target`, waking at every wall-clock minute boundary (a minute is 60 seconds) to look at
    the wall clock, so a pause in the monotonic clock during system sleep delays it only to the next one."""
    while (current := now()) < target:
        to_next_minute = 60 - current.second - current.microsecond / 1_000_000
        time.sleep(min((target - current).total_seconds(), to_next_minute))


def receipt_written(answer):
    """True when the bridge ran write_done_receipt and the tool itself reported ok."""
    try:
        outer = json.loads(answer)
        inner = json.loads(outer["result"]) if isinstance(outer.get("result"), str) else outer.get("result")
        return outer.get("ok") is True and isinstance(inner, dict) and inner.get("ok") is True
    except (ValueError, TypeError, KeyError):
        return False


def main():
    cfg = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
    log_path, result_path, done_path = Path(cfg["log_path"]), Path(cfg["result_path"]), Path(cfg["done_path"])
    log_path.parent.mkdir(parents=True, exist_ok=True)

    def log(message):
        try:
            with open(log_path, "a", encoding="utf-8") as f:
                f.write(f"{stamp()} {message}\n")
        except OSError as exc:  # never let logging stop the work or the receipt
            print(f"{stamp()} could not write the log ({exc!r}): {message}", flush=True)

    env = dict(os.environ, PATH=cfg["path_env"])
    result = {"child_id": cfg["child_id"], "started": stamp(), "wait_until": cfg["wait_until"], "pid": os.getpid()}
    log(f"started, pid {os.getpid()}, waiting until {cfg['wait_until']} (config {sys.argv[1]})")
    code, rec_stdout = 4, ""
    try:
        wait_for(parse(cfg["wait_until"]))
        result["ran_at"] = stamp()
        log("capture: starting")
        capture = [cfg["python"], "-I", cfg["capture_script"], "--since", cfg["since"], "--out-dir", cfg["capture_dir"],
                   "--work", cfg["work"], "--baseline-state", cfg["baseline_state"], "--expect-revision", cfg["expect_revision"],
                   "--label", cfg["label"]] + (["--until", cfg["until"]] if cfg.get("until") else [])
        cap = subprocess.run(capture, capture_output=True, text=True, env=env, cwd=cfg["work"])
        result["capture_exit"] = cap.returncode
        result["capture_output"] = {"stdout": cap.stdout, "stderr": cap.stderr}
        log(f"capture: exit {cap.returncode}; complete stdout:\n{cap.stdout}\ncomplete stderr:\n{cap.stderr}")
        rec = subprocess.run([cfg["python"], "-I", cfg["record_script"], "--capture-dir", cfg["capture_dir"], "--work", cfg["work"],
                              "--worktree", cfg["worktree"], "--note", cfg["note"], "--evidence", cfg["evidence"],
                              "--copy-tool", cfg["copy_tool"], "--task-id", cfg["task_id"], "--commit"],
                             capture_output=True, text=True, env=env, cwd=cfg["work"])
        result["record_exit"], rec_stdout = rec.returncode, rec.stdout
        result["record_output"] = {"stdout": rec.stdout, "stderr": rec.stderr}
        log(f"record: exit {rec.returncode}; complete stdout:\n{rec.stdout}\ncomplete stderr:\n{rec.stderr}")
        code = 0 if cap.returncode == 0 and rec.returncode == 0 else (3 if rec.returncode != 0 else cap.returncode)
        if code not in (0, 1, 2, 3):
            code = 4
    except Exception:
        result["wrapper_error"] = traceback.format_exc()
        log("wrapper error (complete traceback):\n" + result["wrapper_error"])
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
        result["bookkeeping_error"] = traceback.format_exc()
        log("bookkeeping error, complete traceback (the exit status is unchanged):\n" + result["bookkeeping_error"])
    result["exit_code"] = code
    result["finished"] = stamp()
    try:
        runs = "; ".join(f"{k} scheduled {v['scheduled']}, scheduler HTTP {v['scheduler_http']}, site " +
                         (", ".join(f"HTTP {status} on {revision}" for status, revision in v["site"]) or "not logged")
                         for k, v in result.get("runs", {}).items())
        summary = (f"Daily jobs' first runs on build 2: verdict {result.get('verdict', 'unknown')}, exit {code} "
                   f"(capture {result.get('capture_exit')}, record {result.get('record_exit')}). {(runs + '.') if runs else 'No run facts.'} "
                   f"Failed checks: {', '.join(result.get('failed_checks') or []) or 'none'} of {result.get('checks', 0)}. "
                   f"Note and evidence committed as {result.get('commit', 'nothing (not committed)')}. Details: {result_path}.")
    except Exception as exc:  # a summary must never stop the receipt
        summary = f"Daily jobs' first runs on build 2: exit {code}; the summary could not be built ({exc!r}). Details: {result_path}."
    result["summary"] = summary
    try:
        result_path.write_text(json.dumps(result, indent=2, default=str) + "\n", encoding="utf-8")
    except OSError as exc:  # the receipt is still filed; write_done_receipt refuses it if a registered file is missing
        print(f"{stamp()} could not write the result: {exc!r}", flush=True)
    request = json.dumps({"name": "write_done_receipt", "args": {
        "task_id": cfg["task_id"], "execution_id": cfg["execution_id"], "child_id": cfg["child_id"],
        "done_path": cfg["done_path"], "exit_code": code, "result_summary": summary}})
    # The request goes into the log before the call, so it is on record even if the bridge never answers.
    log(f"finished with exit {code}; filing the done receipt next. {summary}\nIf no receipt appears at {done_path}, "
        f"file it by hand: POST this exact JSON to {cfg['bridge_url']} with Content-Type: application/json:\n{request}")
    # No registered file is written after this point.
    if done_path.exists():
        print(f"{stamp()} the receipt file already exists; write_done_receipt is not called", flush=True)
        sys.exit(code)
    answer = None
    try:
        with urlopen(Request(cfg["bridge_url"], data=request.encode(), headers={"Content-Type": "application/json"})) as r:
            answer = r.read().decode("utf-8", "replace")
        print(f"{stamp()} write_done_receipt answered (complete): {answer}", flush=True)
    except HTTPError as exc:  # the bridge answered with an error status; HTTPError is a URLError, so it comes first
        print(f"{stamp()} write_done_receipt: the bridge answered HTTP {exc.code} (complete body): "
              f"{exc.read().decode('utf-8', 'replace')}", flush=True)
    except (URLError, OSError) as exc:
        print(f"{stamp()} write_done_receipt could not reach the bridge: {exc!r}", flush=True)
    if answer is None or not receipt_written(answer):
        print(f"{stamp()} the receipt was not written and is not filed again by this wrapper. To file it by hand, POST "
              f"this exact JSON to {cfg['bridge_url']} with Content-Type: application/json:\n{request}", flush=True)
    sys.exit(code)


if __name__ == "__main__":
    main()
