# Gay I Club Build 3 production rollout

**Build 3 is live on gayiclub.com. January voting is open, and its December 14 midnight deadline is still pending in production.** At 10:20 a.m. EST on November 30, all 11 invitations and 11 reminders were staged. The queue recorded zero attempts, zero sends and zero failures. The deadline correction passed the isolated browser and voting checks and awaits independent Praxis QA. [Production readback](evidence/build-3-production-rollout-2026-11-30.json#L69) · [Candidate verification](evidence/build-3-production-rollout-2026-11-30.json#L256)

## What is serving

| Component | Production observation |
| --- | --- |
| Firebase App Hosting | Build `build-2026-11-30-001` was READY, rollout SUCCEEDED, with 100% of traffic. All 255 uploaded files matched reviewed commit `3fd6dfe056c2` byte for byte, including all 222 site files. [Hosting readback](evidence/build-3-production-rollout-2026-11-30.json#L15) |
| January ballot | A signed-in test member loaded all 31 days with Save my dates enabled. The member ballot, organizer overview and organizer results all displayed “Deadline pending until the next meeting is scheduled.” The temporary account, role and profile were removed. [Browser observations](evidence/build-3-production-rollout-2026-11-30.json#L138) |
| Retired routes | The old poll list, creation page and September ballot returned 404. The January legacy link returned 308 to the January calendar. The questionnaire and old notify and book endpoints returned 410. [Live requests](evidence/build-3-production-rollout-2026-11-30.json#L164) |
| Unsubscribe | The existing mail link opened the email form with HTTP 200. A synthetic confirmation changed an opted-in test subscriber to opted out, and a second use of the token returned 400. Both temporary records were removed. [Confirmation and cleanup](evidence/build-3-production-rollout-2026-11-30.json#L177) |
| Firestore | Ruleset `ece02a77-4531-4daf-bbc6-13feba962c86` matched the reviewed rules byte for byte. The deployed indexes matched the repository. [Rules release](evidence/build-3-production-rollout-2026-11-30.json#L181) |
| Functions and Cloud Scheduler | `newsTick`, `pollResultsTick` and `remindersTick` were ACTIVE with ENABLED schedules. The old paused `meetingPollTick` job and its function were retired. [Functions and schedules](evidence/build-3-production-rollout-2026-11-30.json#L189) |
| Companion relay | The reviewed relay change landed in Praxis at `15bb2d79cad9`. Its live freshness endpoint reported one unloaded file, `src/feedback/automation-questions.ts`. Automatic activation is pending while this executor and other work are active. [Runtime readback](evidence/build-3-production-rollout-2026-11-30.json#L232) |
| January mail | The serving revision’s From display name is **Gay I Club**. All 22 existing notices still carry pending wording in HTML and plain text. Only the January launch marker `mail_awaiting_sender` was disarmed to keep those rows staged. The organizer’s monthly hold is false. [Staged wording](evidence/build-3-production-rollout-2026-11-30.json#L86) · [Sender and delivery counts](evidence/build-3-production-rollout-2026-11-30.json#L244) |

## December meeting and January deadline

Firestore returned one meeting on Sunday, December 13, at 6:30 p.m. EST, event `h54OozqepceXLj5V3wju`. That ID is still January’s opening meeting. The reviewed Build 3 selects a distinct subsequent meeting to supply the deadline. The scheduled poll-results requests at 15:13 and 15:18 UTC returned 200. At 15:20 UTC the open January cycle still had empty `deadline_event_id` and `closes_at` fields. The before-and-after comparisons matched for the event records, RSVPs, ballots, option IDs and queue identities, including recipients and send times. No January result or booking was created. [Calendar and cycle](evidence/build-3-production-rollout-2026-11-30.json#L69) · [Preservation and scheduler](evidence/build-3-production-rollout-2026-11-30.json#L113)

The source task was complete. Its official reviewer returned `PRAXIS_QA_VERDICT: pass` on seven criteria. That verdict covered the distinct-meeting behavior. The optional adversarial critic returned no result. The new correction lets a cycle explicitly use its own opening meeting for the deadline. It preserves the original monthly rule for cycles without that setting. The closing transaction records the actual replacement meeting if cancellation occurs during finalization. [Source verdict](evidence/build-3-production-rollout-2026-11-30.json#L2) · [Deadline selection](../../lib/date-picking-days.ts#L122) · [Final transaction](../../lib/date-picking-organizer.ts#L545)

**Correction commits on the dispatch branch:** `eb6d68c` and `8822c38`. In the isolated January calendar, the member and organizer screens showed December 14 at 12:00 a.m. EST. Moving the same fixture meeting to December 15 moved all three screens and both notice bodies to midnight December 16. Cancellation returned them to pending. The saved ballot and both queue identities survived. Separate boundary tests accepted the final millisecond before closing and rejected the exact cutoff and the next millisecond. Only fixture meetings were moved or cancelled. [Browser and notices](evidence/build-3-production-rollout-2026-11-30.json#L260) · [Boundary and cancellation tests](../../tests/date-picking-monthly.test.ts#L276)

## Release and verification commands

- From a clean archive of `3fd6dfe056c2`, `tsc --noEmit` and `next build --webpack` both exited 0 on the App Hosting upload file set. `firebase deploy --only apphosting --project gayiclub --non-interactive --force` completed using application-default credentials. The initial service-account attempt returned IAM 403 before upload. `verify-serving.py 3fd6dfe after` compared the live archive to Git. [Serving build and hash](evidence/build-3-production-rollout-2026-11-30.json#L17)
- `firebase deploy --only firestore:rules --project gayiclub --non-interactive` compiled and released the rules. The targeted Firebase function-delete command failed and a fresh read showed the obsolete schedule still PAUSED and its function ACTIVE. The stored source ZIP passed `unzip -tq`. Targeted `gcloud scheduler jobs delete` and `gcloud functions delete --gen2` then succeeded. `compare-backend.py 3fd6dfe after` read back the three remaining functions and jobs, rules and indexes. [Backend evidence](evidence/build-3-production-rollout-2026-11-30.json#L181)
- `gcloud run revisions describe gayiclub-web-build-2026-11-30-001 --region us-east4 --project gayiclub` supplied the sender display name. Cloud Logging identified the revision that handled the normal poll-results checks. The queue read used `email_reminders.where('poll_id', '==', 'date-picking-2027-01')`. No member send or booking job was manually invoked. [Scheduler requests](evidence/build-3-production-rollout-2026-11-30.json#L120) · [Mail](evidence/build-3-production-rollout-2026-11-30.json#L244)
- On `8822c38`, `npm test` exited 0 with 36 lint warnings and zero errors. `firebase emulators:exec --project demo-gayiclub --only firestore,auth 'RUN_FIREBASE_RULES_TESTS=1 npm run test:unit -- --maxWorkers=1'` passed 521 of 521 tests across 71 files. Chrome exercised the built correction against demo Auth and Firestore. The supplementary reviewer reproduced a same-day cancellation race. Its regression failed on `eb6d68c` and passed on `8822c38`. [Test outcomes](evidence/build-3-production-rollout-2026-11-30.json#L289) · [Race regression](../../tests/date-picking-monthly.test.ts#L323)

## Resuming the rollout

Praxis’s independent QA and release process owns the verdict on the range `3fd6dfe056c2..8822c38`. The executor bridge exposes task reads and cannot dispatch that pre-release review. The original release and its rollback point are both READY. [Source and rollback point](evidence/build-3-production-rollout-2026-11-30.json#L15)

After the correction passes and its reviewed source is available for release, deploy that source with January mail still staged. Verify the serving archive. In a transaction, recheck that January is open, the opening ID matches the scheduled December meeting, the derived cutoff is in the future and the mail is still staged. Set `deadline_from_opening_meeting: true` on that January cycle. Let the five-minute scheduler reconcile it, then read back both event IDs and `2026-12-14T05:00:00.000Z`. Confirm the member and organizer screens and both bodies on every staged row agree. Re-arm `mail_awaiting_sender` on that cycle only after checking the live sender, wording and queue identities. Observe the normal workers and record their actual counts. Read the Praxis freshness endpoint again after its guarded activation window.

The return point for this rollout is `build-2026-11-27-003`. The App Hosting rollback operation in the previous launch record accepts that build ID. The preceding Firestore ruleset is `9efd060c-7509-4cdc-9f87-ae5a38c1802e`. Restore compatible rules separately if returning to the previous UI. Code rollback does not restore ballots, send mail, recreate events or require re-enabling the weekend job. [Previous rollout procedure](date-picking-organizer-rollout-2026-11-27.md#L253) · [Recorded rulesets](evidence/build-3-production-rollout-2026-11-30.json#L181)

### Files touched

- lib/date-picking-client.ts
- lib/date-picking-days.ts
- lib/date-picking-deadline.ts
- lib/date-picking-organizer.ts
- lib/date-picking.ts
- lib/poll-ballots.ts
- lib/reminders.ts
- scripts/date-picking-test-invite.ts
- scripts/date-picking-test-mail.ts
- scripts/open-dates-before-rollout.ts
- tests/date-picking-monthly.test.ts
- tests/date-picking-schedule-client.test.ts
- types/supabase.ts
- docs/launch/evidence/build-3-production-rollout-2026-11-30.json
- docs/launch/build-3-production-rollout-2026-11-30.md

No additional repository received source edits in this task. The companion source and its QA receipt were read from `/Volumes/Projects/Praxis`.

### What the reviewer should know

The live observations and the candidate observations use different builds. The live deadline remains pending and eligible January mail has not resumed. The official source verdict covers the deployed build. The local code review and emulator run cover the correction. No existing checks were relaxed or removed.

<details>
<summary>Binding dispatch constraints</summary>

#### BC-WORKSPACE — Do the work inside /Volumes/Projects/.praxis-worktrees/d53b697d-ac71-42a6-9c33-30b898aff6d7/gay-i-concierge — QA's primary diff comes from there; any additional repo you touch must be named in your completion report.
- **Prerequisite (resolve first):** The assigned workspace must be the repo that holds the main body of the code this task changes. Check that before your first edit, not after.
- **Authority (who may waive it):** Praxis, via the task re-point endpoint — POST /api/tasks/d53b697d-ac71-42a6-9c33-30b898aff6d7/workspace with the new path and a reason. Robert, if the re-point is refused.
- **Fallback (do this instead):** If the WHOLE task belongs elsewhere, re-point the task first and then do ALL the work in the new directory; if you only realise at the end, still call the endpoint with "baseline":"head". If the task merely also needs another repo, work there and declare it in your report. If neither is possible, report needs_input.
- **Consequence (if you proceed anyway):** QA builds the authoritative diff from this workspace and the dispatch-time snapshot, plus the diff of every additional repo the run touched and declared. Work done in an undeclared repo that Praxis could not record is invisible to review, and a round with no work in any visible repo fails as an empty diff no matter how correct the change is.

#### BC-DEPENDENCIES — Do not treat this task as unblocked until its declared dependencies are resolved: c56e589c-2466-444a-87b6-2f6843ef1924.
- **Prerequisite (resolve first):** Each of c56e589c-2466-444a-87b6-2f6843ef1924 must be complete (or explicitly waived) before the work this task depends on them for is valid.
- **Authority (who may waive it):** Robert. Praxis's scheduler files dependencies; it does not drop them, and neither does an executor.
- **Fallback (do this instead):** Deliver only the parts that genuinely do not depend on the unresolved item, say in the walkthrough exactly what you left out and why, and report needs_input if nothing is deliverable.
- **Consequence (if you proceed anyway):** Work built on an unmet dependency is rejected at review and re-filed, spending a correction attempt on a rebuild rather than a fix.

#### BC-CRITERIA — Satisfy every acceptance criterion above and cite the command or observation that proves each one.
- **Prerequisite (resolve first):** Each criterion has to be verified against real behavior before you report complete — a criterion you did not run is a criterion you did not meet.
- **Authority (who may waive it):** The QA reviewer rules on a criterion you can show is defective — contest it with "PRAXIS_CRITERION_DISPUTE: <number> — <why, with evidence>", and twice contested without resolution goes to Robert. Robert's operator rulings override both. Neither happens silently — you have to raise it.
- **Fallback (do this instead):** If a criterion cannot be met as written, say so explicitly with evidence and deliver everything else in full. Narrowing the scope quietly is not the fallback.
- **Consequence (if you proceed anyway):** QA scores each criterion mechanically against your diff. An unproven criterion is a fail verdict and a correction round, not a note.

#### BC-FOREIGN-WORK — The workspace is SHARED and may hold unrelated uncommitted work from other agents or Robert's own sessions. Never revert, stash, `git checkout`/`git restore`, or delete anything you did not change in this run.
- **Prerequisite (resolve first):** Know what was already dirty before you touch the tree: the brief's workspace pre-flight lists it, and `git status` shows the rest. Anything on that list is somebody else's in-flight work.
- **Authority (who may waive it):** Robert alone. No task brief, no reviewer finding, and no cleanup instinct authorizes discarding another session's changes.
- **Fallback (do this instead):** Work additively. Re-read a contended file immediately before each edit, keep your change narrow, and say in your walkthrough that the file was already dirty. Never `git add -A` or `git commit -a`.
- **Consequence (if you proceed anyway):** Git keeps no reflog for working-tree reverts, so the other session's work is gone unrecoverably — that happened on 2026-07-09 and cost a verified-but-uncommitted change.

#### BC-TASK-COMMITS — Commit your OWN verified work as you go, in small, task-scoped, LOCAL commits on the dispatch branch, each ending with the trailer `Task: d53b697d-ac71-42a6-9c33-30b898aff6d7`. Never `git push`, and never stage or commit anything you did not change in this run.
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

#### BC-WORKSPACE-BINDING — Your home workspace is `/Volumes/Projects/.praxis-worktrees/d53b697d-ac71-42a6-9c33-30b898aff6d7/gay-i-concierge`. You MAY work in additional repos under /Volumes/Projects when the task genuinely needs it, and you MUST name every extra repo you touched — absolute path — and why, in your completion report.
- **Prerequisite (resolve first):** Before writing outside the home workspace, know that the task genuinely needs that repo. Praxis records every write outside the home root, so the record and your report have to agree.
- **Authority (who may waive it):** You, by declaring it in the completion report — that is the sanctioned way to widen the task's footprint. If the WHOLE task belongs in a different repo, re-point it through the workspace endpoint instead so QA's primary diff moves with you.
- **Fallback (do this instead):** If you touched a repo you did not need, say so in the report anyway (an honest extra repo is not a defect); if you cannot tell which repos you touched, list every one you might have.
- **Consequence (if you proceed anyway):** QA collects the diff from every repo you touched and judges it on merit — it never fails you merely for editing another repo. An UNDECLARED extra repo (recorded by Praxis, never named in your report) is the one cross-repo defect QA may raise.

</details>
