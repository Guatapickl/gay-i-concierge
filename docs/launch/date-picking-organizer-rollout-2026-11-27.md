# Gay I Club: build 2 rollout to gayiclub.com, stopped before release

**Status at 15:21 UTC on November 27, 2026: build 2 is not live.** The release of main failed inside Firebase App Hosting's build step, so App Hosting never moved any traffic. gayiclub.com still runs build 1 (`build-2026-11-27-001`, made from `5ad61b1`), exactly as it did this morning. Nothing was sent, started or changed. At 15:15 UTC Robert chose to fix this on main first (see "Robert's decision and what happens next"). The fix is not on main yet, and this task may not change main, so the rollout waits for it. When the rollout runs again on the fixed main and the release succeeds, this note becomes the rollout note, "Gay I Club: build 2 rolled out to gayiclub.com".

Robert asked on 2026-11-27 to "roll out build 2". Nexus task `8cb5ae9a-a45f-4fc7-86db-2b19a59e5960`. The commit to release is the one main pointed at when the task started: `24aae96a09d6c7c65139e7ce9a78e150e5c2b85b` (it carries build 2, commit `816e93c`). Build 2 itself is described in `docs/launch/date-picking-organizer-2026-11-27.md`.

## In plain language

- **Not live yet.** The website did not change. Members see what they saw this morning.
- **Why it failed.** The copy of the code sent to App Hosting leaves out the `tests/` folder (the `apphosting.ignore` list in `firebase.json`), but it still includes the `scripts/` folder. Build 2 added an operator script, `scripts/date-picking-test-mail.ts`, that borrows two files from `tests/`. App Hosting's build checks every TypeScript file it receives, could not find those two files, and stopped. On a developer machine `tests/` is present, which is why build 2's own checks passed.
- **Nothing happened to members.** No email was sent, no date picking was started, and no hold was set or cleared. The December weekend questionnaire and the old weekend automation switch are untouched (content hash and write times below).
- **The fix is one line, and it is tested.** Add `"scripts"` to `apphosting.ignore` in `firebase.json`, so operator scripts stay out of the release copy the way tests and docs already do. No page or API on the site uses anything in `scripts/`. I rebuilt the exact copy App Hosting received, with the same build command: it fails with the same error at the same line. Without `scripts/` it builds cleanly, including all the new date picking pages and routes.
- **Why I stopped instead of fixing it.** This task may release only the commit main pointed at when it started, from a clean copy of that commit, and must stop and ask if anything beyond that is needed. Any fix changes what is released. Retrying the same release would fail the same way, so I did not retry it.
- **Robert's choice: fix on main first.** A small separate change puts the one line on main. Then this rollout runs again from the new main commit, with every check repeated. Until then the site stays on build 1.

## Robert's decision and what happens next

I offered two routes: (1) add the line on this task's branch and release that commit, or (2) land the fix on main first, then run this rollout again on the new main commit. Robert answered at 15:15:29 UTC: "2 please, we will just have to clean up that branch later, lets get everything working correctly on main".

This task does not change main and cannot file tasks, so the fix has to come from a separate task or from Robert. Checked after his answer: at 15:20 main was still `24aae96`, its `firebase.json` still did not leave out `scripts/`, and no task for the fix was on the board (42 tasks in the project, this one the newest).

**What the fix on main needs:**

- Add `"scripts"` to `apphosting.ignore` in `firebase.json`. Nothing else in `firebase.json` changes, and no site file changes.
- Prove it without deploying, the way this note did. Make a clean `git archive` of the fix commit and remove what `apphosting.ignore` lists, matching each pattern against every part of a file's path, as `scripts/compare-upload.py` in the evidence folder does. That leaves the copy App Hosting would receive. Run `tsc --noEmit` and `next build --webpack` on it; both must exit 0. The type check is what proves nothing in the copy imports from a left-out folder. A text search is only a first look: `files_importing_tests_dir` in `compare-upload.py` matches `../tests/` only and misses the `@/` path alias and `docs/`.
- The one line is enough today. With `scripts/` removed, the uploaded copy passes the type check, which fails on any import from a missing folder (`repro/tsc-without-scripts.log`, `repro/next-build-without-scripts.log`). The underlying rule is that nothing sent to App Hosting may import from a folder that is left out (`tests/`, `docs/`), because local checks will not notice. A check that enforces the rule, such as a build-only TypeScript config, is optional and is not needed for this release.
- Noticed, not part of the fix: the upload also carries the three QA evidence text files build 2 added under `data/tasks/` (step 6). Nothing on the site reads `data/`, and the build skips `.txt` files, so they do no harm; they simply do not need to be uploaded.

**When this rollout runs again:**

