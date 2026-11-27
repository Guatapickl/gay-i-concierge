"""Write what capture-daily-first-runs.py found into the rollout note, copy its files into the evidence
folder and, with --commit, commit exactly those paths (Nexus task 8cb5ae9a). It records the capture as
it is: passed, failed or unable to read.

It replaces the text between the note's two marker pairs,
  <!-- daily-jobs-first-runs:begin --> ... <!-- daily-jobs-first-runs:end -->   (the results)
  <!-- daily-jobs-status:begin --> ... <!-- daily-jobs-status:end -->           (one line in "Not done or not proven")
copies the capture's files with copy-evidence.py (strict UTF-8, no email address, never overwrites),
checks the note (strict UTF-8, no em or en dash, no mojibake, no email address) and stages and commits
only the note and the copied files. With --commit it first refuses, changing nothing, if anything is
staged or the note has uncommitted changes. Exit 0 on success; 1 on any failure, with nothing committed.

Usage: python3 -I record-daily-first-runs.py --capture-dir <dir> --work <work-folder> --worktree <repo>
         --note <path-in-repo> --evidence <dir-in-repo> --copy-tool <copy-evidence.py> --task-id <id> [--commit]
"""
import argparse, json, os, re, subprocess, sys, time
from datetime import datetime, timezone
from pathlib import Path

BEGIN, END = "<!-- daily-jobs-first-runs:begin -->", "<!-- daily-jobs-first-runs:end -->"
STATUS_BEGIN, STATUS_END = "<!-- daily-jobs-status:begin -->", "<!-- daily-jobs-status:end -->"
EMAIL = re.compile(r"[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})")
ANSI = re.compile(r"\x1b\[[0-9;?]*[ -/]*[@-~]")
MOJIBAKE = ("\u00c3", "\u00e2\u20ac", "\u00c2\u00a0", "\ufffd")  # typical double-encoding marks


def clean(text, limit=300, code_span=False):
    """External text (log messages, errors) made safe for the note: no address, no dash, no colour code, no
    table pipe or backtick, and, outside a code span, "<" escaped so Markdown cannot read an error such as
    <urlopen error ...> as a tag (inside a code span Markdown shows text as it is, so it is left alone)."""
    text = ANSI.sub("", str(text)).replace("\u2014", "-").replace("\u2013", "-").replace("|", "/").replace("\n", " ")
    text = EMAIL.sub(lambda m: f"<address at {m.group(1)}>", text)
    text = (text if len(text) <= limit else text[:limit] + " [cut]").replace("`", "'")
    return text if code_span else text.replace("<", "\\<")


def hms(value):
    """'2026-11-28T13:00:02.289836Z' -> '13:00:02'."""
    return str(value)[11:19] if value else "not logged"


def seconds(latency):
    try:
        return f"{float(str(latency).rstrip('s')):.1f} s"
    except ValueError:
        return clean(latency)


def job_row(j):
    if not j.get("found"):
        return f"| not logged | `{j['job']}` | no scheduled attempt in the window | | | | |"
    fn = ", ".join(f"HTTP {r['status']}" for r in j.get("function_requests", [])) or "not logged"
    site = "; ".join(f"{r['method']} `{r['path']}`, {r['status']} in {seconds(r['latency'])}" for r in j.get("site_requests", [])) or "not logged"
    served = ", ".join(f"`{str(r['revision']).removeprefix('gayiclub-web-')}`" for r in j.get("site_requests", [])) or "not logged"
    done = [c for c in j.get("function_completed", []) if c.get("path") == j["route"]]
    result = done[0]["result"] if done else None
    if j["job"] == "newsTick" and isinstance(result, dict):
        sources = result.get("sources", [])
        answer = "answered ok" if result.get("ok") is True else f"ok was {clean(json.dumps(result.get('ok')), 40)}"
        logged = (f"\"Automation completed\" at {hms(done[0]['timestamp'])}: {answer}, news items inserted "
                  f"{result.get('inserted')}, updated {result.get('updated')}, skipped {result.get('skipped')}, "
                  f"{sum(1 for s in sources if s.get('ok'))} of {len(sources)} sources read")
    elif isinstance(result, dict):
        logged = f"\"Automation completed\" at {hms(done[0]['timestamp'])}: `{clean(json.dumps(result, sort_keys=True), 120, code_span=True)}`"
    else:
        logged = "no \"Automation completed\" line"
    problems = len(j.get("function_warnings_or_worse", [])) + len(j.get("site_errors", []))
    if problems:
        logged += f"; {problems} warning or error entries (see `job-logs-daily-first-runs.log`)"
    return (f"| {str(j.get('scheduled_time'))[:10]} {hms(j.get('scheduled_time'))} | `{j['job']}` | HTTP {j.get('scheduler_http_status')}, "
            f"finished {hms(j.get('attempt_finished'))} | {fn} | {site} | {served} | {logged} |")


