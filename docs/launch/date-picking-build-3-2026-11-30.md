# January voting is open on gayiclub.com

Members can open the January 2027 calendar from the signed-in home page, mark preferred or unavailable days, and save. Voting closes at **12:00 a.m. EST on Monday, December 14**, immediately after Sunday’s meeting day. A temporary member opened the calendar on the production site, saw all 31 days and an enabled **Save my dates** button. The check left zero synthetic ballots. [Signed-in browser observation](evidence/build-3-2026-11-30/production-member-after.json#L27) · [Calendar screenshot](evidence/build-3-2026-11-30/live-member-january-calendar.png)

**Build 2 still serves the website.** January’s vote is already live because the existing member calendar reads the saved deadline. The daily weekend scheduler is paused in production. Removing the live ranked pages, rolling out the recurring rule and delivering member mail with the new sender still require the Build 3 release. [Serving build](evidence/build-3-2026-11-30/production-member-after.json#L162) · [Scheduler readback](evidence/build-3-2026-11-30/weekend-scheduler.txt#L3)

## January and email

The December meeting is event `h54OozqepceXLj5V3wju`. The opening transaction created `date-picking-2027-01` with a Firestore cutoff of `2026-12-14T05:00:00.000Z`. The live dashboard and old Date votes menu both led the signed-in test member to the same calendar. Cleanup restored the account and profile counts. [Opening transaction](evidence/build-3-2026-11-30/open-january.jsonl#L2) · [Second navigation path](evidence/build-3-2026-11-30/production-member-after.json#L53) · [Account cleanup](evidence/build-3-2026-11-30/production-member-after.json#L83)

The opening transaction staged **11 invitations and 11 reminders**. The Build 2 worker reads pending mail only. All 22 rows are waiting for the club-branded sender, and zero were sent at the production check. Build 3 releases those same queue entries once. Reminders are scheduled for **December 3 at 10 a.m. EST**. Before delivery, the worker rechecks the cutoff and opt-out, and it cancels a reminder if the member has saved. A late rollout can delay mail. The cutoff still applies. [Live queue](evidence/build-3-2026-11-30/production-member-after.json#L143) · [Release and retry test](../../tests/date-picking-monthly.test.ts#L62)

The candidate sent one message through the club’s Resend account to its designated test inbox. The received From header showed **Gay I Club** at 13:45:03 UTC. The unsubscribe link extracted from a November 27 invitation returned HTTP 200 on gayiclub.com and displayed the email field and **Send confirmation link** button. The live check stopped at the form. The alerts route tests also verified confirmation and opt-out. [Received header](evidence/build-3-2026-11-30/sender-and-unsubscribe.json#L18) · [Existing email link](evidence/build-3-2026-11-30/sender-and-unsubscribe.json#L32) · [Confirmation tests](../../tests/alerts.routes.test.ts#L168)

## What the reviewed build will change

- Saving a meeting date makes the following month eligible on the five-minute check. An automatic booking also starts the next eligible vote in that same run. If there are several meetings in a month, its last scheduled meeting sets the deadline. The organizer keeps **Hold this month** and **Send it now**. [Start after booking](../../lib/date-picking-organizer.ts#L575) · [Hold during a concurrent start](../../tests/date-picking-organizer.test.ts#L291)
- An open cycle follows a rescheduled meeting while preserving existing ballots, invitation identities and the seven-day room notice. A cycle whose cutoff has already passed keeps its deadline. A completed cycle stays closed. The rank and booking rules remain fewest unavailable, then most preferred, with the organizer’s unavailable days excluded. [Rescheduling a voted ballot](../../tests/date-picking-monthly.test.ts#L89) · [Expired and terminal cycles](../../tests/date-picking-organizer.test.ts#L228)
- Winter, spring-forward and fall-back fixtures accepted a save one millisecond before the deadline, then refused it at and after the deadline. March 14, 2027 closes at March 15 04:00 UTC. November 7 closes at November 8 05:00 UTC. The invitations, reminders, member and organizer views, results and booking use the stored instant. [Boundary tests](../../tests/date-picking-monthly.test.ts#L17)
- The candidate returns 404 for the ranked list, creation page and historic ranked URLs. Its retired booking, notification and weekend questionnaire endpoints return 410 and perform no work. Old date-picker links still redirect to their month. The current ballot endpoint accepts calendar ballots. [HTTP probes against the production build](evidence/build-3-2026-11-30/candidate-http.txt#L1)
- Historic records remain readable using `scripts/read-poll-history.ts POLL_ID [json|html|text]` through the repository’s Vite Node configuration. It rendered all three live polls in all three formats. The 17 options and ten ballots match the prior read, and all three historical fingerprints remained identical after opening January. [Production archive reads](evidence/build-3-2026-11-30/archive-reads.json#L4) · [Fingerprint comparison](evidence/build-3-2026-11-30/production-member-after.json#L160)

## Verification and rollout

The dispatch checkout started clean at `49fed9adf892`. Nexus dependency `de7577c5-33b0-4fab-8b3c-20aecc395a2c` reported completed. The November 27 release record and this run’s traffic read both identified the released member and organizer builds. The weekend switch is the `enabled` field of Firestore document `meeting_automation_config/default`. The live read returned false. [Build 2 rollout](date-picking-organizer-rollout-2026-11-27.md#L15) · [Live switch](evidence/build-3-2026-11-30/production-member-after.json#L152)

The club checkout passed `npm run lint`, `npm test` and the full suite with Firestore and Auth emulators enabled. The additional `/Volumes/Projects/Praxis` checkout removes the club from the relay’s implicit project list. Its focused tests verified zero questionnaire requests with only the former club secret present and one request for an explicitly configured project. The running Praxis service has its existing code until deployment. [Command results](evidence/build-3-2026-11-30/verification.txt#L1)

The release sequence follows the earlier club rollouts. Official Gemini review and integration belong to Praxis. Publish the reviewed App Hosting source and Firestore rules, retire the old Firebase `meetingPollTick` function and apply the reviewed Praxis relay change. Keep `pollResultsTick`, `remindersTick` and `newsTick` enabled. Authentication, historical records, January ballots and queue markers should survive the release or a site rollback.

On the released revision, verify the saved January deadline through a signed-in member’s home card, the retired URLs on gayiclub.com, the three active jobs and delivery against the existing queue IDs. The previous serving build is `build-2026-11-27-003`. A site rollback to it restores the old UI and scheduler logic. It does not undo a recorded ballot, an email delivery or a booking. Use the current queue and vote records when reconciling any interrupted release.

### Files touched

- `app/vote/`, `app/api/automation/owner-questions/`, `app/api/cron/`, `app/api/polls/`
- `app/dates/`, `components/DashboardView.tsx`, `components/AppLayout.tsx`, `components/AvatarMenu.tsx`
- `lib/date-picking*.ts`, `lib/poll*.ts`, `lib/meeting-workflow-dates.ts`, `lib/meeting-automation.ts`
- `apphosting.yaml`, `lib/email.ts`, `lib/emailTemplates.ts`, `lib/reminders.ts`, `firestore.rules`, `functions/src/index.ts`
- `scripts/open-dates-before-rollout.ts`, `scripts/read-poll-history.ts`, `tests/`, `docs/launch/evidence/build-3-2026-11-30/`
- `/Volumes/Projects/Praxis/src/feedback/automation-questions.ts`, `/Volumes/Projects/Praxis/tests/automation_questions.test.ts`, `/Volumes/Projects/Praxis/docs/automation-owner-questions.md`

### What the reviewer should know

The old timing and ranked-write tests explicitly required behavior Robert retired. Their corresponding cases now exercise early opening, exact cutoffs, refusal of retired writes and preservation of historical data. The complete emulator run enabled the existing conditional suites. Production verification used one email-less member and a separate owned test inbox. The accepted and rejected boundary ballots, the DST transitions and automatic future bookings were exercised with test data. The test member left the live vote untouched.

Local club implementation commits are `f2b4e10`, `a93142b`, `d21f65f`, `972c971` and `237409d`. The declared Praxis change is `efe328b77`. The release and official QA remain outstanding.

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

#### BC-WORKSPACE-BINDING — Your home workspace is `/Volumes/Projects/.praxis-worktrees/c56e589c-2466-444a-87b6-2f6843ef1924/gay-i-concierge`. You MAY work in additional repos under /Volumes/Projects when the task genuinely needs it, and you MUST name every extra repo you touched — absolute path — and why, in your completion report.
- **Prerequisite (resolve first):** Before writing outside the home workspace, know that the task genuinely needs that repo. Praxis records every write outside the home root, so the record and your report have to agree.
- **Authority (who may waive it):** You, by declaring it in the completion report — that is the sanctioned way to widen the task's footprint. If the WHOLE task belongs in a different repo, re-point it through the workspace endpoint instead so QA's primary diff moves with you.
- **Fallback (do this instead):** If you touched a repo you did not need, say so in the report anyway (an honest extra repo is not a defect); if you cannot tell which repos you touched, list every one you might have.
- **Consequence (if you proceed anyway):** QA collects the diff from every repo you touched and judges it on merit — it never fails you merely for editing another repo. An UNDECLARED extra repo (recorded by Praxis, never named in your report) is the one cross-repo defect QA may raise.

</details>
