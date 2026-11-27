# Build 1 rolled out to gayiclub.com: November 27, 2026

Robert asked on 2026-11-27 to "roll out build 1 now". Nexus task `6195f455-e436-4d40-a89e-1b66b9cc393c`. This released main exactly as it stood when the task started, commit `5ad61b1`, which carries build 0 and build 1 of `docs/plans/2026-11-25-streamlined-site-plan.md`. Only the website was released. Nothing else needed to change, and nothing else was changed.

## In plain language

- **The member date calendar is live.** The link the date picking email will carry, `gayiclub.com/dates/2026-12`, now works. A signed-out visitor is asked to sign in first and is then brought back to it. A signed-in member sees "No date picking for December 2026", which is the expected message: no date picking has been started. The first real calendar appears when build 2 starts one (task `de7577c5`).
- **Everything members used before still works.** After the release a signed-in test member loaded the home page (with the December 13 meeting at the LGBTQ center as the next meetup), the meeting page, and the old date votes page with its three closed polls.
- **Nothing was sent or started by this release.** No member received email. No date picking was started. The December weekend questionnaire was not touched, and the old weekend automation is still off.
- **One thing to know about mail today.** At 14:00 UTC the club's mail sender delivered 9 test emails to the club's test inboxes. The build 2 task queued them for its own mail test, at 13:57 UTC; this release did not. None went to a member. Details under "Mail sent at 14:00 UTC".
- **The previous version is kept** and can be put back in one step (see "To return to the previous version").

## What was released

| | |
|---|---|
| Commit released | `5ad61b16468804c08ca862d4db0e2718b274718f`, main when the task started (the merge of build 1) |
| New build | `build-2026-11-27-001`, made at 13:46:26 UTC; its rollout, also named `build-2026-11-27-001`, succeeded |
| Build that served before | `build-2026-11-14-001`, built at 13:32:38 UTC on 2026-11-14 from `d40d6d2` ("Remove date-poll question from meeting titles"); see "Why nothing else needed releasing" |
| Traffic | 100% to `build-2026-11-27-001`, read at 13:50:44, 14:03:17 and 14:14:44 UTC, not reconciling, no newer build (`evidence/date-picking-member-rollout/hosting-after.json`, `hosting-final.json`, `hosting-report.json`) |
| How | `firebase deploy --only apphosting --project gayiclub --non-interactive --force` (Firebase CLI 15.16.0), run once from a clean `git archive` copy of `5ad61b1`, with Application Default Credentials and a fresh CLI config, as in the November 7 and 14 rollouts. Started 13:46:20 UTC, finished 13:50:36 UTC, exit 0 (`evidence/date-picking-member-rollout/deploy.log`). |

The release copy held exactly the 659 files tracked at `5ad61b1`, each identical to the commit. The untracked `components/robots/BENCHMARK_PROMPT.md` in the shared checkout is not part of that commit, so it was not in the copy and is not in the release. It was left alone.

### The live site files match the commit

This is the check `meeting-details-2026-11-25.md` used, run with `scripts/verify-serving.py` at 13:51:10 UTC. It read which build takes the traffic, downloaded that build's source archive (`gs://firebaseapphosting-sources-692568338842-us-east4/gayiclub-web--54363-12InAQU5BgGZ-.zip`, sha256 `d681604b...b155`) and compared it with `5ad61b1`:

- All 215 site files under `app`, `components`, `hooks`, `lib`, `public` and `middleware.ts` are in the archive, with no missing or extra paths, and each matches the commit byte for byte. (November 25 counted 209; build 1 added 6 site files.)
- Every one of the 254 files in the archive matches the commit, and the archive holds nothing the commit does not track. The other 405 tracked files were left out because `firebase.json` tells the upload to skip them: `docs`, `tests`, `functions`, the `Internal Communications` and `Gayiclub.com redesign review` folders, SQL files, `.env.example` and one log file.

Result: `evidence/date-picking-member-rollout/serving-after.json`.

## Why nothing else needed releasing

Checked before the release with read-only scripts (`scripts/compare-serving.py`, `scripts/compare-backend.py`, run at 13:43 to 13:44 UTC):