def render(cap):
    checks = cap.get("checks", [])
    passed = sum(1 for c in checks if c["ok"])
    jobs = cap.get("jobs", {})
    files = ["daily-jobs-first-runs.json", "job-logs-daily-first-runs.log"]
    if cap.get("hosting"):
        files.append(cap["hosting"]["file"])
    if cap.get("state"):
        files.append(cap["state"]["file"])
    if cap.get("queue_since"):
        files.append(cap["queue_since"]["file"])
    head = f"Captured at {hms(cap.get('captured_at'))} UTC on {str(cap.get('captured_at'))[:10]} by the background capture, from Cloud Logging and read-only data reads ({', '.join(f'`{f}`' for f in files)})."
    if cap["verdict"] == "pass":
        verdict = (f"**Both daily jobs ran on build 2, answered without error and started nothing.** All {len(checks)} checks passed.")
        status = (f"**The two daily jobs' first runs on build 2 are recorded**: `newsTick` at {hms(jobs.get('newsTick', {}).get('scheduled_time'))} and "
                  f"`meetingPollTick` at {hms(jobs.get('meetingPollTick', {}).get('scheduled_time'))} UTC on "
                  f"{str(jobs.get('newsTick', {}).get('scheduled_time'))[:10]}, both answered 200 and started nothing (\"Scheduled jobs after the release\").")
    elif cap["verdict"] == "fail":
        verdict = (f"**Not every check passed: {passed} of {len(checks)}.** Failed: {', '.join(f'`{c}`' for c in cap.get('failed_checks', []))}. "
                   "This needs a look; the capture itself changed nothing on the live project.")
        status = (f"**The two daily jobs' first runs on build 2 did not pass every check** ({', '.join(f'`{c}`' for c in cap.get('failed_checks', []))}); "
                  "see \"Scheduled jobs after the release\".")
    else:
        verdict = (f"**The capture could not finish reading**: {clean('; '.join(cap.get('errors', [])[:1]))}. Nothing about the daily jobs' first runs "
                   "on build 2 is proven by it; repeat it by hand with the command in \"Evidence and how to repeat the checks\".")
        status = "**The two daily jobs' first runs on build 2 are not proven**: the background capture could not finish reading (\"Scheduled jobs after the release\")."
    lines = [head, "", verdict, ""]
    if jobs:
        lines += ["| UTC | Job | Cloud Scheduler | Function | Site | Served by | Logged |", "| --- | --- | --- | --- | --- | --- | --- |"]
        lines += [job_row(j) for j in jobs.values()]
        lines.append("")
    if checks:
        lines.append("Checks:")
        lines.append("")
        lines += [f"- {'passed' if c['ok'] else '**FAILED**'}: `{c['id']}`: {clean(c['detail'], 400)}" for c in checks]
    return "\n".join(lines), status


def replace_between(text, begin, end, body):
    i, k = text.find(begin), text.find(end)
    if i < 0 or k < 0 or k < i or text.count(begin) != 1 or text.count(end) != 1:
        raise RuntimeError(f"markers {begin} / {end} not found exactly once in order")
    return text[:i + len(begin)] + "\n" + body + "\n" + text[k:]


def git(worktree, *args, check=True):
    p = subprocess.run(["git", "-C", str(worktree), *args], capture_output=True, text=True, timeout=120)
    if check and p.returncode != 0:
        raise RuntimeError(f"git {' '.join(args)} exited {p.returncode}: {clean(p.stderr or p.stdout, 600)}")
    return p.stdout


