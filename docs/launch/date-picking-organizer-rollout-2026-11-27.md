# Gay I Club: build 2 rolled out to gayiclub.com

## Your decision: should January 2027 start by itself?

**Decide before 8:30 PM New York on Sunday, December 13, 2026** (01:30 UTC, December 14), when the 13 December meeting ends.

- **If you do nothing,** January 2027 date picking opens by itself on the first five-minute run after the meeting ends, at about 8:33 PM New York, and every member is emailed an invitation by about 8:40 PM.
- **Recommended: let it start by itself,** once your own look at https://gayiclub.com/dates/manage (steps 1 to 3 in "Robert's steps") shows January 2027 with "Starts by itself after the meeting ends, Dec 13, 2026, 8:30 PM EST."
- **To hold it,** press **Hold this month** on that page before 8:30 PM New York on December 13. Do this only if the page looks wrong or you want to start January yourself later. **Remove the hold** brings the automatic start back; a hold does not undo a month that has already started.
- **Do not press Send it now** unless you want every member emailed straight away.

Praxis records your answer and changes nothing on the site: the start, Hold this month and Send it now are your organizer controls. Step 5 of "Robert's steps" has the exact wording the page shows.

## In plain language

**Live since about 16:00 UTC (11:00 AM New York) on November 27, 2026.** gayiclub.com now runs build 2 as App Hosting build `build-2026-11-27-003`, made from main at `c1aa03947d3219d20ba94b40eb57c33e0827a8d8`. The build it replaced, and the one to return to, is `build-2026-11-27-001` (build 1, made from `5ad61b1`). Nothing was sent, started, held or answered. Why this commit, and not the one main pointed at when the task began: "Release history" below.

Robert asked on 2026-11-27 to "roll out build 2". Nexus task `8cb5ae9a-a45f-4fc7-86db-2b19a59e5960`. Build 2 itself (automatic start, day-four reminder, ranking, results and automatic booking, commit `816e93c`) is described in `docs/launch/date-picking-organizer-2026-11-27.md`.

**What is live now.**

- The organizer page `/dates/manage` with "Send it now" and "Hold this month", the results pages `/dates/<month>/results`, and a "Date picking" button on the Events page. Only organizers can use them; a signed-in member is refused (checked on the live site, below).
- The automatic start, the day-four reminder, the ranking and the automatic booking. They run inside the existing five-minute scheduled job. Since the release that job has run build 2's date picking code every five minutes and found nothing to do: no errors, nothing started.
- The two once-a-day jobs have run on build 2 too. On Saturday, November 28, the news refresh at 8:00 AM and the old weekend automation at 9:00 AM New York both answered without error and started nothing ("The two daily jobs").
- Members see no difference until January's invitation arrives. The member calendar, the home page and the 13 December meeting look as they did this morning.

**What will happen, and when** (New York time first, UTC in brackets):

- **Until the 13 December meeting ends, nothing starts.** No member gets date picking email before then.
- **Sunday, December 13, about 8:33 PM** (01:33 UTC, December 14): the meeting ends at 8:30 PM, and the first five-minute run after that opens January 2027 date picking and queues an invitation to every member. The ten-minute mail job sends them by about 8:40 PM. This happens by itself unless Robert presses "Hold this month" on `/dates/manage` before 8:30 PM.
- **Wednesday, December 16, soon after 10:00 AM** (15:00 UTC): the first five-minute run after 10:00 AM queues one reminder, only to members who have not saved their dates, and the mail job sends it by about 10:10 AM. Never a second one.
- **Sunday, December 20, about 8:33 to 8:38 PM** (01:33 to 01:38 UTC, December 21): the voting week ends. The top day is booked at the saved time (6:30 PM) and place, Robert gets the results email, every member gets the booking email, and the January meeting appears on the Events page. If there is no day to book (nobody answered, or nobody who answered can make any remaining day), nothing is booked and Robert's results email says why.
- After that it repeats every month: when a meeting ends, the next month's calendar opens and every member is emailed.

**Not done or not proven** (details in "Not done or not proven" below):

- The organizer's own view of `/dates/manage` was not seen on the live site. Only an organizer can see it, and this task may not sign in as Robert or make any account an organizer. What it should show is written out in Robert's steps.
- Nothing has started on the live site yet, so the January invitation, reminder, booking and their emails have not happened for real. Build 2's own checks proved them with test data and test inboxes.
- Going back to the previous build was not needed and was not rehearsed.

**Robert's steps** (exact checks in "Robert's steps" below):

1. Sign in and look at `/dates/manage` before December 13. It should show January 2027, "Starts by itself after the meeting ends, Dec 13, 2026, 8:30 PM EST.", and the buttons "Send it now" and "Hold this month".
2. Make the January decision at the top of this note before 8:30 PM New York on Sunday, December 13: do nothing to let it start by itself, or press "Hold this month" to keep it from starting. Do not press "Send it now" unless you want every member emailed right away.
3. Leave the December weekend questionnaire unanswered until it expires at 9:00 AM New York on Monday, November 30.
4. Do not delete the 13 December meeting or move it out of December.

## What was released

| | |
| --- | --- |
| Commit | `c1aa03947d3219d20ba94b40eb57c33e0827a8d8`, "Gay I Club: leave the scripts folder out of the hosting upload so build 2 can release" (main at 15:52:34 UTC, and again just before the deploy) |
| New build | `build-2026-11-27-003`, created 15:55:52 UTC, READY; its rollout SUCCEEDED |
| Previous build, the one to return to | `build-2026-11-27-001`, from `5ad61b1` (build 1), still READY |
| Traffic | 100% on `build-2026-11-27-003` at 16:00:21, 16:10:03, 16:16:24 and 16:35:27 UTC |
| Failed first attempt | `build-2026-11-27-002` stays in App Hosting's history as FAILED; it never served |

### The live site files match the commit

