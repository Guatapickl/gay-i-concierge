# Rescheduling verification, December 17, 2026

Verified in the task worktree against 6c2c31256499. All meeting and account fixtures were synthetic. The emulator project was `demo-gayiclub`. No live meeting read or changed, no member mail sent, no deploy, push or rollout. No live eligibility counts were requested.

## Baseline

`git grep -in 'reschedul' 6c2c31256499 -- app/api/events 'tests/*remind*' || echo 'No reschedule matches in event routes or reminder tests.'` printed `No reschedule matches in event routes or reminder tests.`
The older edit form wrote `event_datetime: dateTime,` at `6c2c31256499:app/events/[id]/edit/page.tsx:89`. The reminder identity was `JSON.stringify([event.id, recipient.email])` at `6c2c31256499:lib/meetingReminders.ts:267`. The old code had no confirmation or replay test for a reschedule.

## Local Chrome walkthrough

I ran the locally built site on localhost with emulator Auth and Firestore, a blank mail key and external browser requests blocked. The temporary Playwright script signed in an organizer at a phone viewport in New York time, changed December 26 at 6:30 PM to December 28 at 7:15 PM, edited the place and note, then reviewed and confirmed. I checked the stored instant (December 29 at 00:15 UTC), preview text against both queue bodies, meeting details, calendar, old answers and refreshed reminder. The simulated mail service failure was intentional. The repeatable component exercise is in `tests/reschedule-panel.test.tsx:77`.

```text
firebase emulators:exec --project demo-gayiclub --only firestore,auth,storage "node /tmp/gic-move.mFabL6fS/browser/check.mjs"
Signed in with emulator Auth, reached organizer controls on /events/rsvps
Phone preview, 2 eligible, 1 excluded yes, 0 queued, place unchanged
Meeting moved, 2 private notices pending with identical reviewed text, provider key absent, unconfirmed delivery shown, RSVP flagged, reminder draft refreshed
Meeting page shows Hall B and 7:15 PM. Calendar shows 1 event on December 28 and none on December 26.
Edit page points to the organizer flow. Server and reschedule responses contain no test email.
✔  Script exited successfully (code 0)
```

## Complete suite with the emulators

The following lines are selected from the final run. No test filter was set.

```text
firebase emulators:exec --project demo-gayiclub --only firestore,auth,storage "RUN_FIREBASE_RULES_TESTS=1 npm run test:unit"
 ✓ tests/reschedule.test.ts (10 tests) 36ms
 ✓ tests/reschedule-edit.test.tsx (1 test) 48ms
 ✓ tests/reschedule-panel.test.tsx (2 tests) 89ms
 ✓ tests/reschedule.emulator.test.ts (5 tests) 5069ms
 Test Files  85 passed (85)
      Tests  830 passed (830)
✔  Script exited successfully (code 0)
```

- Two simultaneous confirmations produced queue counts of 0 and 2, with only two mock provider calls. Replaying after a move back left the intervening change intact (`tests/reschedule.emulator.test.ts:84`). The same minute kept even imported seconds (`tests/reschedule.test.ts:105`).
- Both calendar formats moved. The old timed reminders were replaced at 24 hours and 1 hour before the revised start. The next manual reminder queued two copies and repeating it queued zero. The saved booking, RSVP flags and new confirmation followed the date (`tests/reschedule.emulator.test.ts:102`). A stale draft returned 409 even after moving back (`tests/reschedule.emulator.test.ts:153`). The next date vote's queued reminder followed the revised end at its ordinary reconciliation (`tests/reschedule.emulator.test.ts:170`).
- The organizer and scheduler paths were exercised with synthetic credentials. Anonymous and ordinary member attempts were denied (`tests/reschedule.test.ts:58`). Preview made no writes. Only enabled accounts with email and no opt-out got private copies (`tests/reschedule.test.ts:73`). Injecting a queue failure left the meeting and queue untouched (`tests/reschedule.test.ts:145`). A provider retry used the same key and skipped a late opt-out (`tests/reschedule.test.ts:164`).

## Build and checks

```text
NEXT_TELEMETRY_DISABLED=1 NEXT_PUBLIC_FIREBASE_USE_EMULATOR=1 NEXT_PUBLIC_FIREBASE_PROJECT_ID=demo-gayiclub NEXT_PUBLIC_FIREBASE_API_KEY=demo-key NEXT_PUBLIC_FIREBASE_APP_ID=demo-app NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=localhost NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=demo-gayiclub.appspot.com RESEND_API_KEY= FIREBASE_SERVICE_ACCOUNT_JSON= npm test
✖ 32 problems (0 errors, 32 warnings)
Smoke tests passed (0 failure(s)).
 ✓ Compiled successfully in 5.6s
├ ƒ /api/events/reschedule
```

Exit code 0. The lint warnings were outside the edited files. The build also reported the existing middleware convention and browser data warnings. I reran `npm run test:smoke` after adding the README instructions and got `Smoke tests passed (0 failure(s)).`

## Test environment

The shared dependency link lacked jsdom, required by `package.json:43`. I used `npm ci` from the checked-in lockfile in a temporary directory and temporarily pointed this worktree's node_modules there. On my first full run with the same emulator command, I had parked the original symlink under .firebase. Vitest followed it and collected third-party packages' tests as well as the project tests.

```text
 Test Files  11 failed | 242 passed (253)
      Tests  36 failed | 2369 passed (2405)
```

All failures in that run were under `.firebase/original-node-link/` (gensync, lru-memoizer, tsconfig-paths and zod). I moved the spare symlink outside the worktree, reran the suite unfiltered and restored the original node_modules link after verification. No installed files in the shared checkout, test settings or existing tests changed.

## Boundaries

The next event query selects a single document by definition. Confirmation is a SHA-256 hex digest. The note field shares the existing reminder limit at `6c2c31256499:app/api/events/remind/route.ts:33`. The automatic offsets come from `lib/reminders.ts:22`. Only future offsets are queued. The immediate drain is bounded by the number of notices in this batch. A transaction that cannot fit or commit fails as a unit. Provider acceptance was simulated, and copies already imported into a personal calendar need manual updating.
