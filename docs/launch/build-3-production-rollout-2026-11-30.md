# Gay I Club Build 3 production rollout

**January voting is open on gayiclub.com and closes Monday, December 14, 2026 at 12:00 a.m. EST (05:00 UTC).** The deadline follows the existing Sunday, December 13 meeting at 6:30 p.m. EST. Resend confirmed delivery of 10 invitations. It rejected one test-domain address, which the normal worker has queued for retry. 11 reminders are queued for December 3 at 10 a.m. EST, subject to each member’s eligibility when they come due. [Final January readback](evidence/build-3-production-rollout-2026-11-30.json#L482) · [Delivery counts](evidence/build-3-production-rollout-2026-11-30.json#L534)

## Calendar and votes

The production calendar contained one scheduled meeting on December 13, event `h54OozqepceXLj5V3wju`. January’s open cycle, `meeting_polls/date-picking-2027-01`, now names that event as both its opener and its deadline meeting. The transaction set `deadline_from_opening_meeting` on January. The normal five-minute scheduler wrote the closing time and deadline meeting ID. Cloud Run recorded HTTP 200 poll-results calls at 15:43:03 and 15:48:04 UTC on the corrected revision. The final read still showed `2026-12-14T05:00:00.000Z`. Event records, RSVPs, ballots, option IDs and the 22 existing queue identities matched their pre-release fingerprints. At the final read there were 0 RSVPs for that meeting, 0 January ballots and no January result or booking. [Binding transaction](evidence/build-3-production-rollout-2026-11-30.json#L337) · [First reconciled state](evidence/build-3-production-rollout-2026-11-30.json#L358) · [Preservation comparisons](evidence/build-3-production-rollout-2026-11-30.json#L527) · [Scheduled requests](evidence/build-3-production-rollout-2026-11-30.json#L563)

The signed-in member saw all 31 January days with Save my dates enabled. The member ballot, organizer overview and organizer results each displayed December 14 at 12:00 a.m. EST. All temporary account, profile and role records were removed after the check. [Production browser checks](evidence/build-3-production-rollout-2026-11-30.json#L402)

## Mail

The launch initially held 11 invitations and 11 reminders with pending-deadline text. Before releasing the batch, the serving revision identified the sender as **Gay I Club**. All 22 existing subjects, HTML bodies and plain-text bodies matched the reviewed templates. Both bodies named Monday, December 14 at 12:00 a.m. EST and linked to the January ballot and the unsubscribe page. The January organizer hold was off. After these checks, a transaction re-armed the existing release marker. The normal poll-results job released the rows and the regular ten-minute mail worker processed the due invitations. [All staged messages](evidence/build-3-production-rollout-2026-11-30.json#L428) · [Serving sender](evidence/build-3-production-rollout-2026-11-30.json#L481) · [Release transaction](evidence/build-3-production-rollout-2026-11-30.json#L449)

The queue recorded 11 attempts and 10 accepted sends at 2026-11-30T15:52:18.518Z. The other invitation returned HTTP 422 with a test-domain validation error and was pending retry. Resend matched 10 messages to 10 distinct intended recipients. Latest provider events were 10 delivered. A registered observer will record the worker’s eventual disposition of that row without changing the recipient or sending mail. [Provider rejection](evidence/build-3-production-rollout-2026-11-30.json#L547) · [Retry observation](evidence/build-3-production-rollout-2026-11-30.json#L559) The reminder worker checks for a saved ballot, an open vote and opt-outs at delivery. No manual send or immediate booking was invoked. [Provider and reminder status](evidence/build-3-production-rollout-2026-11-30.json#L534)

## Release and rollback

| Component | Verified production state |
| --- | --- |
| App Hosting | `build-2026-11-30-002` was READY and its rollout SUCCEEDED. Firebase routed 100% of traffic to it. All 255 uploaded files, including all 222 site files, matched reviewed commit `8822c38` byte for byte. [Archive and traffic](evidence/build-3-production-rollout-2026-11-30.json#L322) |
| Routes | Old poll list, creation and historical ballot returned 404. The old January link redirected 308 to the January ballot. Retired automation, notify and book endpoints returned 410. Guest access to the ballot redirected to sign-in. [Live route checks](evidence/build-3-production-rollout-2026-11-30.json#L597) |
| Unsubscribe | The email form returned 200. Confirmation opted out a synthetic subscriber and consumed the token. Reuse returned 400. Both temporary records were removed. [Confirmation and cleanup](evidence/build-3-production-rollout-2026-11-30.json#L610) |
| Firestore | Ruleset `ece02a77-4531-4daf-bbc6-13feba962c86` matched source byte for byte. Deployed indexes matched. [Rules and indexes](evidence/build-3-production-rollout-2026-11-30.json#L615) |
| Jobs | `newsTick`, `pollResultsTick` and `remindersTick` were ACTIVE and their schedules ENABLED. The retired `meetingPollTick` function and job were absent. [Functions and schedules](evidence/build-3-production-rollout-2026-11-30.json#L618) |
| Praxis companion | The reviewed relay change removes the club as an implicit questionnaire target. Praxis has the change at `15bb2d79cad9`. At 2026-11-30T15:52:19.917Z the live process was still on `eec2b16b9130`. Its normal restart guard was waiting for active work, including this rollout. A registered observer will check the replacement process’s boot commit and the relay source, then file its actual result before final QA. Registration `9f774576-9e20-4d46-952b-2b0519031fdd`. [Runtime readback](evidence/build-3-production-rollout-2026-11-30.json#L676) · [Follow-up evidence location](evidence/build-3-production-rollout-2026-11-30.json#L687) |

The immediate hosting rollback point is `build-2026-11-30-001` (READY). It serves the original Build 3 and would return January to the earlier pending-deadline rule on reconciliation. The previous Build 2 release is `build-2026-11-27-003`. The original ruleset was `9efd060c-7509-4cdc-9f87-ae5a38c1802e`. The previous rollout documents the targeted rollback command. No rollback was run. Preserve members’ ballots, RSVP records and mail history through any later rollback. [App Hosting rollback procedure](date-picking-organizer-rollout-2026-11-27.md#L253)

## Review and verification

The original Build 3 dependency passed official independent QA on all seven source criteria. Robert then selected Gemini for the opening-meeting correction. Gemini 4 Neon (High) reviewed the complete `3fd6dfe056c2..8822c38` patch and its callers. It returned **PASS**, with 17 focused tests and 122 tests across eight suites. Its sole note concerned a comment describing the default deadline rule. Cycles without the January setting keep the default monthly workflow. [Gemini verdict and review ID](evidence/build-3-production-rollout-2026-11-30.json#L298) · [Per-cycle selection](../../lib/date-picking-days.ts#L122)

- `node_modules/.bin/vitest run tests/date-picking-monthly.test.ts tests/date-picking-schedule-client.test.ts` passed 17 of 17. In a separate Firestore emulator run, the production ballot writer accepted a saved preference at 04:59:59.999 UTC on December 14. It returned 409 at 05:00:00.000 and 05:00:00.001 UTC, and the earlier ballot remained intact. The same-day cancellation test verified the final record identifies the replacement meeting. [December boundary observations](evidence/build-3-production-rollout-2026-11-30.json#L657) · [Same-day replacement](../../tests/date-picking-monthly.test.ts#L323)
- `firebase emulators:exec --project demo-gayiclub --only firestore,auth 'node /tmp/gic-d53b697d/work/demo.cjs'` passed. Moving the fixture meeting from December 13 to December 15 moved the three mounted views and both queued notices to December 16 at midnight. Cancelling it returned all five to pending. The saved ballot and queue IDs survived. The full emulator run passed 521 of 521 tests across 71 files. [Browser, queue and ballot checks](evidence/build-3-production-rollout-2026-11-30.json#L628)
- The clean Firebase upload passed `tsc --noEmit` and `next build --webpack`. From a clean archive of `8822c38`, `firebase deploy --only apphosting --project gayiclub --non-interactive --force` completed. `verify-serving.py 8822c38 correction` compared the serving archive to Git. `compare-backend.py 8822c38 resumed` checked live jobs, rules and indexes. The live route, unsubscribe and signed-in browser checks ran against `https://gayiclub.com`. [Release verification](evidence/build-3-production-rollout-2026-11-30.json#L322) · [Backend verification](evidence/build-3-production-rollout-2026-11-30.json#L614)

Local correction commits were `eb6d68c` and `8822c38`. The first rollout record was committed as `513cb6d`. All source and report edits were made in the assigned Gay I Club task checkout. Praxis source and its activation status were read for the companion check.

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

### What the reviewer should know

Rescheduling, cancellation and boundary writes were exercised against isolated Firebase fixtures. Production checks used the real January cycle and existing meeting. The companion activation was pending when this report was registered. Registered observers will preserve the runtime result and the outstanding worker retry outcome separately. All existing checks were retained.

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