- `serving-after-release.json` (`verify-serving.py`): App Hosting's stored source archive for `build-2026-11-27-003` (257 files, sha256 `c932e995a6df7c74de84ef206d9ecf30e335a4fe1f2e5e7097912b9c1c81c4f0`) matches `c1aa039` byte for byte; all 224 site files (everything under `app/`, `components/`, `hooks/`, `lib/` and `public/`, plus `middleware.ts`) are present and identical.
- `compare-upload-build-2026-11-27-003.json` (`compare-upload.py`): the archive is exactly the clean copy of `c1aa039` (736 files) minus the commit's own `apphosting.ignore` list: 257 files, none extra, none missing, none different. No `scripts/` or `tests/` file went up.
- The copy that was built and checked on this Mac before the deploy was made the same way, the clean copy minus the same ignore list, also 257 files (`upload-copy-c1aa039.json`; step 8 of "Checks before the release"). So App Hosting built the same files that had passed the check.

### What changed on the live site

Comparing the two real uploads, `build-2026-11-27-001` (254 files) and `build-2026-11-27-003` (257 files), file by file (`compare-archives-001-vs-003.json`):

- **Changed (8):** `app/api/cron/poll-results/route.ts`, `app/events/page.tsx`, `firebase.json`, `lib/date-picking.ts`, `lib/emailTemplates.ts`, `lib/reminders.ts`, `package.json` (one new `dates:test-mail` script line), `types/supabase.ts`.
- **Added (12):** the organizer and results pages and APIs (`app/api/dates/organizer/route.ts`, `app/api/dates/[month]/results/route.ts`, `app/dates/manage/layout.tsx`, `app/dates/manage/page.tsx`, `app/dates/[month]/results/layout.tsx`, `app/dates/[month]/results/page.tsx`), three library files (`lib/date-picking-organizer.ts`, `lib/date-picking-organizer-client.ts`, `lib/date-picking-ranking.ts`), and three QA evidence text files under `data/tasks/de7577c5-33b0-4fab-8b3c-20aecc395a2c/evidence/`, which nothing on the site reads.
- **No longer uploaded (9):** the operator scripts under `scripts/` (`afterimage-preview.tsx`, `backfill-user-profiles.ts`, `date-picking-test-invite.ts`, `migrate-supabase-to-firestore.mjs`, `open-seat-preview.tsx`, `preview-afterimage.mjs`, `preview-open-seat.mjs`, `smoke-tests.mjs`, `supabase-users-to-firebase.mjs`). That is the fix. No page or API uses them: the upload copy without `scripts/` passes the type check and the production build, and the live checks below pass.
- **Unchanged:** the other 237 files, including `package-lock.json`, `apphosting.yaml`, `next.config.ts` and `middleware.ts`.

`compare-build-2026-11-27-001-vs-c1aa039.json` is the same comparison against the commit instead of the upload. It applies build 1's ignore list, so it lists `scripts/date-picking-test-mail.ts` as added and does not show the 9 scripts leaving the upload; the archive comparison above is the exact list.

## Why nothing else needed releasing

Read before the release (15:52:57 UTC, `backend-before-release.json`) and after it (16:11:00 UTC, `backend-after-release.json`), with the same result:

- **Firestore rules:** the deployed ruleset `9efd060c-7509-4cdc-9f87-ae5a38c1802e` is byte for byte the repository's `firestore.rules`.
- **Indexes:** 16 of 16 match `firestore.indexes.json`, all READY, with no field overrides on either side.
- **Scheduled functions:** all four (`newsTick`, `remindersTick`, `meetingPollTick`, `pollResultsTick`) are ACTIVE on Node.js 20, last deployed 2026-09-06, and match `functions/` at `c1aa039` (`src/index.ts`, `package.json`, `package-lock.json`, `tsconfig.json`).
- **Scheduler jobs:** the same four jobs, ENABLED, on the same schedules (`pollResultsTick` every 5 minutes, `remindersTick` every 10 minutes, `newsTick` at 8:00 AM and `meetingPollTick` at 9:00 AM New York). Between the two reads only each job's last-run time moved.

Build 2 needs no rule change (its two new collections are server-only and denied to browsers by default), no index and no new job: `pollResultsTick` already calls `/api/cron/poll-results`, which now also runs date picking. The release was `firebase deploy --only apphosting`, and nothing else was deployed or changed.

## Checks before the release (all times UTC, November 27, 2026)

1. **15:52:34**: main is `c1aa03947d3219d20ba94b40eb57c33e0827a8d8` (`main-at-release-start.txt`).
2. **15:52:34**: App Hosting backend `gayiclub-web` sends 100% of traffic to `build-2026-11-27-001`, which is not reconciling. That is the build to return to (`hosting-before-release.json`).
3. **15:52:36**: the read-only live plan (`npm run dates:test-mail -- --project gayiclub --live-plan`) shows nothing would start (`wouldStartNow: []`), no date picking cycle and no hold. October is skipped as a past month, November as too late, December because the 13 December meeting is already booked. The old weekend automation is off (`oldAutomationEnabled: false`) (`live-plan-before-release.json`).
4. **15:52:52**: live data read; identical on every field to the reads at 15:00 and 15:20 during the first attempt (`state-before-release.json`; table below).
5. **15:52:57**: rules, indexes, functions and scheduler jobs match the repository at `c1aa039` (`backend-before-release.json`; "Why nothing else needed releasing").
6. **The serving build differs from `c1aa039` only where build 2 and the fix change things** (`compare-build-2026-11-27-001-vs-c1aa039.json`): build 2's site code, one script line in `package.json`, three QA text files, the operator script `scripts/date-picking-test-mail.ts` (which the new ignore list keeps out of the upload) and the `firebase.json` line. The serving build's archive matches `5ad61b1` and the later commits that changed no site file. `firestore.rules`, `firestore.indexes.json`, `apphosting.yaml`, `next.config.ts` and `package-lock.json` are unchanged. Outside `docs/`, the only change from `24aae96` to `c1aa039` is the one line in `firebase.json`.
7. **15:53:22**: a signed-out visitor asking for `/dates/manage` gets `307 https://gayiclub.com/auth/sign-in?next=%2Fdates%2Fmanage`, and the home page answers 200 (`curl-before-release.log`).
8. **The exact upload, built before deploying** (15:54:47 to 15:55:04). A clean `git archive` of `c1aa039` on the Projects volume holds 736 of 736 files, identical to the commit. The shared checkout's untracked `components/robots/BENCHMARK_PROMPT.md` is not in it and was not touched (`deploy-source-check-c1aa039.json`). Removing the commit's own `apphosting.ignore` list from that copy leaves 257 files, with no `scripts/`, `tests/` or `docs/` (`upload-copy-c1aa039.json`, made with `scripts/make-upload-copy.py`). On that copy, run through the storage helper, `tsc --noEmit` exits 0 (15:54:47 to 15:54:50) and `next build --webpack` exits 0 (15:54:50 to 15:55:04) with every route listed, including `/dates/manage`, `/dates/[month]/results`, `/api/dates/organizer`, `/api/dates/[month]/results` and `/api/cron/poll-results` (`repro/upload-c1aa039-tsc.log`, `repro/upload-c1aa039-next-build.log`, `repro/upload-c1aa039-run.log`). This is the step that failed inside App Hosting on the first attempt.
9. **15:55:41**: main still `c1aa039`, and the live plan again shows nothing due, no cycle and no hold (`live-plan-just-before-release.json`).