1. Record main at that moment (the fixed commit) and the serving build. `build-2026-11-27-001` stays the build to return to, unless traffic has moved since.
2. Repeat every check before the release: the read-only live plan (at the start and again just before the release), live data, rules, indexes and scheduled jobs, and the comparison of the new main with the serving build. It should differ only in site code and the one `firebase.json` line.
3. Release from a clean archive of that commit. Then run the checks listed under "Not done or not proven", watch the first five-minute and ten-minute job runs on the new code, and turn this note into the rollout note.

**Timing:**

- The rerun has to release well before the 13 December meeting ends (01:30 UTC on December 14). After that time the live plan shows January 2027 as due, so releasing build 2 would itself start January and email every member, and the rollout would stop and ask instead of releasing. Just before that time, the first job runs it watches on the new code would start January.
- The December questionnaire expires at 14:00:06 UTC on November 30. If the rerun spans that moment, the questionnaire should be read right before and right after the release, so a change caused by the expiry is not mistaken for one caused by the release.

## What was done, in order (all times UTC, November 27, 2026)

1. **14:40:58**: main at the start of the task is `24aae96a09d6c7c65139e7ce9a78e150e5c2b85b` (`main-at-start.txt`).
2. **14:42:41**: App Hosting backend `gayiclub-web` sends 100% of traffic to `build-2026-11-27-001`. That is the build to return to (`hosting-before.json`). At 14:44:35 its source archive (254 files) matched `5ad61b1` byte for byte, all 215 site files included (`serving-before.json`).
3. **14:43:14, and again at 14:46:59 just before the release**: the read-only live plan (`npm run dates:test-mail -- --project gayiclub --live-plan`) shows nothing would start (`wouldStartNow: []`), no date picking cycle and no hold. October is skipped as a past month, November as too late, December because the 13 December meeting is already booked. The old weekend automation is off (`live-plan-before.json`, `live-plan-just-before.json`).
4. **14:43:35**: live data read (`state-before.json`; summary under "Live data before and after the attempt").
5. **14:43:56**: the deployed Firestore rules (ruleset `9efd060c-7509-4cdc-9f87-ae5a38c1802e`) are byte for byte the repository's `firestore.rules`; 16 of 16 indexes match `firestore.indexes.json`, with no field overrides on either side; the four scheduled functions match `functions/` at `24aae96`; the four scheduler jobs are enabled on their usual schedules (`backend-before.json`).
6. **Main differs from the serving build only in site code** (`compare-build-2026-11-27-001-vs-24aae96.json`). It changes 7 files (`app/api/cron/poll-results/route.ts`, `app/events/page.tsx`, `lib/date-picking.ts`, `lib/emailTemplates.ts`, `lib/reminders.ts`, `types/supabase.ts`, and one new `dates:test-mail` line in `package.json`) and adds 13: the organizer and results pages and APIs under `app/`, three files under `lib/`, the operator script `scripts/date-picking-test-mail.ts`, and three QA evidence text files under `data/tasks/`. The lockfile, `firestore.rules`, `firestore.indexes.json`, `functions/`, `firebase.json`, `apphosting.yaml` and `next.config.ts` are unchanged. So build 2 needs no rules, index, function or scheduler change; the release itself turned out to need the `scripts/` fix (step 9 below, and "Robert's decision and what happens next").
7. **14:46:24**: a signed-out visitor asking for `/dates/manage` gets `307 https://gayiclub.com/auth/sign-in?next=%2Fdates%2Fmanage` (`curl-dates-manage-before.log`).
8. **Clean copy**: `git archive` of `24aae96` on the Projects volume, 735 of 735 files identical to the commit; the shared checkout's untracked `components/robots/BENCHMARK_PROMPT.md` is not in it and was not touched (`deploy-source-check.json`).
9. **14:47:07 to 14:49:42**: `firebase deploy --only apphosting --project gayiclub --non-interactive --force` from the clean copy (`deploy.log`). App Hosting created `build-2026-11-27-002` at 14:47:13. Cloud Build `bd717859-bf87-44dd-9216-b31a4f6d734f` failed in its build step at 14:49:09 with `./scripts/date-picking-test-mail.ts:66:44 Type error: Cannot find module '../tests/_memoryFirestore'` (`cloudbuild-build-2026-11-27-002.log`). The build and its rollout are recorded as FAILED; traffic stayed 100% on `build-2026-11-27-001` (`hosting-after-failed-build.json`, read at 14:49:53).
10. **Reproduction, on the Projects volume, nothing deployed** (14:57 to 14:59): the archive App Hosting received is exactly the clean copy minus the `apphosting.ignore` list: 267 files, none extra, none missing, none different. `tests/` (70 files) was left out, `scripts/` (10 files) went in, and `scripts/date-picking-test-mail.ts` is the only file with a `../tests/` import (`compare-upload-build-2026-11-27-002.json`; the type check below rules out other kinds of import). On that copy, `tsc --noEmit` reports 8 errors, all in that one script (`repro/tsc-exact-upload.log`), and `next build --webpack` fails with the same error at the same line as Cloud Build (`repro/next-build-exact-upload.log`). On the same copy without `scripts/`, `tsc --noEmit` exits 0 with no output (`repro/tsc-without-scripts.log`, run again at 15:27 to record the exit code), and `next build --webpack` exits 0 with every route listed, including `/dates/manage`, `/dates/[month]`, `/dates/[month]/results`, `/api/dates/organizer`, `/api/dates/[month]/results` and `/api/cron/poll-results` (`repro/next-build-without-scripts.log`).
11. **15:00**: everything still as before: traffic 100% on `build-2026-11-27-001` (`hosting-at-stop.json`); live data identical on every field read (`state-at-stop.json`); rules, indexes, functions and scheduler jobs identical (`backend-at-stop.json`). The home page answered 200 at 15:01:36.
12. **15:15:29**: Robert chose to fix this on main first. **15:16 to 15:21**, after his answer: main still `24aae96`, with `firebase.json` unchanged, and no fix task on the board; traffic still 100% on `build-2026-11-27-001` at 15:17:56 and 15:20:57 (`hosting-after-decision.json`, `hosting-after-decision-2.json`); live data identical on every field to the 15:00 read (`state-after-decision.json`, read at 15:20:58); at 15:21:04 the home page answered 200 and a signed-out `/dates/manage` still got `307` to sign-in (`curl-after-decision.log`).