- **Only site code changes.** The old build's archive (247 files) equals what main uploads at every commit from `d40d6d2` through `1906edc` (the build 0 merge); the commits in between changed only documents. Between that build and `5ad61b1`, 14 uploaded files change and 7 are added. All of them are website source, apart from one operator script that is uploaded with the source but that no site code imports: the calendar page and its parts (`app/dates/[month]/`, `components/DatePickingCalendar.tsx`, `lib/date-picking.ts`, `lib/date-picking-days.ts`, `lib/date-picking-client.ts`), the sign-in return path (`lib/firebase/authClient.ts`, `app/auth/callback/page.tsx`, `app/auth/sign-in/page.tsx`), the polls pages and dashboard links (`app/vote/page.tsx`, `app/vote/[id]/page.tsx`, `components/DashboardView.tsx`), `lib/poll-ballots.ts`, `lib/reminders.ts`, `lib/emailTemplates.ts`, `app/api/polls/[id]/notify/route.ts`, `app/robots.ts`, `middleware.ts` (adds `/dates` to the signed-in pages), `types/supabase.ts`, the operator script `scripts/date-picking-test-invite.ts`, and one new line in `package.json` (the `dates:test-invite` command that runs that script). Dependencies, the lockfile, `firestore.rules`, `firestore.indexes.json`, `functions/`, `firebase.json`, `apphosting.yaml` and `next.config.ts` do not change. No site code reads a new environment variable or secret; the only new `process.env` reads are in the operator script.
- **Database rules already match.** The deployed Firestore rules (ruleset `9efd060c-7509-4cdc-9f87-ae5a38c1802e`, released 2026-10-17) equal `firestore.rules` at `5ad61b1` byte for byte (sha256 `ddc35ed9...3474`).
- **Indexes already match.** 16 composite indexes are deployed, the same 16 as in `firestore.indexes.json`. Neither side has field overrides.
- **Scheduled jobs already match.** The four deployed functions (`remindersTick`, `newsTick`, `meetingPollTick`, `pollResultsTick`, last deployed 2026-09-06) were compared with the repository: `src/index.ts`, `package.json`, `package-lock.json` and `tsconfig.json` in each deployed source archive equal `functions/` at `5ad61b1`. The four Cloud Scheduler jobs are enabled with the schedules written in that source: every 10 minutes, 8:00 daily, 9:00 daily and every 5 minutes, New York time. The scheduler list was read with Application Default Credentials, because the project service account still gets 403 for it.

Results: `compare-build-2026-11-14-001-vs-5ad61b1.json`, `backend-before.json`, `hosting-before.json`.

## Live checks after the release

### A signed-out visitor

At 13:51:37 UTC (`curl-dates-2026-12.log`):

```
$ curl -s -o /dev/null -w '%{http_code} %{redirect_url}' https://gayiclub.com/dates/2026-12
307 https://gayiclub.com/auth/sign-in?next=%2Fdates%2F2026-12
```

A redirect to the sign-in page, not "page not found". Following it gives the sign-in page (200), which sends the member back to `/dates/2026-12` after sign-in. Before the release this address answered "page not found", as build 1's note recorded.

### A signed-in member

From 13:56:03 to 13:56:21 UTC, with `scripts/verify-live.mjs`. All 19 recorded steps passed (`live-verification.json`).

- **The temporary member.** An account `qa-rollout-check-1795787763437` was created with no email address, no phone number, no display name and no sign-in method. Headless Chrome, set to New York time and US English, signed it in on gayiclub.com with a one-time custom token, using the Firebase web SDK at the version the site's lockfile pins (11.10.0, loaded from `www.gstatic.com`, which the site's security policy allows). It then sent the account's ID token to the site's own `POST /api/auth/session`, the call the sign-in page makes after Firebase sign-in. That returned 200 and set the `__session` cookie (HttpOnly, Secure). From there on every page was the live site's own code.
- **`/dates/2026-12`** stayed on `/dates/2026-12` and showed "No date picking for December 2026", "The calendar opens when the club sends its date-picking email." and a Meetings button. There was no calendar grid, no error and no sign-in prompt. Screenshots: `live-1-dates-2026-12-signed-in.png`, and at phone width `live-2-dates-2026-12-signed-in-mobile.png`.
- **The home page** showed the member dashboard ("Welcome back") with no loading error. Its next meetup was "Gay I Club Meeting", Dec 13, Sun 6:30 PM, LGBTQ center, 208 W 13th St, room 304, linking to `/events/h54OozqepceXLj5V3wju`. No "Date vote open" card was shown. Screenshot `live-3-home-signed-in-next-meetup.png`, cropped to the greeting and the next meetup so that no other member's posts are in the picture.
- **The meeting page** `/events/h54OozqepceXLj5V3wju` showed "Gay I Club Meeting", Sunday, December 13, 2026, 6:30 PM (`live-4-meeting-2026-12-13.png`). It asked "Are you coming?", the wording for a member who has not answered; no RSVP was made, and the RSVP collection has no row from a test account.
- **The old ranked polls page** `/vote` showed "Meeting date votes", "No open polls right now." and the three closed polls (`live-5-old-ranked-polls.png`). One of them, `/vote/k5J7IsmeXjkr9UWsWvbo`, opened with its standings (`live-6-old-ranked-poll.png`).
- **The pages wrote nothing.** The browser made 41 Firestore read-stream requests and no write-stream request. The only request to the site's API that was not a read was the sign-in `POST /api/auth/session`. No console errors or page exceptions were recorded.
- **Cleanup.** The temporary account and the member profile the sign-in had created were deleted, and the browser profile holding its tokens was removed. Accounts: 12 before and 12 after. Member profiles: 12 before and 12 after.