## The release

- **15:55:42 to 16:00:04**: `firebase deploy --only apphosting --project gayiclub --non-interactive --force`, run once from the clean copy of `c1aa039` with a fresh Firebase CLI configuration (`deploy-release.log`). The source went up as `gs://firebaseapphosting-sources-692568338842-us-east4/gayiclub-web--62903-EcnuwSjnDe0I-.zip`. App Hosting created `build-2026-11-27-003` at 15:55:52, built it, and reported "Rollout for backend gayiclub-web complete!" The command exited 0.
- **Traffic moved between 15:58:04 and 16:00:01.** The site's request log shows the 15:58:04 scheduled call answered by `build-2026-11-27-001` and the 16:00:01 call by `build-2026-11-27-003` (`cron-requests-after-release.json`).
- **16:00:21**: traffic 100% on `build-2026-11-27-003`, not reconciling, build READY, rollout SUCCEEDED (`hosting-after-release.json`). Still so at 16:10:03, just before the signed-in check (`hosting-before-live-check.json`), at 16:16:24 (`hosting-final-release.json`), and at 16:35:27, just before this record was committed, with no newer build or rollout (`hosting-report-time.json`).

## Live checks after the release

### A signed-out visitor

At 16:00:21 (`curl-after-release.log`), 16:16:29 (`curl-final-release.log`) and 16:35:33 (`curl-report-time.log`):

```
$ curl -s -o /dev/null -w '%{http_code} %{redirect_url}' https://gayiclub.com/dates/manage
307 https://gayiclub.com/auth/sign-in?next=%2Fdates%2Fmanage
```

The home page answered 200, `/dates/2026-12` redirected to sign-in the same way (16:00:21), and `/api/dates/organizer` answered 401. That route exists only in build 2, so the 401 also shows the new code answering.

### A signed-in member

From 16:10:05 to 16:10:29 UTC, with `scripts/verify-live-member.mjs`. All 15 expectations passed (`live-member/live-verification.json`, `live-member/verify-live.log`).

- **The temporary member.** An account `qa-rollout-check-1795795805324` was created with no email address, no phone number, no display name and no sign-in method. Headless Chrome, set to New York time and US English, signed it in on gayiclub.com with a one-time custom token, using the Firebase web SDK at the version the site's lockfile pins (11.10.0, from `www.gstatic.com`, which the site's security policy allows). It then sent the account's ID token to the site's own `POST /api/auth/session`, the call the sign-in page makes. That returned 200 and set the `__session` cookie (HttpOnly, Secure, SameSite Lax). From there on every page was the live site's own code. This is the same method as build 1's check.
- **The organizer APIs refuse a member.** With the member's ID token, `GET /api/dates/organizer` and `GET /api/dates/2026-12/results` both answered 403 `{"error":"Organizers only."}`. Both routes check sign-in and the organizer list before reading anything.
- **`/dates/manage` refuses a member.** The page stayed on `/dates/manage` and showed "Date picking controls are for organizers only." There was no "Send it now", "Hold this month" or "Remove the hold" button, no month status and no "Date picking" organizer heading. The page's own request to `/api/dates/organizer` got 403. Screenshot `live-member/live-1-dates-manage-refused.png`.
- **The results page refuses a member.** `/dates/2026-12/results` showed "Date picking results are for organizers only."; its request to `/api/dates/2026-12/results` got 403 (`live-member/live-2-dates-results-refused.png`).
- **The member calendar.** `/dates/2026-12` showed "No date picking for December 2026", "The calendar opens when the club sends its date-picking email." and a Meetings button, with no calendar grid, no error and no sign-in prompt (`live-member/live-3-dates-2026-12-signed-in.png`, and at phone width `live-member/live-4-dates-2026-12-signed-in-mobile.png`).
- **The home page** showed the member dashboard ("Welcome back") with no loading error. Its next meetup was "Gay I Club Meeting", DEC 13, "Sun 6:30 PM · LGBTQ center, 208 W 13th St, room 304", linking to `/events/h54OozqepceXLj5V3wju`. There was no "Date vote open" card and no link to `/dates/manage`, `/events/rsvps` or `/events/new`. Screenshot `live-member/live-5-home-signed-in-next-meetup.png`, cropped to the greeting and the next meetup so no other member's posts are in it.
- **The Events page** listed the meeting ("Sun, Dec 13", "6:30 PM", LGBTQ center, 208 W 13th St, room 304) and showed none of the organizer buttons ("Next meeting RSVPs", "Date picking", "New Event") and no link to the organizer pages (`live-member/live-6-events-list.png`).
- **The meeting page** `/events/h54OozqepceXLj5V3wju` showed "Gay I Club Meeting", Sunday, December 13, 2026, 6:30 PM, LGBTQ center, 208 W 13th St, room 304 (`live-member/live-7-meeting-2026-12-13.png`). It asked "Are you coming?", the wording for a member who has not answered. Nothing was clicked.
- **The pages wrote nothing.** The browser made 40 Firestore read-stream requests and no write-stream request. The only request to the site's API that was not a GET was the sign-in `POST /api/auth/session`. No console errors or page exceptions.
- **Cleanup.** The temporary account and the member profile the sign-in created were deleted, and the browser profile holding its tokens was removed. Accounts: 12 before and 12 after. Member profiles: 12 before and 12 after. No `qa-` account is left.

### The site's server log since the release

