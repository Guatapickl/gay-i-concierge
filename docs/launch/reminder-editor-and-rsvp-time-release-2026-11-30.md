# Organizer reminder editor and Eastern-time RSVP confirmations

**Live on GayIClub.com as of November 30, 2026, 6:06 p.m. EST.** In the organizer RSVP view, open **Email members a reminder** to edit the recipients, subject and full message. **Preview reminder** shows the recipients and count. **Back to editing** keeps the draft. Normal yes and maybe confirmations for the December 13 meeting now say **Sunday, December 13 at 6:30 PM EST**. Every test send stayed in local capture. [Organizer RSVP view](https://gayiclub.com/events/rsvps)

## Production version and rollback

| Item | Observed value |
| --- | --- |
| Candidate | `21962d38e37532ff8a722d707e109002fb1e2eb4` |
| Firebase App Hosting | Project `gayiclub`, backend `gayiclub-web`, region `us-east4`. Build `build-2026-11-30-003` READY, rollout of the same ID SUCCEEDED, current traffic 100% at 23:05:56 UTC. |
| Cloud Run | `gayiclub-web-build-2026-11-30-003`, 100% of traffic. Image digest `sha256:38f63fa2765962ea9fb6a2cfebbb486570a38cab35be71c798adf9ed3b3683cf`. |
| Rollback target | `build-2026-11-30-002` was serving 100% immediately before deployment and was still READY afterward. Its 255-file archive matched Git `8822c38d776d48052af53764e0a28e511ef2b717`. To revert both app changes, roll out that existing build on `gayiclub-web` and recheck traffic. Rollback was not exercised. |

From a clean export of the candidate, `firebase deploy --only apphosting --project gayiclub --non-interactive --force` printed `Rollout for backend gayiclub-web complete!` and exited 0. The export used every path from the preceding serving archive plus the new application source, all read from Git. The deployment targeted App Hosting only.

`verify-serving.py 21962d38e37532ff8a722d707e109002fb1e2eb4 after` downloaded the source archive referenced by the build taking traffic. It printed `223 of 223 site files present and all match 21962d3 byte for byte; whole archive (256 files) matches the commit`. The uploaded and serving archives had the same SHA-256, `889bf94d847309cf1029852be0fda1393f5d6659fb731b448780c9e6728046d3`. The object was `gs://firebaseapphosting-sources-692568338842-us-east4/gayiclub-web--35944-Ipc1x8CR3yrC-.zip`. [Archive verification script](evidence/date-picking-organizer-rollout/scripts/verify-serving.py)

| Serving file compared with Git | Matching SHA-256 |
| --- | --- |
| `components/MeetingReminderPanel.tsx` | `a1b1838a8446b9a897c986cecf7721f9fa580e2e92e9ad318a7da515101faec6` |
| `app/api/events/remind/route.ts` | `824d6ab3554f7d6542ecfe18626bfe09ed2f2f9d586099935261b35660ee2fa8` |
| `app/api/events/rsvp/route.ts` | `7c41d242c2b5b05275660f2c5a014340808bc520899a015479c31c09730508bb` |
| `lib/emailTemplates.ts` | `22da31397ce8fbe7b6decf2766126ea052af64070516eae22d7d05d2514e6764` |

## What GayIClub.com served

Firebase reported `HOST_ACTIVE`, `OWNERSHIP_ACTIVE` and `CERT_ACTIVE` for the apex domain on this backend. Three read-only HTTPS requests to GayIClub.com carried the unique query value `release_check=email-release-0b61e27bdde1`. Cloud Run recorded each one on `gayiclub-web-build-2026-11-30-003`.

| Request | UTC on November 30 | Result | Cloud Logging insert ID |
| --- | --- | --- | --- |
| GET `/` | 23:06:02.498068 | 200 | `6b0e015a000eb400f46e88d6` |
| GET `/events/rsvps` | 23:06:03.108841 | 307 to the site's sign-in page with the RSVP return path | `6b0e015b0001e42086950fd5` |
| GET `/api/events/attendees` | 23:06:03.272348 | 401 for the signed-out caller | `6b0e015b0004bba57a053bd0` |

The HTTPS GET of `/_next/static/chunks/app/events/rsvps/page-9f133ff4b1ea60ac.js` returned 200. All 24,594 bytes matched the organizer page bundle extracted from the serving image. Its SHA-256 was `717bdb6dc445795d8a84a526334d4d34094d1acb3092fd3f1ca83e6bd51a3b8a`. It contained the To and message controls, Subject, Preview reminder, Back to editing and Send reminder to. [Served editor bundle](https://gayiclub.com/_next/static/chunks/app/events/rsvps/page-9f133ff4b1ea60ac.js)

## Local mail verification

The focused tests ran in an isolated export with dependencies installed from the candidate lockfile. `TZ=UTC RSVP_MAIL_CAPTURE_DIR="$PWD/../metadata/mail" npm run test:unit -- tests/meeting-reminder-composer.test.tsx tests/rsvp-confirmation-mail.test.ts tests/meeting-reminder.lib.test.ts --reporter=verbose` printed **3 files passed, 25 tests passed**.

- **Draft and preview.** The composer test replaced the To list, subject and entire message. The preview showed the retained member and added guest, excluded the removed recipient and offered to send to two. Back restored all three edits. Confirming produced one local copy per selected address with the expected subject, exact plain text and matching rendered HTML. [Form and mail assertions](../../tests/meeting-reminder-composer.test.tsx#L84)
- **Browser.** Against the locally built site, `firebase emulators:exec --project demo-gayiclub --only auth,firestore 'node /tmp/e2e250f0-browser.cjs'` exited 0. Signed-in Chrome opened the actual RSVP page with three prefilled fixture addresses, the subject, meeting details, agenda, RSVP links and unsubscribe link. Preview and Back left zero queue rows and zero captures. Confirming the two-address draft created two separate captures and two sent emulator rows. The mail transport accepted only `example.test` recipients.
- **Normal RSVP path.** Local yes and maybe submissions went through the RSVP route, queue and delivery worker. Captured HTML and plain text both showed `Sunday, December 13 at 6:30 PM EST` for `2026-12-13T23:30:00Z` and `Sunday, July 12 at 6:30 PM EDT` for `2026-07-12T22:30:00Z`. A third fixture crossed midnight UTC and displayed December 13 at 9:30 PM EST. A field-only production read confirmed the December meeting stores `2026-12-13T23:30:00Z`. [Fixtures and delivery assertions](../../tests/rsvp-confirmation-mail.test.ts#L58)

## Review and limits

`git log --format='%h %s%n%b' db254e9..21962d3` showed a QA-pass marker for the RSVP fix at `21962d3` and a completion marker without a QA verdict for the organizer editor at `901a957`. Before deployment, an independent reviewer inspected the combined application diff, its callers and assertions and found no blocker for these flows. The reviewer identified one untested case above 400 recipients. The queue commits in batches of 400, so a conflict in a later batch can leave earlier recipients queued. [Batching implementation](../../lib/meetingReminders.ts#L263)

Production verification covered the serving revision, editor bundle and signed-out access controls. Signed-in organizer interactions ran locally. No production RSVP was submitted, mail queued by these checks or inbox delivery tested. This release ran the focused suites and browser flow. It did not rerun the full project suite. No test or check was changed. The only repository edit in this deployment task is this release record.

## Binding constraints

#### BC-WORKSPACE — Do the work inside /Volumes/Projects/.praxis-worktrees/bbf5bf11-ee79-4b78-bbf8-5cca379662d5/gay-i-concierge — QA's primary diff comes from there; any additional repo you touch must be named in your completion report.
- **Prerequisite (resolve first):** The assigned workspace must be the repo that holds the main body of the code this task changes. Check that before your first edit, not after.
- **Authority (who may waive it):** Praxis, via the task re-point endpoint — POST /api/tasks/bbf5bf11-ee79-4b78-bbf8-5cca379662d5/workspace with the new path and a reason. Robert, if the re-point is refused.
- **Fallback (do this instead):** If the WHOLE task belongs elsewhere, re-point the task first and then do ALL the work in the new directory; if you only realise at the end, still call the endpoint with "baseline":"head". If the task merely also needs another repo, work there and declare it in your report. If neither is possible, report needs_input.
- **Consequence (if you proceed anyway):** QA builds the authoritative diff from this workspace and the dispatch-time snapshot, plus the diff of every additional repo the run touched and declared. Work done in an undeclared repo that Praxis could not record is invisible to review, and a round with no work in any visible repo fails as an empty diff no matter how correct the change is.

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

#### BC-TASK-COMMITS — Commit your OWN verified work as you go, in small, task-scoped, LOCAL commits on the dispatch branch, each ending with the trailer `Task: bbf5bf11-ee79-4b78-bbf8-5cca379662d5`. Never `git push`, and never stage or commit anything you did not change in this run.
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

#### BC-WORKSPACE-BINDING — Your home workspace is `/Volumes/Projects/.praxis-worktrees/bbf5bf11-ee79-4b78-bbf8-5cca379662d5/gay-i-concierge`. You MAY work in additional repos under /Volumes/Projects when the task genuinely needs it, and you MUST name every extra repo you touched — absolute path — and why, in your completion report.
- **Prerequisite (resolve first):** Before writing outside the home workspace, know that the task genuinely needs that repo. Praxis records every write outside the home root, so the record and your report have to agree.
- **Authority (who may waive it):** You, by declaring it in the completion report — that is the sanctioned way to widen the task's footprint. If the WHOLE task belongs in a different repo, re-point it through the workspace endpoint instead so QA's primary diff moves with you.
- **Fallback (do this instead):** If you touched a repo you did not need, say so in the report anyway (an honest extra repo is not a defect); if you cannot tell which repos you touched, list every one you might have.
- **Consequence (if you proceed anyway):** QA collects the diff from every repo you touched and judges it on merit — it never fails you merely for editing another repo. An UNDECLARED extra repo (recorded by Praxis, never named in your report) is the one cross-repo defect QA may raise.