## Live data before and after

Read with `scripts/inspect.mjs` (read-only; it hashes the same way as the November 26 note) at 13:45:19 UTC before the release, at 13:57:24 UTC after the live checks, and at 14:02:59 UTC after the 14:00 scheduled jobs. The first two reads are identical apart from the read time (`state-before.json`, `state-after.json`). The third (`state-final.json`) is identical as well, except for the mail queue rows explained under "Mail sent at 14:00 UTC".

| What | In all three reads |
|---|---|
| Date picking cycles | None. `meeting_polls` holds 3 polls, all closed ranked polls (`september-2026`, `automation-month-2026-10`, `k5J7IsmeXjkr9UWsWvbo`); none has kind `date_picking` or a `date-picking-` ID. No date picking day options, no date picking ballots, no open polls. |
| Queued date picking invitations | None. No mail row is waiting to be sent (0 `pending`), and no row belongs to a real date picking cycle. The only date picking mail rows are test-inbox rows under test-only cycle IDs, all already sent: the 2 from build 1's test on 2026-11-26 (`test-inbox-date-picking-2026-12-1`) and, in the third read, the 9 described below (`test-inbox-date-picking-2027-01-1`). |
| December questionnaire `meeting_automation_requests/month-2026-12` | State `awaiting_owner`, no answer, no poll attached, its event ledger holds only `question_sent`, last modified 2026-11-16T14:00:53.319Z, content hash `f6b551cf...7dfb`, the same hash as in the November 26 note. Not answered, closed, deleted or edited. It expires at 2026-11-30T14:00:06.102Z. |
| `meeting_automation_config/default.enabled` | `false` (a boolean). The hash of the other fields (`273211b4...a456`) and the document's last write (2026-11-26T14:47:16.804Z) are unchanged. |
| Accounts | 12 Auth accounts and 12 member profiles; no temporary `qa-` account left. |
| Meetings | 4. The only upcoming one is `h54OozqepceXLj5V3wju`, December 13. |
| Mail queue | 53 rows before and after the release, none pending, newest created 2026-11-26T16:00:44.576Z. 62 rows in the third read, still none pending. |

## Mail sent at 14:00 UTC

The deployed sender's 14:00:03 UTC run logged `attempted 9, sent 9, failed 0`. All 9 rows were written to the live queue between 13:57:50 and 13:57:53 UTC, 26 seconds after the second read, under the test-only cycle ID `test-inbox-date-picking-2027-01-1` (`test-inbox-sends-1400.json`):

