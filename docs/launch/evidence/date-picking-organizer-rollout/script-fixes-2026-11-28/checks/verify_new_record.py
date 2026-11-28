"""Cases for the corrected record-daily-first-runs.py, each in a new scratch git repository holding a copy of
the rollout note: the note block for a passed capture, committed with exactly the expected paths; a capture
error with long text; another git command's index lock (refused at once, nothing changed); a copy tool that
fails with long output; and git failing (the folder is not a repository).

Every record-step run's complete stdout and stderr are printed between two marker lines, and so is each note
block it writes, so this check's transcript holds them in full. Three diagnostics are also checked against
their sources: the commit result against the scratch repository's own HEAD and the files in that commit, the
lock refusal against the lock file this check made, and git's error against git's own stderr for the same
command. The long test texts are longer than the cuts the version in commit e093a36 made at the same points
(300 characters of a capture error, 600 of the copy tool's output, 800 of the final error line), so a cut shows
as a missing end marker.
Nothing outside <scratch-dir> is written. Addresses are built at run time, so this file holds none.

Usage: python3 -I -B verify_new_record.py <record.py> <copy-evidence.py> <note> <scratch-dir>
         <pass-capture-dir> <pass-work> <error-capture-dir> <error-work>
(<pass-...> is a passed capture with label recheck-revised-scripts, for example the read-only recheck;
<error-...> is a capture that failed with long text, for example verify_new_capture.py's helper-fails case.)
"""
import json, os, re, shutil, subprocess, sys
from pathlib import Path
record, copy_tool, note_src, scratch, pass_cap, pass_work, err_cap, err_work = sys.argv[1:9]
HERE = Path(__file__).resolve().parent
FAILING_COPY = HERE / "stubs" / "failing_copy.py"
NOTE, EVID = "docs/launch/date-picking-organizer-rollout-2026-11-27.md", "docs/launch/evidence/date-picking-organizer-rollout"
AT = chr(64)
ADDRESS = re.compile(r"[A-Za-z0-9._%+-]+" + AT + r"[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
failures = []
def expect(cond, what):
    if not cond:
        failures.append(what)


def words(text):
    """The text with each run of whitespace made one space: the record step writes external text on one line."""
    return " ".join(text.split())


def fresh_repo(name):
    repo = Path(scratch) / name
    shutil.rmtree(repo, ignore_errors=True)
    (repo / EVID).mkdir(parents=True)
    shutil.copy(note_src, repo / NOTE)
    (repo / EVID / ".keep").write_text("")
    g = lambda *a: subprocess.run(["git", "-C", str(repo), *a], check=True, capture_output=True, text=True).stdout
    g("init", "-q"); g("config", "user.name", "scratch test"); g("config", "user.email", "scratch.test" + AT + "example.invalid")
    g("add", "-A"); g("commit", "-q", "-m", "scratch base")
    return repo, g


def rec(case, repo, cap, work, *extra, copy=copy_tool, env=None):
    """Run the record step once and print its exit status and its complete stdout and stderr, each between two
    marker lines."""
    p = subprocess.run([sys.executable, "-I", "-B", record, "--capture-dir", cap, "--work", work, "--worktree", str(repo), "--note", NOTE,
                        "--evidence", EVID, "--copy-tool", copy, "--task-id", "scratch-task", *extra], capture_output=True, text=True, env=env)
    print(f"== {case}: exit {p.returncode}")
    for name, text in (("stdout", p.stdout), ("stderr", p.stderr)):
        added = bool(text) and not text.endswith("\n")
        print(f"   the record step's complete {name} ({len(text)} characters) is between the next two marker lines")
        print(f"----- {case}: {name} begin -----")
        sys.stdout.write(text + ("\n" if added else ""))
        print(f"----- {case}: {name} end -----" + (" (it had no final line break; the one above was added)" if added else ""))
    return p.returncode, p.stdout, p.stderr


def block(repo):
    t = (repo / NOTE).read_text(encoding="utf-8")
    return t.split("<!-- daily-jobs-first-runs:begin -->", 1)[1].split("<!-- daily-jobs-first-runs:end -->", 1)[0].strip()


def show_block(b):
    print(f"   the note block it wrote, complete ({len(b)} characters between the markers, without the line breaks next to them), each line after '   | ':")
    print("\n".join("   | " + line for line in b.split("\n")))


# 1. A passed capture, committed: the block (verdict, where the checks are, the table, no check list) and exactly
#    the expected paths; the commit result is the repository's own HEAD, in full.
repo, g = fresh_repo("pass-commit")
code, out, err = rec("pass-commit", repo, pass_cap, pass_work, "--commit")
b = block(repo)
paths = [NOTE] + [f"{EVID}/{f}" for f in ("daily-jobs-first-runs.json", "job-logs-daily-first-runs.log", "hosting-recheck-revised-scripts.json",
                                         "state-recheck-revised-scripts.json", "queue-since-recheck-revised-scripts.json")]
try:
    result = json.loads(out.splitlines()[-1])
except (ValueError, IndexError):
    result = None
result = result if isinstance(result, dict) else {}
head = g("rev-parse", "HEAD").strip()
files = sorted(g("show", "--name-only", "--format=", "HEAD").split())
complete = result.get("commit") == head and result.get("paths") == paths and files == sorted(paths)
print(f"   the commit result (the last stdout line) is complete: its commit is the scratch repository's HEAD, {head}, "
      f"and its paths are exactly the files in that commit: {complete}")
expect(code == 0 and err == "" and complete, f"pass-commit: commit result {result} against HEAD {head} and the files in it {files}")
expect("All 25 checks passed" in b and "Each check and its result are listed in `daily-jobs-first-runs.json`" in b and "| UTC | Job |" in b, "pass-commit: block content")
expect("Checks:" not in b and "- passed:" not in b, "pass-commit: check list still in the note")
expect("7.102662s" in b and "0.088005s" in b, "pass-commit: latency not as logged")
show_block(b)
# 2. A capture error with long text: the first error in full, announced as the first of N, no address.
repo, g = fresh_repo("capture-error")
code, out, err = rec("capture-error", repo, err_cap, err_work)
b = block(repo)
expect(code == 0 and err == "" and all(m in b for m in ("HOSTING-STDERR-START", "HOSTING-STDERR-END", "HOSTING-STDOUT-START", "HOSTING-STDOUT-END")),
       "capture-error: first error cut")
expect("This is the first of 2 error entries; all of them, with the complete traceback, are under `errors`" in b, "capture-error: not announced")
expect("example.org>" in b and not ADDRESS.search(b), "capture-error: address")
show_block(b)
# 3. Another git command holds the index lock: refused at once with one complete line naming the lock, nothing changed.
repo, g = fresh_repo("index-lock")
lock = repo / ".git" / "index.lock"; lock.write_text("")
before = (repo / NOTE).read_bytes()
code, out, err = rec("index-lock", repo, pass_cap, pass_work, "--commit")
prefix, suffix = "record failed: RuntimeError: another git command holds ", "; nothing was changed\n"
named = out.removeprefix(prefix).removesuffix(suffix) if out.startswith(prefix) and out.endswith(suffix) else ""
complete = bool(named) and "\n" not in named and Path(named).resolve() == lock.resolve()
print(f"   the refusal is complete: one line naming the whole path of the lock file this case made: {complete}")
expect(code == 1 and err == "" and complete, f"index-lock: the refusal is not one complete line naming {lock}")
expect((repo / NOTE).read_bytes() == before and sorted(os.listdir(repo / EVID)) == [".keep"], "index-lock: something was changed")
lock.unlink()
# 4. The copy tool fails with long output: its complete stdout and stderr in the error, the note not written.
repo, g = fresh_repo("copy-fails")
before = (repo / NOTE).read_bytes()
code, out, err = rec("copy-fails", repo, pass_cap, pass_work, "--commit", copy=str(FAILING_COPY))
own = subprocess.run([sys.executable, "-I", "-B", str(FAILING_COPY)], capture_output=True, text=True)  # the stub's own output, to compare with
complete = f"copy-evidence.py exited {own.returncode};" in out and words(own.stdout) in words(out) and words(own.stderr) in words(out)
print(f"   the copy tool's own stdout and stderr (exit {own.returncode}) are in the record step's output word for word: {complete}")
expect(code == 1 and err == "" and complete and all(m in out for m in ("COPY-STDOUT-START", "COPY-STDOUT-END", "COPY-STDERR-START", "COPY-STDERR-END"))
       and (repo / NOTE).read_bytes() == before, "copy-fails: output cut or note written")
# 5. git fails (the folder is not a repository): git's complete stderr in the error. git's search for a repository
#    stops at <scratch-dir> (GIT_CEILING_DIRECTORIES), so a repository that holds <scratch-dir> is never found or changed.
plain = Path(scratch) / "not-a-repo"; shutil.rmtree(plain, ignore_errors=True); (plain / EVID).mkdir(parents=True); shutil.copy(note_src, plain / NOTE)
no_parent = dict(os.environ, GIT_CEILING_DIRECTORIES=str(Path(scratch).resolve()))
code, out, err = rec("git-fails", plain, pass_cap, pass_work, "--commit", env=no_parent)
own = subprocess.run(["git", "-C", str(plain), "rev-parse", "--git-path", "index.lock"], capture_output=True, text=True, env=no_parent)  # git's own answer to the same command
complete = (own.returncode != 0 and out.startswith(f"record failed: RuntimeError: git rev-parse --git-path index.lock exited {own.returncode}; stderr: ")
            and words(own.stderr) in words(out))
print(f"   git's own stderr for the same command (exit {own.returncode}) is in the record step's output word for word: {complete}")
expect(code == 1 and err == "" and complete and "not a git repository" in out, "git-fails: git's complete stderr is not in the error")
print("FAILURES:" if failures else "ALL CASES PASSED", *failures, sep="\n  ")
sys.exit(1 if failures else 0)