## Live data before and after the attempt

Read with `scripts/inspect.mjs` (read-only; mail recipients recorded by domain only).

| What | 14:43:35 | 15:00:09 | 15:20:58 |
| --- | --- | --- | --- |
| Accounts | 12, all with an email address, no temporary `qa-` account | same | same |
| Member profiles | 12 | 12 | 12 |
| Organizers (`app_admins`) | 1 (ID hash `10caf9659183ebb8282c1f99851ab4b797f6eeacc8ad70f28430f7bebe85b7a2`) | same | same |
| `meeting_automation_config/default.enabled` | `false` (boolean); other fields hash `273211b42756a510a00f66ce6b27474de00ffe3136a4c943b70e621fe709a456`, last written 2026-11-26T14:47:16.804Z | same | same |
| December questionnaire `meeting_automation_requests/month-2026-12` | `awaiting_owner`, ledger `question_sent` only, content hash `f6b551cf30aa654327385f4d7008bcc686b09dd4107ad3e1a343204822ab7dfb`, last written 2026-11-16T14:00:53.319Z, expires 2026-11-30T14:00:06Z | same | same |
| Date picking cycles, options, ballots, holds, stored results, bookings, tie decisions | none | none | none |
| Mail queue | 62 rows, 0 pending, newest row created 13:57:50.725Z | same | same |
| Date picking mail rows | 11, all sent to test inboxes (5 invitations, 3 booked, 2 reminders, 1 results), 0 to any club account's address | same | same |
| Upcoming meetings | the 13 December meeting (`h54OozqepceXLj5V3wju`) only | same | same |
| Automatic meeting reminders switch | off | off | off |

## Scheduled jobs during the attempt

They kept running build 1's code (`job-logs-at-stop.log` since 14:40, `job-logs-after-decision.log` since 15:00):