def main():
    ap = argparse.ArgumentParser()
    for name in ("--capture-dir", "--work", "--worktree", "--note", "--evidence", "--copy-tool", "--task-id"):
        ap.add_argument(name, required=True)
    ap.add_argument("--commit", action="store_true")
    a = ap.parse_args()
    capture_dir, work, worktree = Path(a.capture_dir), Path(a.work), Path(a.worktree)
    note, evidence = worktree / a.note, worktree / a.evidence
    cap = json.loads((capture_dir / "daily-jobs-first-runs.json").read_text(encoding="utf-8"))
    label = cap.get("label", "after-daily-jobs")

    # 1. The files to copy: (source relative to the work folder, name in the evidence folder).
    copies = [(capture_dir / "daily-jobs-first-runs.json", "daily-jobs-first-runs.json"),
              (capture_dir / "job-logs-daily-first-runs.log", "job-logs-daily-first-runs.log")]
    if cap.get("hosting"):
        copies.append((work / cap["hosting"]["file"], cap["hosting"]["file"]))
    if cap.get("state"):
        copies.append((work / cap["state"]["file"], cap["state"]["file"]))
    if cap.get("queue_since"):
        copies.append((capture_dir / cap["queue_since"]["file"], cap["queue_since"]["file"]))
    for src, dest in copies:
        if not src.is_file():
            raise RuntimeError(f"capture file missing: {src}")
        if (evidence / dest).exists():
            raise RuntimeError(f"evidence file already exists, not overwritten: {dest}")
    if a.commit:  # refuse now, before anything is copied or written, if the commit could not be exactly ours
        lock = Path(git(worktree, "rev-parse", "--git-path", "index.lock").strip())
        lock = lock if lock.is_absolute() else worktree / lock
        for _ in range(60):  # wait up to two minutes for another git command in this worktree to finish
            if not lock.exists():
                break
            time.sleep(2)
        if git(worktree, "diff", "--cached", "--name-only").strip():
            raise RuntimeError("something else is already staged in the worktree; nothing was changed")
        if git(worktree, "status", "--porcelain", "--", a.note).strip():
            raise RuntimeError(f"{a.note} has uncommitted changes, which this commit must not carry; nothing was changed")

    # 2. The note: render, replace between the markers, check, write.
    block, status = render(cap)
    text = note.read_bytes().decode("utf-8")
    new = replace_between(replace_between(text, BEGIN, END, block), STATUS_BEGIN, STATUS_END, "- " + status)
    problems = []
    if "\u2014" in new or "\u2013" in new:
        problems.append("em or en dash in the note")
    if any(m in new for m in MOJIBAKE):
        problems.append("mojibake in the note")
    if EMAIL.search(new):
        problems.append("email address in the note")
    if problems:
        raise RuntimeError("; ".join(problems))

    # 3. Copy the evidence (strict UTF-8, no address, no overwrite), then write the note.
    specs = [f"{os.path.relpath(src, work)}={dest}" for src, dest in copies]
    p = subprocess.run([sys.executable, "-I", a.copy_tool, str(work), str(evidence), *specs], capture_output=True, text=True, timeout=120)
    print(p.stdout.strip())
    if p.returncode != 0:
        raise RuntimeError(f"copy-evidence.py exited {p.returncode}: {clean(p.stdout + p.stderr, 600)}")
    for _, dest in copies:
        (evidence / dest).read_bytes().decode("utf-8")  # strict
    note.write_bytes(new.encode("utf-8"))
    print(f"note updated: verdict {cap['verdict']}")

    # 4. Commit exactly these paths.
    if not a.commit:
        print("not committed (--commit not given)")
        return
    paths = [a.note] + [os.path.join(a.evidence, dest) for _, dest in copies]
    if git(worktree, "diff", "--cached", "--name-only").strip():
        raise RuntimeError("something was staged while the note was written; not committing")
    git(worktree, "add", "--", *paths)
    staged = sorted(git(worktree, "diff", "--cached", "--name-only").split())
    if staged != sorted(paths):
        raise RuntimeError(f"staged paths differ from the expected ones: {staged}")
    jobs = cap.get("jobs", {})
    message = (f"Record the daily jobs' first runs on build 2 ({cap['verdict']})\n\n"
               f"newsTick scheduled {jobs.get('newsTick', {}).get('scheduled_time')} and meetingPollTick scheduled "
               f"{jobs.get('meetingPollTick', {}).get('scheduled_time')}, captured at {cap.get('captured_at')} by the registered background "
               f"capture. Adds the results to the rollout note and the capture's evidence files.\n\n"
               f"Task: {a.task_id}\nCo-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>\n")
    git(worktree, "commit", "-q", "-m", message)
    sha = git(worktree, "rev-parse", "HEAD").strip()
    print(json.dumps({"commit": sha, "paths": paths}))


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(f"record failed: {type(exc).__name__}: {clean(exc, 800)}")
        sys.exit(1)