From 15:55 to 16:11:52 UTC the site (Cloud Run service `gayiclub-web`) wrote 518 log entries (`site-log-after-release.json`, `scripts/read-site-errors.py`). Its HTTP answers were 200 (490 times), 307 (8), 308 (1), 401 (1) and 403 (4). There was no error entry and no 5xx answer. The only five warnings are this task's own requests: the signed-out 401 from `/api/dates/organizer` at 16:00:23, and the temporary member's four 403s from 16:10:13 to 16:10:16.

## Scheduled jobs after the release

Every scheduled call to the site from 15:50 to 16:33 answered 200 (`cron-requests-after-release.json`, and `cron-requests-report-time.json` from 16:15), and the jobs logged (`job-logs-after-release-1.log`, `job-logs-after-release-2.log`, `job-logs-final-release.log`, read at 16:16:20, and `job-logs-report-time.log`, read at about 16:35):

| UTC | Job | Served by | Logged |
| --- | --- | --- | --- |
| 15:50:01 | `remindersTick` | `build-2026-11-27-001` | ok, 0 attempted, 0 sent |
| 15:53:04 | `pollResultsTick` | `build-2026-11-27-001` | "Automation completed", `processed: 0, booked: 0, errors: []`, no `datePicking` key |
| 15:58:04 | `pollResultsTick` | `build-2026-11-27-001` | the same |
| **16:00:01** | `remindersTick` | **`build-2026-11-27-003`**, the first scheduled run on build 2 | ok, 0 attempted, 0 sent (logged at 16:00:04) |
| **16:03:04** | `pollResultsTick` | **`build-2026-11-27-003`**, the first five-minute run on build 2 | "Automation completed", `processed: 0, booked: 0, errors: []`, and build 2's `datePicking` result: `started: []`, `errors: []`, closes `closed: 0, booked: 0, bookingEmailsQueued: 0, failures: []`, reminders `cycles: 0, queued: 0, failures: []`, `resumedInvites: 0`; skipped October (`past_month`), December (`meeting_already_booked`), November (`too_late`) |
| 16:08:04 | `pollResultsTick` | `build-2026-11-27-003` | the same (logged at 16:08:05) |
| 16:10:01 | `remindersTick` | `build-2026-11-27-003` | ok, 0 attempted, 0 sent |
| 16:13:04 | `pollResultsTick` | `build-2026-11-27-003` | the same as 16:03:04 |
| 16:18:04, 16:23:04, 16:28:04, 16:33:04 | `pollResultsTick` | `build-2026-11-27-003` | the same as 16:03:04 each time |
| 16:20:01, 16:30:00 | `remindersTick` | `build-2026-11-27-003` | ok, 0 attempted, 0 sent |

The `datePicking` key is the proof a run reached build 2's code; build 1's runs do not have it. No run errored and none started anything, so no return to the previous build was called for.

At 16:24:04 the read-only live plan, run again, still showed nothing would start, no cycle and no hold, with the same skipped months and the booking settings in place: organizer set, meeting time 18:30, meeting place set, old weekend automation off (`live-plan-after-release.json`).

### The two daily jobs

The other two scheduled jobs run once a day, so the window above held none of their runs. Both call the site, so from the release on they reach build 2:

| Job | Runs | Calls | What it does |
| --- | --- | --- | --- |
| `newsTick` | 8:00 AM New York (13:00 UTC) | `POST /api/cron/news` | Refreshes the news page's stored items (`news_items`). It sends no mail and touches no meeting, poll or date picking data (`lib/news-refresh.ts`, `lib/news-store.ts`). |
| `meetingPollTick` | 9:00 AM New York (14:00 UTC) | `POST /api/cron/meeting-polls` | The old weekend automation. While `meeting_automation_config/default.enabled` is false it answers `{"enabled": false, "created": 0}` and writes nothing (`lib/meeting-automation.ts`). |