- `pollResultsTick` at 14:43:04, 14:48:04, 14:53:03, 14:58:03, 15:03:03, 15:08:04, 15:13:04 and 15:18:04: "Automation completed" with `processed: 0, booked: 0, errors: []`, and no `datePicking` key (that key comes only from build 2's code).
- `remindersTick` at 14:40:01, 14:50:01, 15:00:00, 15:10:01 and 15:20:01: ok, 0 attempted, 0 sent.

## What will happen once build 2 is live

This stop changes none of it:

- **Nothing starts at release.** The live plan shows nothing due.
- **The first automatic start is January 2027.** Running the real planner on the live meetings (`plan-what-if.json`): nothing at 01:29 UTC on December 14; January 2027 at 01:31 UTC. The 13 December meeting is 18:30 to 20:30 New York time, which ends at 01:30 UTC on December 14. The five-minute job would start January on its first run after that, about 8:33 PM New York time on Sunday, December 13, and email every member. Robert can stop that beforehand on `/dates/manage`: the page is about the month after the latest meeting, which is January 2027 (its heading), and its "Hold this month" button holds that month.
- **Caution.** If the 13 December meeting were deleted, or moved out of December, while build 2 is live, December 2026 date picking would start on the next five-minute run and email every member (`plan-what-if.json`, last case).

## Not done or not proven

- Build 2 is not live, so none of the checks after a release have run: the signed-in temporary member, the first scheduled runs on the new code, and the signed-out `/dates/manage` check against the new code. They run when the release succeeds.
- The fix on main is not done. This task may not change main and cannot file tasks; the fix needs a separate task or Robert (see "Robert's decision and what happens next").
- No temporary account was created (12 accounts before and after).
- The successful build without `scripts/` ran on this Mac (Node v23.7.0, the shared `node_modules`, lockfile unchanged), not on Cloud Build, which picks the latest Node runtime for its stack. Cloud Build's own log shows the same error at the same line, so the cause is confirmed; the fixed build is proven locally only.
- The failed `build-2026-11-27-002` stays in App Hosting's history as FAILED. It serves nothing. The next attempt gets a new build ID.

## To return to the previous version

Not needed: traffic never left `build-2026-11-27-001`. After a successful release, the return step is a rollout of the recorded build:

```sh
curl -X POST -H "Authorization: Bearer $(gcloud auth application-default print-access-token)" \
  -H "x-goog-user-project: gayiclub" -H "Content-Type: application/json" \
  "https://firebaseapphosting.googleapis.com/v1beta/projects/gayiclub/locations/us-east4/backends/gayiclub-web/rollouts?rolloutId=rollback-to-build-2026-11-27-001" \
  -d '{"build": "projects/gayiclub/locations/us-east4/backends/gayiclub-web/builds/build-2026-11-27-001"}'
```

## Evidence and how to repeat the checks

Everything is in `docs/launch/evidence/date-picking-organizer-rollout/`. Colour codes were removed from the copied build logs; nothing else was changed. No file holds an email address of a member or of Robert.

- Before the release: `main-at-start.txt`, `hosting-before.json`, `serving-before.json`, `live-plan-before.json`, `live-plan-just-before.json`, `plan-what-if.json`, `state-before.json`, `backend-before.json`, `compare-build-2026-11-27-001-vs-24aae96.json`, `curl-dates-manage-before.log`, `deploy-source-check.json`.
- The attempt: `deploy.log`, `cloudbuild-build-2026-11-27-002.log`, `hosting-after-failed-build.json`.
- Reproduction: `compare-upload-build-2026-11-27-002.json`, `repro/tsc-exact-upload.log`, `repro/next-build-exact-upload.log`, `repro/tsc-without-scripts.log`, `repro/next-build-without-scripts.log`.
- At the stop: `hosting-at-stop.json`, `state-at-stop.json`, `backend-at-stop.json`, `job-logs-at-stop.log`.
- After Robert's decision: `hosting-after-decision.json` (15:17:56), `hosting-after-decision-2.json` (15:20:57), `state-after-decision.json`, `job-logs-after-decision.log`, `curl-after-decision.log`.
- Scripts in `scripts/`, all read-only, use the shared checkout's service account: `read-hosting.py <label>`, `verify-serving.py <commit> <label>`, `compare-serving.py`, `compare-backend.py <commit> <label>` and `read-job-logs.py <since> <label>` are unchanged copies of build 1's (`docs/launch/evidence/date-picking-member-rollout/scripts/`). `inspect.mjs <label>` is build 1's with build 2's collections added (holds, stored results, organizers, and every date picking mail row with whether its recipient is a club account). `plan-what-if.ts.txt` runs the real `planAutomaticStarts` in memory on a live plan file; it is stored as `.txt` so the project's type check does not compile it, and it was run as a temporary copy `scripts/<name>.ts` with `npx vite-node --config vitest.config.ts`, then removed. `compare-upload.py <clean-copy> <unzipped-archive> <firebase.json> <out.json>` compares an uploaded archive with the clean copy.
- The scripts write their output beside themselves, so running them here would overwrite this evidence. To repeat a check, copy `scripts/` to a scratch folder on the Projects volume, create a `serving-archive/` folder beside the copies (`verify-serving.py` and `compare-serving.py` download archives into it), and run them with the repository root as the working directory.
- To repeat the reproduction: download the build's `userStorageUri` from `hosting-at-stop.json`, unzip it into an empty folder on the Projects volume, link `node_modules` to the shared checkout's, set the five `NEXT_PUBLIC_*` values from `apphosting.yaml` (plus `NEXT_TELEMETRY_DISABLED=1`), and run `tsc --noEmit -p tsconfig.json` and `next build --webpack` with and without `scripts/`.