- Kinds: 3 `date_picking_invite`, 2 `date_picking_reminder`, 3 `date_picking_booked`, 1 `date_picking_results`.
- Recipients: `delivered@resend.dev` and `delivered+noanswer@resend.dev` (the mail provider's test sink) and `praxis+gayiclub@vibeshiftai.com` (the Praxis support inbox). None of the three is the address of any of the 12 club accounts. No row names a member account or a meeting.
- Source: the build 2 task's test-mail script, `scripts/date-picking-test-mail.ts` in that task's own worktree (task `de7577c5`, commit `5e7c22a`, "Date picking starts itself, reminds, ranks and books"). By its own description it copies simulated rows into the live queue for test inboxes only. The released commit cannot have written them: `git grep -E "date_picking_(reminder|booked|results)" 5ad61b1` finds nothing. Nothing in this task ran that script or wrote to the queue.

So no member received email, from this task or from that test.

## Scheduled jobs after the release

Cloud Logging from 13:46 UTC (`job-logs-after-release.log`):

- `meetingPollTick` at 14:00:05 UTC: `{"created": 0, "enabled": false}`. This is the first run of the deployed daily job since the switch was turned off, which the November 26 note listed as not yet proven. It calls the site's `/api/cron/meeting-polls` (`SITE_URL`, default `https://gayiclub.com`), and the site was then serving only the new build. It created no questionnaire and queued nothing.
- `pollResultsTick` at 13:48:04, 13:53:04 and 13:58:04 UTC: nothing processed, booked, reported or tied, and no errors.
- `remindersTick` at 13:50:00 UTC: attempted 0. At 14:00:03 UTC: the 9 test-inbox rows above.

## Not done or not proven

- No real member has used the live calendar yet. The live check used a temporary account signed in with a custom token, because this task required an account with no email address. So the live sign-in page itself, password sign-in and the emailed sign-in link's new return path were not exercised on the live site; build 1 tested them against local test databases (`date-picking-member-2026-11-26.md`).
- Marking and saving days was not tried on the live site. There is no cycle to save into, and starting one belongs to build 2.
- No email was sent by this task, so the invitation's button was not clicked from a real inbox. It links to the same `/dates/<month>` address checked above.
- The check ran in Chrome at desktop size and at phone size, not on real phones or in other browsers.
- Going back to the previous version was not needed and was not rehearsed.
- Unchanged by this release and still open until November 30: answering the December weekend questionnaire with a day marked Available would open an old-style December poll and email members, even with the switch off (`lib/meeting-automation.ts` is unchanged; see `weekend-automation-off-2026-11-26.md`). It stops accepting answers on 2026-11-30 at 9:00 AM New York time. Please leave it unanswered until then.

## To return to the previous version

`build-2026-11-14-001` is still READY. Sending traffic back to it means starting a rollout of that build, either from the Firebase console's App Hosting page for `gayiclub-web` or with the App Hosting API:

```sh
curl -X POST \
  -H "Authorization: Bearer $(gcloud auth application-default print-access-token)" \
  -H "x-goog-user-project: gayiclub" -H "Content-Type: application/json" \
  "https://firebaseapphosting.googleapis.com/v1beta/projects/gayiclub/locations/us-east4/backends/gayiclub-web/rollouts?rolloutId=rollback-to-build-2026-11-14-001" \
  -d '{"build": "projects/gayiclub/locations/us-east4/backends/gayiclub-web/builds/build-2026-11-14-001"}'
```

Then confirm with `scripts/read-hosting.py` that the traffic is 100% on `build-2026-11-14-001`. This command was not run in this task. Going back removes the calendar page and the build 1 sign-in return path from the live site. No data needs restoring, since the release wrote none.

## Evidence and how to repeat the checks

In this repository, `docs/launch/evidence/date-picking-member-rollout/`:

- `deploy.log`; `hosting-before.json`, `hosting-after.json`, `hosting-final.json` and `hosting-report.json` (backend, traffic, recent builds and rollouts).
- `compare-build-2026-11-14-001-vs-5ad61b1.json` (old build against main), `backend-before.json` (rules, indexes, functions, scheduler) and `serving-after.json` (new build against `5ad61b1`).
- `curl-dates-2026-12.log`; `live-verification.json`, `verify-live.log` and the six `live-*.png` screenshots.
- `state-before.json`, `state-after.json` and `state-final.json`; `job-logs-after-release.log`; `test-inbox-sends-1400.json`.
- `scripts/`: `read-hosting.py`, `compare-serving.py`, `compare-backend.py`, `verify-serving.py`, `inspect.mjs` and `read-job-logs.py` (all read-only), and `verify-live.mjs` (creates and removes the temporary member). They use the shared checkout's `service-account.json`, write their output beside themselves and are run from the repository root; `compare-serving.py` and `verify-serving.py` also expect a `serving-archive/` folder beside them. To repeat a check, copy the folder to a scratch folder on the Projects volume first.

Outside the repository, `/Volumes/Projects/BuildArtifacts/gayiclub-build-1-rollout-2026-11-27/` holds the same files plus the release copy (`deploy-source/` and `deploy-source-commit.txt`), the CLI config used, both builds' source archives (`serving-archive/`) and the queue listing made while tracing the 14:00 mail (`queue-rows-2026-11-27T1401.log`).