Build 2 changed neither route, none of the news code and not `lib/meeting-automation.ts` (`git diff 5ad61b1 c1aa039`). Of the files the automation imports, only `lib/emailTemplates.ts` changed, by additions only (build 2's date picking emails), and `types/supabase.ts` by two type lines.

Their last runs before the release were on the morning of November 27: `newsTick` at 13:00:02 UTC, served by `build-2026-11-14-001`, and `meetingPollTick` at 14:00:03 UTC, served by `build-2026-11-27-001` (the scheduler's last attempts in `backend-after-release.json`; the runs themselves in `job-logs-capture-test-before-release.log`). Both answered 200; the news refresh answered ok and the automation `{"created": 0, "enabled": false}`.

**Their first runs on build 2 were on Saturday, November 28, at 13:00 and 14:00 UTC**, after the release round had ended. So that they were still recorded, this task registered a background capture with Praxis (the settings it ran with are in `daily-jobs-capture-config.json`; its `ready_by` was read only by the versions that ran, in commit `e093a36`), and Praxis held this task's review until the capture filed its receipt. The capture started reading at 14:15 UTC, wrote the result below at 14:16:08 UTC, committed it on this branch as `5c7ea11` with the task trailer, and filed its receipt at 14:16:28 UTC with exit status 0. It only read from the live project, so it could not send, start or change anything there.

For each job it read Cloud Scheduler's record of the first attempt after 16:00 UTC on November 27, the function's request log and its "Automation completed" line, the site's request log for the route with the build that answered, and any error the function or the site logged during the run. It also read App Hosting's traffic, the live data (compared with the 16:35:52 read in "Live data before and after the release") and every mail row created since the release (`scripts/read-queue-since.mjs`, recipients by domain only). It checked that each run answered 200 at every step and was served by `build-2026-11-27-003`, that the news refresh answered ok and the automation `{"enabled": false, "created": 0}`, that nothing logged an error during either run, and that nothing started: no date picking data, no new or changed questionnaire or poll, the December questionnaire and the automation switch unchanged, no poll or date picking mail since the release, and no mail row created during either run.

The capture was tested on November 27 before it was left running. Over the time from the release to 17:33 UTC that day it found no run yet, and every other check passed (`capture-test-since-release.json`, `job-logs-capture-test-since-release.log`). Over that morning's runs, served by older builds, only "served by `build-2026-11-27-003`" failed, as it should; it also flagged the nine test-inbox date picking rows queued at 13:57:50 UTC, before the release, which the real run does not count because it counts only mail created since 16:00 UTC (`capture-test-before-release.json`, `job-logs-capture-test-before-release.log`, `queue-since-capture-test-before-release.json`; the rows are described in "Live data before and after the release"). The background child and the record step were also run end to end in a scratch repository with a stand-in for the Praxis bridge.

**The capture scripts were corrected on November 28, after the run.** A review found that, as they ran, they used time limits and repeat counts with no named source (reading every two minutes until 15:30 UTC, repeating a failed read until 17:30 UTC, trying the receipt up to 24 times) and shortened long diagnostics, some without saying so. The versions now in `scripts/` read once, without waiting, repeating or shortening: a failed read is recorded with its complete error and the capture exits 2; the background child keeps every output and error in full; and it files the receipt once, after logging the exact request to file by hand if no receipt appears. The one time limit kept is the 60 seconds that Google's own Cloud Logging client allows a log page request. Rerun read-only at 15:22 UTC on November 28 over the same runs, the corrected capture passed the same 25 checks with the same results and details, apart from the time of the traffic read (`script-fixes-2026-11-28/recheck/`). Two things differ in its files: each run window is now exactly from the job's scheduled time to Cloud Scheduler's finish, without the 5 seconds before and 60 seconds after that the original added, and the same log lines fall inside it; and the news refresh's logged result, which the original cut at 900 characters and marked `[cut]`, is now complete. The versions that ran on November 28 are in commit `e093a36`. The checks of the corrected versions, with long-output and failure cases, are in `script-fixes-2026-11-28/checks/`, and their results in `script-fixes-2026-11-28/results/`.

<!-- daily-jobs-first-runs:begin -->
Captured at 14:16:08 UTC on 2026-11-28 by the background capture, from Cloud Logging and read-only data reads (`daily-jobs-first-runs.json`, `job-logs-daily-first-runs.log`, `hosting-after-daily-jobs.json`, `state-after-daily-jobs.json`, `queue-since-after-daily-jobs.json`).

**Both daily jobs ran on build 2, answered without error and started nothing.** All 25 checks passed. Each check and its result are listed in `daily-jobs-first-runs.json` (under `checks`) and at the end of `job-logs-daily-first-runs.log`, after the log lines they were read from.

| UTC | Job | Cloud Scheduler | Function | Site | Served by | Logged |
| --- | --- | --- | --- | --- | --- | --- |
| 2026-11-28 13:00:02 | `newsTick` | HTTP 200, finished 13:00:14 | HTTP 200 | POST `/api/cron/news`, 200 in 7.102662s | `build-2026-11-27-003` | "Automation completed" at 13:00:11: answered ok, news items inserted 9, updated 218, skipped 0, 16 of 16 sources read |
| 2026-11-28 14:00:02 | `meetingPollTick` | HTTP 200, finished 14:00:06 | HTTP 200 | POST `/api/cron/meeting-polls`, 200 in 0.088005s | `build-2026-11-27-003` | "Automation completed" at 14:00:05: `{"created": 0, "enabled": false}` |
<!-- daily-jobs-first-runs:end -->

## Live data before and after the release

Read with `scripts/inspect.mjs` (read-only; mail recipients recorded by domain only) at 15:52:52 before the release, and at 16:10:57, 16:16:25 and 16:35:52 after it. All four reads are identical on every field except the time of the read (`state-before-release.json`, `state-after-release.json`, `state-final-release.json`, `state-report-time.json`).

| What | Before the release (15:52:52) | After the release (16:10:57, 16:16:25 and 16:35:52) |
| --- | --- | --- |
| Accounts | 12, all with an email address, no temporary `qa-` account | 12, all with an email address, no `qa-` account |
| Member profiles | 12 | 12 |
| Organizers (`app_admins`) | 1 (ID hash `10caf9659183ebb8282c1f99851ab4b797f6eeacc8ad70f28430f7bebe85b7a2`) | the same 1 |
| `meeting_automation_config/default.enabled` | `false` (boolean); other fields hash `273211b42756a510a00f66ce6b27474de00ffe3136a4c943b70e621fe709a456`, last written 2026-11-26T14:47:16.804Z | `false`, same hash, same last write |
| December questionnaire `meeting_automation_requests/month-2026-12` | `awaiting_owner`, ledger `question_sent` only, not answered, content hash `f6b551cf30aa654327385f4d7008bcc686b09dd4107ad3e1a343204822ab7dfb`, last written 2026-11-16T14:00:53.319Z, expires 2026-11-30T14:00:06Z | the same state, ledger, content hash and last write |
| Date picking cycles, options, ballots, holds, stored results, bookings, tie decisions | none | none |
| Mail queue | 62 rows, 0 pending, newest row created 13:57:50.725Z (before the release) | 62 rows, 0 pending, same newest row |
| Date picking mail rows | 11, all from the test-inbox sends of November 26 and 27 (`test-inbox-date-picking-2026-12-1`, `test-inbox-date-picking-2027-01-1`), to addresses at `resend.dev` (the mail provider's test addresses) and `vibeshiftai.com` (the Praxis support inbox); 0 to any club account's address | the same 11; 0 to any club account's address |
| Upcoming meetings | the 13 December meeting (`h54OozqepceXLj5V3wju`) only | the same |
| Automatic meeting reminders switch | off | off |

## What happens on and after December 13

- **The meeting** is Sunday, December 13, 6:30 to 8:30 PM New York (23:30 UTC on December 13 to 01:30 UTC on December 14). Build 2 treats a meeting as ended at its stored end time, or two hours after its start.
- **January 2027 starts by itself after it ends.** Running the real planner on the live meetings during the first attempt (`plan-what-if.json`) gave: nothing at 01:29 UTC on December 14; January 2027 at 01:31 UTC. Today the five-minute job ran at minutes ending in 3 and 8 (16:03:04, 16:08:04 and 16:13:04), so the first run after the meeting ends should be at about 01:33 UTC (8:33 PM New York, Sunday, December 13). That run creates `meeting_polls/date-picking-2027-01` and queues one `date_picking_invite` per member, and the ten-minute mail job sends them at about 01:40 UTC (8:40 PM New York).
- **Unless January is held first.** "Hold this month" on `/dates/manage` before 8:30 PM New York on December 13 stops the automatic start. A hold does not undo a month that has already started.
- **The reminder**: day four, counting the day the invitation went out (December 13 in New York) as day one, at 10:00 AM New York: Wednesday, December 16, 15:00 UTC. The first five-minute run after that queues it for members who have not saved, once.
- **The close and the booking**: voting closes seven days after the start, about 01:33 UTC on December 21 (8:33 PM New York, Sunday, December 20). The first five-minute run after that ranks the days (fewest members unavailable first, then most preferred), books the top day at 6:30 PM at the saved place, and queues Robert's results email and every member's booking email. If no day can be booked, nothing is booked and the results email says why.
- **Then every month the same way**: when the January meeting ends, February opens by itself, and so on.
- **Caution.** If the 13 December meeting were deleted, or moved out of December, while build 2 is live, December 2026 date picking would start on the next five-minute run and email every member (`plan-what-if.json`, last case).
- **The December weekend questionnaire is unchanged by this release** and still accepts an answer until it expires at 14:00:06 UTC on November 30 (9:00 AM New York, Monday). Answering it with a day marked Available would open an old-style December poll and email members, even with the old automation switched off (`lib/meeting-automation.ts` did not change; see `docs/launch/weekend-automation-off-2026-11-26.md`). Please leave it unanswered until then.

## Robert's steps

These are the organizer checks this task could not do itself (it may not sign in as Robert or make any account an organizer). The expected wording comes from the released code (`app/dates/manage/page.tsx`, `app/events/page.tsx`, `lib/date-picking-organizer.ts`) and today's live data.

1. **Sign in.** On a computer, sign in at https://gayiclub.com with your own account.
2. **Events page.** Open **Events** in the left menu. At the top right you should see three buttons: **Next meeting RSVPs**, **Date picking** and **New Event**. (A member sees none of them; checked above.)
3. **The organizer page.** Click **Date picking**, or go to https://gayiclub.com/dates/manage. You should see:
   - the small heading "Organizer" (shown in capitals), the title **Date picking**, and a paragraph starting "When a meeting ends, next month's calendar opens and every member is emailed.";
   - one card headed **January 2027** that says "Starts by itself after the meeting ends, Dec 13, 2026, 8:30 PM EST.", with two buttons, **Send it now** and **Hold this month**;
   - no "Every month" list yet, because no month has run.
   - If you see "Date picking controls are for organizers only." instead, your account is not on the organizer list: nothing will break, but tell Praxis before December 13. "Sign in as an organizer to manage date picking." means you are not signed in.
4. **Do not press Send it now** unless you want January's calendar opened and every member emailed straight away. It first asks "Open the January 2027 calendar and email every member now?"; Cancel backs out and sends nothing.
5. **Decide about January before 8:30 PM New York on Sunday, December 13.**
   - To let January start by itself: do nothing. Members get the invitation at about 8:33 to 8:40 PM.
   - To keep it from starting: press **Hold this month**. You should see "January 2027 is on hold: it will not start by itself." and the card then says "On hold. It will not start by itself." The button becomes **Remove the hold**, which brings back the automatic start ("Hold removed: January 2027 will start by itself after the meeting.").
6. **Optional, the results page.** https://gayiclub.com/dates/2026-12/results should say "No date picking for December 2026." (December was booked the old way). Once January has started, the January card on `/dates/manage` shows "Open until ..." with **Open the calendar** and **Standings so far**.
7. **Leave the December weekend questionnaire unanswered** until it expires at 9:00 AM New York on Monday, November 30.
8. **Do not delete the 13 December meeting or move it out of December** while build 2 is live.

## Not done or not proven

<!-- daily-jobs-status:begin -->
- **The two daily jobs' first runs on build 2 are recorded**: `newsTick` at 13:00:02 and `meetingPollTick` at 14:00:02 UTC on 2026-11-28, both answered 200 and started nothing ("Scheduled jobs after the release").
<!-- daily-jobs-status:end -->
- **The organizer's view was not seen on the live site.** Only an organizer can see `/dates/manage`, the results pages and the Events page's organizer buttons, and this task may not sign in as Robert or make any account an organizer. The steps above say what they should show. What was proven live is the other side: a signed-in member is refused by the pages and by both APIs, and a signed-out visitor is redirected or gets 401.
- **Nothing has started on the live site yet.** The first automatic start is January's, at about 01:33 UTC on December 14. The start, reminder, ranking, booking and their four emails were proven by build 2's own checks, against test databases and with test inboxes (`docs/launch/date-picking-organizer-2026-11-27.md`), not with members.
- **No email was sent by this task**, so the January invitation's link has not been clicked from a real inbox.
- **The temporary member signed in with a custom token**, because the task required an account with no email address. The sign-in page itself, password sign-in and emailed sign-in links were not exercised live; build 2 did not change them.
- **Browsers**: the check ran in Chrome at desktop and phone widths, not on real phones or in other browsers.
- **Going back to the previous build was not needed and was not rehearsed.**
- **Where the build ran**: the check before the deploy ran on this Mac (Node v23.7.0, the shared `node_modules`, lockfile unchanged). App Hosting's own build of the same 257 files then succeeded (`build-2026-11-27-003` READY), so this time both agree.
- **Still uploaded, harmless**: the three QA evidence text files under `data/tasks/`. Nothing on the site reads them.
- **The data reads cover the collections in the table above**, not the whole database.
- **The corrected capture scripts have not run as a registered background child.** The wrapper was checked locally with stand-ins for the capture, the record step and the Praxis bridge, and the record step in scratch repositories; the capture itself was rerun read-only against the November 28 runs ("The two daily jobs").

## To return to the previous version

One step: a rollout of the recorded build, `build-2026-11-27-001` (still READY), either from the Firebase console's App Hosting page for `gayiclub-web` or with the App Hosting API:

```sh
curl -X POST -H "Authorization: Bearer $(gcloud auth application-default print-access-token)" \
  -H "x-goog-user-project: gayiclub" -H "Content-Type: application/json" \
  "https://firebaseapphosting.googleapis.com/v1beta/projects/gayiclub/locations/us-east4/backends/gayiclub-web/rollouts?rolloutId=rollback-to-build-2026-11-27-001" \
  -d '{"build": "projects/gayiclub/locations/us-east4/backends/gayiclub-web/builds/build-2026-11-27-001"}'
```

Then confirm with `scripts/read-hosting.py <label>` that traffic is 100% on `build-2026-11-27-001`. This command was not run in this task. Going back removes the organizer and results pages and the Events page's "Date picking" button, and build 1's `/api/cron/poll-results`, which the five-minute job calls, has no automatic start, reminder or booking. No data needs restoring, because the release wrote none. If January had already started by then, members could still open its calendar (build 1 has the member calendar), but nothing would remind, close or book it until build 2 is back.

## Release history

### Which commit, and why

The brief said to release the commit main pointed at when the task started. The first attempt started on `24aae96` and stopped before anything went live: App Hosting's build failed on `scripts/date-picking-test-mail.ts`, which imports from `tests/`, a folder the upload leaves out (next section). At 15:15:29 UTC Robert chose to fix this on main first and then run the rollout again on the new main. The fix landed on main as `c1aa039` (task `a8b719b3`; its record, `docs/launch/hosting-upload-scripts-fix-2026-11-27.md`, is on main, not on this task's branch), and at 15:50:33 UTC Robert answered "fix is on main, proceed". This run started at 15:52:34 UTC with main at `c1aa039` and released exactly that commit. Outside `docs/`, `c1aa039` differs from `24aae96` only by one added line in `firebase.json`: `"scripts"` in the `apphosting.ignore` list.

### The first attempt, stopped before release

Kept as history; the full record is this note as of commit `c02664f` on the task branch.

1. **14:40:58**: main was `24aae96a09d6c7c65139e7ce9a78e150e5c2b85b` (`main-at-start.txt`). **14:42:41**: traffic 100% on `build-2026-11-27-001`, whose archive (254 files) matched `5ad61b1` (`hosting-before.json`, `serving-before.json`).
2. **14:43:14 and 14:46:59**: the live plan showed nothing due, no cycle, no hold (`live-plan-before.json`, `live-plan-just-before.json`). **14:43:35** live data and **14:43:56** rules, indexes, functions and scheduler jobs read; all matched (`state-before.json`, `backend-before.json`). `24aae96` differed from the serving build only in site code (`compare-build-2026-11-27-001-vs-24aae96.json`). **14:46:24**: signed-out `/dates/manage` got 307 to sign-in (`curl-dates-manage-before.log`). The clean copy of `24aae96` held 735 of 735 files (`deploy-source-check.json`).
3. **14:47:07 to 14:49:42**: the deploy from that copy (`deploy.log`) created `build-2026-11-27-002`. Cloud Build `bd717859-bf87-44dd-9216-b31a4f6d734f` failed in its build step at 14:49:09 with `./scripts/date-picking-test-mail.ts:66:44 Type error: Cannot find module '../tests/_memoryFirestore'` (`cloudbuild-build-2026-11-27-002.log`). Traffic stayed 100% on `build-2026-11-27-001` (`hosting-after-failed-build.json`). It was not retried: the same release would fail the same way.
4. **14:57 to 14:59, nothing deployed**: the uploaded archive was exactly the clean copy minus build 1's ignore list (267 files): `tests/` was left out but `scripts/` went in (`compare-upload-build-2026-11-27-002.json`). On that copy `tsc --noEmit` reported 8 errors, all in that one script, and `next build --webpack` failed at the same line as Cloud Build (`repro/tsc-exact-upload.log`, `repro/next-build-exact-upload.log`). Without `scripts/` both exited 0 (`repro/tsc-without-scripts.log`, `repro/next-build-without-scripts.log`).
5. **15:00 and 15:20**: everything still as before (`hosting-at-stop.json`, `state-at-stop.json`, `backend-at-stop.json`, `job-logs-at-stop.log`, `hosting-after-decision.json`, `hosting-after-decision-2.json`, `state-after-decision.json`, `job-logs-after-decision.log`, `curl-after-decision.log`). Build 1's jobs ran normally throughout, with no `datePicking` key.
6. **15:15:29**: Robert chose to fix the upload on main first: "2 please, we will just have to clean up that branch later, lets get everything working correctly on main". The task stopped and asked for the fix, which it may not make on main itself.
7. The fix landed on main as `c1aa039` (task `a8b719b3`; record on main in `docs/launch/hosting-upload-scripts-fix-2026-11-27.md`). **15:50:33**: Robert answered "fix is on main, proceed", and this run released `c1aa039` as described above.

## Evidence and how to repeat the checks

Everything is in `docs/launch/evidence/date-picking-organizer-rollout/`. Colour codes were removed from copied logs; nothing else was changed. This run's files were copied by `scripts/copy-evidence.py`, which checks that each text file is valid UTF-8 and refuses any text file holding an email address. It copies screenshots as they are, without that check, so the seven screenshots were looked at one by one: none shows an email address or a member's name. A scan of every text file in the folder finds two addresses: the club's own no-reply sending address on gayiclub.com, in the first attempt's build log `cloudbuild-build-2026-11-27-002.log`, and the no-reply address at anthropic.com in the commit trailer that `scripts/record-daily-first-runs.py` writes. No file holds an address of a member or of Robert.

- **Before the release**: `main-at-release-start.txt`, `hosting-before-release.json`, `live-plan-before-release.json`, `state-before-release.json`, `backend-before-release.json`, `compare-build-2026-11-27-001-vs-c1aa039.json`, `curl-before-release.log`, `deploy-source-check-c1aa039.json`, `upload-copy-c1aa039.json`, `repro/upload-c1aa039-tsc.log`, `repro/upload-c1aa039-next-build.log`, `repro/upload-c1aa039-run.log`, `live-plan-just-before-release.json`.
- **The release**: `deploy-release.log`, `hosting-after-release.json`, `serving-after-release.json`, `compare-upload-build-2026-11-27-003.json`, `compare-archives-001-vs-003.json`.
- **After the release**: `curl-after-release.log`, `hosting-before-live-check.json`, `live-member/` (`live-verification.json`, `verify-live.log` and seven screenshots), `site-log-after-release.json`, `cron-requests-after-release.json`, `job-logs-after-release-1.log`, `job-logs-after-release-2.log`, `job-logs-final-release.log`, `state-after-release.json`, `state-final-release.json`, `backend-after-release.json`, `hosting-final-release.json`, `curl-final-release.log`, `hosting-report-time.json`, `curl-report-time.log`, `cron-requests-report-time.json`, `job-logs-report-time.log`, `state-report-time.json`, `live-plan-after-release.json`.
- **The daily jobs**: written by the background capture on November 28: `daily-jobs-first-runs.json` (every fact and check), `job-logs-daily-first-runs.log` (the log lines), `hosting-after-daily-jobs.json`, `state-after-daily-jobs.json` and `queue-since-after-daily-jobs.json`. Its settings: `daily-jobs-capture-config.json`. Its tests on November 27: `capture-test-since-release.json`, `job-logs-capture-test-since-release.log`, `capture-test-before-release.json`, `job-logs-capture-test-before-release.log` and `queue-since-capture-test-before-release.json`. The tests' traffic and live data reads stayed in the work folder; the capture files hold what they found.
- **The corrected capture scripts**, November 28: `script-fixes-2026-11-28/`. `recheck/` holds the read-only rerun of the corrected capture over the same runs (`command.txt`, `daily-jobs-first-runs.json`, `job-logs-daily-first-runs.log` and its traffic, live data and mail reads); `checks/` holds the local checks of the corrected wrapper, capture and record step, and a reproduction of the review's finding against the wrapper as it ran; `results/` holds their transcripts.
- **The first attempt**: the files named in the section above.

Scripts in `scripts/`. None of them changes anything on the live project except `verify-live-member.mjs`, which creates and then deletes the temporary account:

- `read-hosting.py <label>`, `verify-serving.py <commit> <label>`, `compare-serving.py <build-id> <gs-uri> <commit>`, `compare-backend.py <commit> <label>` and `read-job-logs.py <since> <label>` are unchanged copies of build 1's; `inspect.mjs <label>` is build 1's with build 2's collections added. They write their output beside themselves, so running them here would overwrite this evidence: copy `scripts/` to a scratch folder on the Projects volume, create a `serving-archive/` folder beside the copies, and run them with the repository root as the working directory.
- `compare-upload.py <clean-copy> <unzipped-archive> <firebase.json> <out.json>` compares an uploaded archive with a clean copy of the commit minus that `firebase.json`'s ignore list.
- `make-upload-copy.py <clean-copy> <new-folder> <summary.json>` makes the copy App Hosting would receive, and `upload-checks.sh <copy> <log-prefix>` runs `tsc --noEmit` and `next build --webpack` on it using the shared checkout's `node_modules`. It was run as `python3 /Volumes/Projects/StorageManagement/storage.py run --project gayiclub-build-2-rollout -- upload-checks.sh <copy> <copy>`; its temporary folder is fixed to this task's work folder, which it does not create, so point `TMPDIR` at an existing folder before reusing it.
- `compare-archives.py <old-folder> <new-folder> <out.json>` compares two unzipped App Hosting archives file by file. The archives are the builds' `source.archive.userStorageUri` in the hosting reads; download them with `gcloud storage cp` and unzip each into its own empty folder.
- `read-site-errors.py <since> <out.json>` counts the site's log entries and HTTP answers and lists its warnings and errors (messages cut to 200 characters, addresses reduced to their domain). `read-cron-requests.py <since> <out.json>` lists the scheduled jobs' calls to the site with the build that answered each one.
- `capture-daily-first-runs.py --since <iso> --out-dir <folder> --work <folder> --baseline-state <state.json> --expect-revision <revision>`, with optional `--until <iso>` and `--label <label>`, reads and checks the daily jobs' first runs after a time, as described in "The two daily jobs". It reads once, without waiting or repeating, and exits 0 when every check passed, 1 when a check failed and 2 when a read failed, with the complete error in its output. It runs `read-hosting.py` and `inspect.mjs` from the `--work` folder, so put copies of them there. `read-queue-since.mjs <since> <out.json>` lists the mail rows created since a time by their full document IDs, recipients by domain only. Both only read. To repeat the November 28 check by hand, copy `scripts/` to a scratch folder on the Projects volume and run, from the repository root, `python3 -I -B <scratch>/capture-daily-first-runs.py --since 2026-11-27T16:00:00Z --until 2026-11-28T14:16:08.960724Z --out-dir <scratch>/out --work <scratch> --baseline-state docs/launch/evidence/date-picking-organizer-rollout/state-report-time.json --expect-revision gayiclub-web-build-2026-11-27-003` (the recheck's command, in `script-fixes-2026-11-28/recheck/command.txt`). `--until` is the time of the November 28 capture; the traffic, live data and mail checks describe the moment of the rerun.
- `record-daily-first-runs.py` writes a capture's result into this note between the `daily-jobs` markers (the verdict and the table; each check stays in the capture's files), copies its files here with `copy-evidence.py`, and commits exactly the note and those files. With `--commit` it first refuses, changing nothing, if another git command holds the index lock, if anything else is staged or if the note has uncommitted changes. `daily-jobs-wrapper.py <config.json>` is the background child itself: it waits until the time in its settings, looking at the clock at each minute, runs the capture once and then the record step, keeps their complete output in its result and log in the task's work folder (`/Volumes/Projects/BuildArtifacts/gayiclub-build-2-rollout-2026-11-27/daily-capture/`), and files the done receipt with Praxis once. The versions of these scripts that ran on November 28 are in commit `e093a36`. The checks in `script-fixes-2026-11-28/checks/` take the scripts and a scratch folder as arguments; each file's first lines give its usage.
- `verify-live-member.mjs --out <folder> --work <scratch-folder>` repeats the signed-in member check: it creates a temporary account with no email address, signs it in on the live site, checks the pages, then deletes the account and its profile and compares the counts. The comparison is exact, as the task required, so a real sign-up during the half-minute run would make it report FAILED even though the cleanup worked. If it stops with an error instead of printing ALL PASS or FAILED, check by hand that no account whose ID starts with `qa-` is left.
- `copy-evidence.py <work-folder> <evidence-folder> <file>[=<dest>] ...` copies evidence with the checks described above.
