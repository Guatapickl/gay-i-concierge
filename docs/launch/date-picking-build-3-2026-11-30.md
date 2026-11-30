# January voting is open. Its closing date is pending.

Members can pick January dates on gayiclub.com now. A signed-in test member selected January 20, saved, reloaded the calendar and saw the saved preference. The live site returned HTTP 200 for the ballot. The December 13 meeting opened January voting. There is no subsequent meeting on the schedule yet, so January has no closing date. [Production save](evidence/build-3-2026-11-30/production-january-pending-ballot-save.json#L28) · [Meeting records and saved deadline](evidence/build-3-2026-11-30/production-january-deadline-correction.json#L200)

**What members see today.** The live Build 2 calendar shows all 31 January days and leaves the deadline line blank. Build 3 displays “Deadline pending until the next meeting is scheduled.” In a browser check against the candidate, that wording appeared on the ballot, dashboard, organizer overview and results. All four views updated while the pages stayed open. [Production browser](evidence/build-3-2026-11-30/production-january-deadline-correction.json#L135) · [Candidate browser](evidence/build-3-2026-11-30/candidate-deadline-screens.json#L5)

## What changed on the live vote

- The January cycle already existed when Robert corrected the rule. The correction kept its opening meeting and original opening time, cleared the December 14 deadline and set the deadline meeting to pending. The existing poll-results scheduler ran afterward. January stayed open. [Production fields](evidence/build-3-2026-11-30/production-january-deadline-correction.json#L207) · [Scheduler observation](evidence/build-3-2026-11-30/production-january-deadline-correction.json#L291)
- All 11 staged invitations and 11 staged reminders now explain the pending deadline in both HTML and plain text. The original queue identities, recipients and delivery schedules were preserved. Zero January messages were sent. The new sender releases the staged mail after rollout. A reminder is eligible only for a member who has yet to save while voting is open. [Mail readback](evidence/build-3-2026-11-30/production-january-deadline-correction.json#L227) · [Identity check](evidence/build-3-2026-11-30/production-january-deadline-correction.json#L255)
- The production check removed its own temporary ballot, account and profile. The revision advanced on save and removal. The final read showed zero remaining ballots, 31 options intact, zero member mail sent and 22 staged messages. [Live cleanup and final audit](evidence/build-3-2026-11-30/production-january-pending-ballot-save.json#L96)

## What the candidate does each month

Scheduling the opening meeting makes the following month’s vote available. A **distinct next scheduled club meeting** supplies the closing date. When the organizer starts a vote before there are meetings, the first actual meeting after opening supplies that date. Midnight means the start of the local day after the meeting in America/New_York. Removing or unscheduling the deadline meeting selects the next eligible meeting or returns the vote to pending. Older, already-open cycles are reconciled. Finalized cycles keep their outcome. [Shared deadline calculation](../../lib/date-picking-days.ts#L109) · [Manual start and migration cases](../../tests/date-picking-monthly.test.ts#L159)

Ballot saves, outgoing voting notices and the final booking transaction check the actual meeting records. A scheduler run also updates the saved deadline, eligible days and unsent notices. Existing ballots retain their identities when a date moves. The seven-day room notice, turnout-first ranking, automatic booking, Hold and Send now remain in effect. The original opening meeting cannot retrigger a finalized vote. [Room notice and rescheduling](../../tests/date-picking-monthly.test.ts#L90) · [Closed cycle and organizer controls](../../tests/date-picking-organizer.test.ts#L231)

In the spring-forward test, moving the next meeting from March 13 to March 14 moved the deadline from March 14 at 05:00 UTC to March 15 at 04:00 UTC. A member could save at the former deadline and one millisecond before the new deadline. The server refused saves at and after the new deadline. Concurrent workers booked once. Removing the meeting between ranking and finalization prevented booking. The fall-back case closed at November 8 at 05:00 UTC. [DST and booking](../../tests/date-picking-monthly.test.ts#L175) · [Removal during closing](../../tests/date-picking-monthly.test.ts#L214) · [Winter and fall cases](../../tests/date-picking-monthly.test.ts#L17)

## Ranked polls, questionnaire and email

The candidate returns 404 for the old ranked pages and 410 for their writing endpoints and the weekend questionnaire. An existing date-picker link redirects to the member’s calendar. The production weekend scheduler is paused. The new Functions build exports the three remaining jobs. The companion change in `/Volumes/Projects/Praxis` removes the club from implicit owner-question polling. [Candidate HTTP checks](evidence/build-3-2026-11-30/candidate-http.txt#L1) · [Live scheduler](evidence/build-3-2026-11-30/production-january-deadline-correction.json#L286) · [Relay and Functions verification](evidence/build-3-2026-11-30/verification-corrected.txt)

The archive reader rendered all three historic polls as JSON, HTML and text. It read 17 options and ten ballots. Their production fingerprints matched before and after the correction. A designated test inbox received one email from **Gay I Club**. This round reread the received header and followed the link from the November 27 invitation to the live unsubscribe form. The request returned HTTP 200. Confirmation and opt-out were exercised in route tests. [Historic data](evidence/build-3-2026-11-30/production-january-deadline-correction.json#L296) · [Received From](evidence/build-3-2026-11-30/sender-and-unsubscribe.json#L21) · [Existing unsubscribe link](evidence/build-3-2026-11-30/sender-and-unsubscribe.json#L39)

## Official QA and rollout

Robert approved routing the corrected candidate to official Gemini QA and checking the live retirement URLs during the reviewed rollout. His inbox ruling was recorded at 14:17:36 UTC on November 30. Build 2 remains at 100% of production traffic. Praxis owns official QA and integration. The reviewed release includes App Hosting, Firestore rules, retirement of the old function, and the companion relay change. After deployment, check the pending label and retired URLs on gayiclub.com, the active jobs, and delivery against the existing queue identities. The previous hosting build is `build-2026-11-27-003`. A hosting rollback does not roll back Firestore, member votes or mail already sent. [Serving revision](evidence/build-3-2026-11-30/production-january-deadline-correction.json#L263) · [Local build and test results](evidence/build-3-2026-11-30/verification-corrected.txt)

The earlier opening transcript, screenshot and first verification log record the superseded December deadline. The correction and ballot-save receipts above are the current production observations. The setting `meeting_automation_config/default.enabled` is a Firestore field. The earlier live read returned false. The URL `/vote` is an HTTP route. [Weekend setting](evidence/build-3-2026-11-30/production-member-after.json#L152) · [Candidate HTTP result](evidence/build-3-2026-11-30/candidate-http.txt#L1)

### Files touched

- `app/dates/`, `app/vote/`, `app/api/automation/owner-questions/`, `app/api/cron/`, `app/api/polls/`
- `components/DashboardView.tsx`, `components/AppLayout.tsx`, `components/AvatarMenu.tsx`, `hooks/useDatePickingSchedule.ts`, `hooks/useDatePickingOrganizerData.ts`
- `lib/date-picking*.ts`, `lib/poll*.ts`, `lib/meeting-workflow-dates.ts`, `lib/meeting-automation.ts`, `types/supabase.ts`
- `apphosting.yaml`, `lib/email.ts`, `lib/emailTemplates.ts`, `lib/reminders.ts`, `firestore.rules`, `functions/src/index.ts`
- `scripts/open-dates-before-rollout.ts`, `scripts/read-poll-history.ts`, `scripts/date-picking-test-*.ts`, `tests/`, `docs/launch/evidence/build-3-2026-11-30/`
- `/Volumes/Projects/Praxis/src/feedback/automation-questions.ts`, `/Volumes/Projects/Praxis/tests/automation_questions.test.ts`, `/Volumes/Projects/Praxis/docs/automation-owner-questions.md`

### What the reviewer should know

The full correction run passed lint with 36 warnings and zero errors. The typecheck, smoke tests and Next build passed. The Firebase emulator ran 518 tests across 71 files with zero skips. The Praxis relay ran 61 tests with zero failures. The first clean candidate build encountered an error in Next’s parser for a Google Fonts URL. Fresh source archives at the dispatch baseline and the candidate both built successfully afterward, without changing dependencies or fonts. [Commands and outcomes](evidence/build-3-2026-11-30/verification-corrected.txt#L1)

Tests whose fixtures used a single meeting for both opening and closing now exercise two distinct records. New tests failed with the former rule and passed after implementation. The tests cover pending dates, late schedule edits, both sides of midnight, cancelled and deleted meetings, deliveries, and a booking race. The browser observed schedule changes in an isolated build. Production proof covered the pending vote, its saved ballot, historical reads, and staged mail. Official Gemini QA and the reviewed release follow this build handoff.

The club’s first-round commits were `f2b4e10`, `a93142b`, `d21f65f`, `972c971`, `237409d`, `f66e256` and `5f0aff3`. The corrected implementation and production evidence are `7044c37`, `51a7a71`, `aac6a18` and `978f84a`. The bound Praxis checkout contains `efe328b77` for the questionnaire relay.

<details>
<summary>Binding dispatch constraints</summary>

### Binding constraints — prerequisite · authority · fallback · consequence

Each rule below is BINDING, not advisory, and carries all four fields it needs to stay binding: what must be resolved first, who can waive it, what to do instead, and what happens if you proceed anyway. Read them off this artifact — you are not expected to reconstruct any of it from elsewhere.

Carry them VERBATIM into anything you hand on (walkthrough, follow-up, summary). A constraint decays into a suggestion through five moves, all of which look like good writing: compressing it, absorbing it into a plan step, converging on it as an agreed detail, deferring its ownership to whoever comes next, or citing a past exception as precedent. If you must restate one, restate all four of its fields; if you cannot, quote the block instead of summarizing it.

#### BC-WORKSPACE — Do the work inside /Volumes/Projects/.praxis-worktrees/c56e589c-2466-444a-87b6-2f6843ef1924/gay-i-concierge — QA's primary diff comes from there; any additional repo you touch must be named in your completion report.
- **Prerequisite (resolve first):** The assigned workspace must be the repo that holds the main body of the code this task changes. Check that before your first edit, not after.
- **Authority (who may waive it):** Praxis, via the task re-point endpoint — POST /api/tasks/c56e589c-2466-444a-87b6-2f6843ef1924/workspace with the new path and a reason. Robert, if the re-point is refused.
- **Fallback (do this instead):** If the WHOLE task belongs elsewhere, re-point the task first and then do ALL the work in the new directory; if you only realise at the end, still call the endpoint with "baseline":"head". If the task merely also needs another repo, work there and declare it in your report. If neither is possible, report needs_input.
- **Consequence (if you proceed anyway):** QA builds the authoritative diff from this workspace and the dispatch-time snapshot, plus the diff of every additional repo the run touched and declared. Work done in an undeclared repo that Praxis could not record is invisible to review, and a round with no work in any visible repo fails as an empty diff no matter how correct the change is.

#### BC-DEPENDENCIES — Do not treat this task as unblocked until its declared dependencies are resolved: de7577c5-33b0-4fab-8b3c-20aecc395a2c.
- **Prerequisite (resolve first):** Each of de7577c5-33b0-4fab-8b3c-20aecc395a2c must be complete (or explicitly waived) before the work this task depends on them for is valid.
- **Authority (who may waive it):** Robert. Praxis's scheduler files dependencies; it does not drop them, and neither does an executor.
- **Fallback (do this instead):** Deliver only the parts that genuinely do not depend on the unresolved item, say in the walkthrough exactly what you left out and why, and report needs_input if nothing is deliverable.
- **Consequence (if you proceed anyway):** Work built on an unmet dependency is rejected at review and re-filed, spending a correction attempt on a rebuild rather than a fix.

#### BC-CRITERIA — Satisfy every acceptance criterion above and cite the command or observation that proves each one.
- **Prerequisite (resolve first):** Each criterion has to be verified against real behavior before you report complete — a criterion you did not run is a criterion you did not meet.
- **Authority (who may waive it):** The QA reviewer rules on a criterion you can show is defective — contest it with "PRAXIS_CRITERION_DISPUTE: <number> — <why, with evidence>", and twice contested without resolution goes to Robert. Robert's operator rulings override both. Neither happens silently — you have to raise it.
- **Fallback (do this instead):** If a criterion cannot be met as written, say so explicitly with evidence and deliver everything else in full. Narrowing the scope quietly is not the fallback.
- **Consequence (if you proceed anyway):** QA scores each criterion mechanically against your diff. An unproven criterion is a fail verdict and a correction round, not a note.

### Binding constraints — prerequisite · authority · fallback · consequence

Each rule below is BINDING, not advisory, and carries all four fields it needs to stay binding: what must be resolved first, who can waive it, what to do instead, and what happens if you proceed anyway. Read them off this artifact — you are not expected to reconstruct any of it from elsewhere.

Carry them VERBATIM into anything you hand on (walkthrough, follow-up, summary). A constraint decays into a suggestion through five moves, all of which look like good writing: compressing it, absorbing it into a plan step, converging on it as an agreed detail, deferring its ownership to whoever comes next, or citing a past exception as precedent. If you must restate one, restate all four of its fields; if you cannot, quote the block instead of summarizing it.

#### BC-FOREIGN-WORK — The workspace is SHARED and may hold unrelated uncommitted work from other agents or Robert's own sessions. Never revert, stash, `git checkout`/`git restore`, or delete anything you did not change in this run.
- **Prerequisite (resolve first):** Know what was already dirty before you touch the tree: the brief's workspace pre-flight lists it, and `git status` shows the rest. Anything on that list is somebody else's in-flight work.
- **Authority (who may waive it):** Robert alone. No task brief, no reviewer finding, and no cleanup instinct authorizes discarding another session's changes.
- **Fallback (do this instead):** Work additively. Re-read a contended file immediately before each edit, keep your change narrow, and say in your walkthrough that the file was already dirty. Never `git add -A` or `git commit -a`.
- **Consequence (if you proceed anyway):** Git keeps no reflog for working-tree reverts, so the other session's work is gone unrecoverably — that happened on 2026-07-09 and cost a verified-but-uncommitted change.

#### BC-TASK-COMMITS — Commit your OWN verified work as you go, in small, task-scoped, LOCAL commits on the dispatch branch, each ending with the trailer `Task: c56e589c-2466-444a-87b6-2f6843ef1924`. Never `git push`, and never stage or commit anything you did not change in this run.
- **Prerequisite (resolve first):** Before each commit: the change is verified (its test, typecheck or hand-run passed); `git branch --show-current` is still the dispatch branch and HEAD is not detached; you stage explicit paths only (`git add -- <path>`, never `-A`, `-u` or `commit -a`); and `git diff --cached --stat` lists nothing but files you changed in this run. A file that was already dirty at dispatch, or that a sibling is editing, needs your hunks separated from theirs before it can be in your commit.
- **Authority (who may waive it):** An explicit commit hold (a task brief or operator note that says not to commit, or dispatch metadata `commitPolicy: hold`) prevails over this default, and then the work stays uncommitted. Pushing is Robert's alone: the QA-pass commit and the end-of-day commit-approval workflow are the only publishers, and no sentence in a task brief authorizes `git push`.
- **Fallback (do this instead):** Cannot separate your hunks from foreign ones in a shared dirty file? Leave that file uncommitted, commit the rest, and name it in your walkthrough; QA still reviews it from the working tree. Under a hold, leave everything uncommitted and `git add` only the NEW files you created. Either way, record every commit SHA you made in your walkthrough.
- **Consequence (if you proceed anyway):** QA diffs the dispatch snapshot against the WORKING TREE, so committed and uncommitted work both stay in view. A commit carrying your trailer whose files start from their dispatch-time version is attributed to you; a commit without the trailer, or one whose files first moved under someone else's commit or dirty edit, reaches the reviewer only as an unattributed candidate. A commit that sweeps foreign work misattributes it under your task's name (a defect in its own right), and a push without Robert's approval publishes unreviewed work.

#### BC-LIFECYCLE — Do NOT change this task's status in The Nexus yourself.
- **Prerequisite (resolve first):** The completion protocol markers at the end of this brief are the only status channel available to you; use them instead of the board.
- **Authority (who may waive it):** Praxis's completion handler owns the lifecycle. Robert can override it from the board.
- **Fallback (do this instead):** End with the exact completion / failure / needs-input protocol, and put anything the status cannot express into the walkthrough.
- **Consequence (if you proceed anyway):** A hand-edited status desynchronizes the schedule from the run, and the executor callback that would have carried your result is discarded.

#### BC-QUALITY-GATES — Run BOTH quality gates — verify and code-review — and declare them on the marker line before reporting complete.
- **Prerequisite (resolve first):** The verify pass needs the change actually exercised (run the flow, command, or test — a typecheck is not a verify), and the code-review pass needs your own task diff, every commit you made this run plus the edits still uncommitted, re-read end to end.
- **Authority (who may waive it):** Nobody. Neither an executor nor a reviewer may waive a gate; the only sanctioned exception is a change with no runtime surface, and you must say that explicitly on the marker line.
- **Fallback (do this instead):** If there is genuinely nothing to drive, declare that in place of a command rather than omitting the gate or inventing a command you did not run.
- **Consequence (if you proceed anyway):** A completion reported without the marker line is treated as unverified work and flagged for the human reviewer, whatever the walkthrough claims.

#### BC-WORKSPACE-BINDING — Your home workspace is `/Volumes/Projects/.praxis-worktrees/c56e589c-2466-444a-87b6-2f6843ef1924/gay-i-concierge` and `/Volumes/Projects/.praxis-worktrees/c56e589c-2466-444a-87b6-2f6843ef1924/Praxis`. You MAY work in additional repos under /Volumes/Projects when the task genuinely needs it, and you MUST name every extra repo you touched — absolute path — and why, in your completion report.
- **Prerequisite (resolve first):** Before writing outside the home workspace, know that the task genuinely needs that repo. Praxis records every write outside the home root, so the record and your report have to agree.
- **Authority (who may waive it):** You, by declaring it in the completion report — that is the sanctioned way to widen the task's footprint. If the WHOLE task belongs in a different repo, re-point it through the workspace endpoint instead so QA's primary diff moves with you.
- **Fallback (do this instead):** If you touched a repo you did not need, say so in the report anyway (an honest extra repo is not a defect); if you cannot tell which repos you touched, list every one you might have.
- **Consequence (if you proceed anyway):** QA collects the diff from every repo you touched and judges it on merit — it never fails you merely for editing another repo. An UNDECLARED extra repo (recorded by Praxis, never named in your report) is the one cross-repo defect QA may raise.

</details>
