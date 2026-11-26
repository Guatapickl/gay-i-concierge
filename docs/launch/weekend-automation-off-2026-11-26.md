# Old weekend-only date automation switched off: November 26, 2026

Robert answered yes to pausing the old weekend-only meeting automation now (decision D5 of `docs/plans/2026-11-25-streamlined-site-plan.md`, approved 2026-11-25). Nexus task `2ed7ffc8-0536-4cae-bb9b-513fc82d2db0`, build stage 0.

## In plain language

- The automation that asks Robert about Saturdays and Sundays only is now off. It will not ask him about January weekends on December 14, and it will not start a new questionnaire for any later month.
- No member received email, no date poll was opened, and the December 13 meeting was not touched.
- One thing the switch does not cover: the December weekend questionnaire that was already sent to Robert on November 16 still works if it is answered. Answering it with any day marked Available would open a December date poll and email subscribed members, even with the switch off. It stops accepting answers on Monday, November 30, 2026 at 9:00 AM New York time (14:00:06 UTC). Until then, please leave it unanswered. Details under "A path the switch does not gate".

## What changed

One saved setting on the live Firebase project `gayiclub`. No site code changed and no rollout was needed: both scheduled jobs read the setting from the database each time they run.

| | Value | Server time of the document |
|---|---|---|
| `meeting_automation_config/default.enabled` before | `true` | last written 2026-11-25T19:05:07.892Z (the meeting place update) |
| `meeting_automation_config/default.enabled` after | `false` | written 2026-11-26T14:47:16.804Z (9:47 AM New York) |

The write ran in a transaction that first confirmed the value was still `true`, then set that one field. The other five fields (`activatedAt`, `defaultMeetingLocation`, `defaultMeetingTime`, `ownerUid`, `timeZone`) are unchanged: a hash over them is identical in the before and after reads (`273211b4...a456`).

To undo: set the same field back to `true`. Nothing else needs restoring.

## The scheduled jobs that read the switch

Three scheduled jobs exist (`functions/src/index.ts`), plus the daily news job, which does not touch meetings. Two of them read the switch.

| Scheduled job | Where it is defined | Where it reads the switch | What it does while the switch is false |
|---|---|---|---|
| `meetingPollTick`, daily at 9:00 AM New York | `functions/src/index.ts:43`, calling `/api/cron/meeting-polls` (`app/api/cron/meeting-polls/route.ts:6`) | `lib/meeting-automation.ts:20` reads the document; line 21 is `if (!config?.enabled \|\| !config.ownerUid \|\| !config.activatedAt) return { created: 0, enabled: false };` | Returns on line 21 before reading any meeting. It creates no new questionnaire for Robert (lines 22 to 40 never run) and does not queue poll invitations to members (lines 41 and 42 never run). It writes nothing. |
| `pollResultsTick`, every 5 minutes | `functions/src/index.ts:48`, calling `/api/cron/poll-results` (`app/api/cron/poll-results/route.ts:7`) | `lib/poll-outcomes.ts:184` reads the document; line 185 is `if (config?.enabled === false) return counts;`. The same check runs again inside the per-poll transaction at `lib/poll-outcomes.ts:137`. | Returns zero counts. It closes no poll, books no meeting, opens no tie question and queues no results report (the report goes to Robert only, never to members). It writes nothing. This job never opens a poll, with the switch on or off. |

The third job, `remindersTick` (`functions/src/index.ts:14`, every 10 minutes), does not read this switch. It only sends mail that is already waiting in the `email_reminders` queue (`lib/reminders.ts`, `processDueReminders`), and the queue has nothing waiting. It has its own switch for the automatic event reminders, `app_settings/reminders.event_reminders_enabled`, which was already off.

Search used to find every reader: `grep -rnE "meeting_automation_config|enabled" app lib functions/src scripts firestore.rules`. The document is read in exactly four places: `lib/meeting-automation.ts:20`, `lib/poll-outcomes.ts:28` (through `readPoll`, used at line 137 and by booking), and `lib/poll-outcomes.ts:184`. Browsers cannot read or write it (`firestore.rules:121`).

## A path the switch does not gate

The task asked for any such path to be reported and not patched here. There is one automated path.

**Answering the open December questionnaire.** `recordOwnerEvent` (`lib/meeting-automation.ts:52`), reached from `POST /api/automation/owner-questions/[id]/events` (`app/api/automation/owner-questions/[id]/events/route.ts:13`), never reads `meeting_automation_config`. If Praxis delivers an answer for `meeting_automation_requests/month-2026-12` with at least one day marked Available:

- `lib/meeting-automation.ts:81` creates the member poll `meeting_polls/automation-month-2026-12` with status `open`;
- `lib/meeting-automation.ts:88` calls `queuePollInvitations`, and `lib/meeting-automation.ts:111` writes one `poll_invite` email per subscribed member into the queue, which `remindersTick` then sends within 10 minutes.

What bounds it: line 73 refuses any answer once the request has expired (`Availability request expired`). The December request expires at 2026-11-30T14:00:06.102Z. The only other unanswered request, `month-2026-11`, expired on 2026-11-01 and is refused the same way. With the switch off, `meetingPollTick` creates no further requests, so after November 30 there is no request left that could be answered. Listing the open request to Praxis (`ownerQuestions`, `lib/meeting-automation.ts:45`) also ignores the switch, so Praxis keeps showing the questionnaire until it expires.

So until 9:00 AM New York on November 30 the statement "cannot open a date poll or email members" depends on the questionnaire staying unanswered, which is what the plan already asks of Robert (D5). From then on it holds without that condition. Closing the gap earlier would need a code change (an `enabled` check in `recordOwnerEvent`) or a change to the saved request; both are outside this task and neither was made.

If the questionnaire were answered while the switch is off, the poll would also stay open with nobody finishing it, since `pollResultsTick` does nothing while the switch is false.

**Not automation, and unchanged:** an organizer signed in to the site can still create a poll by hand (`app/vote/new/page.tsx`, `lib/polls.ts:50`), email members about a poll (`app/api/polls/[id]/notify/route.ts`), book a poll's date (`app/api/polls/[id]/book/route.ts`) and send the meeting reminder (`app/api/events/remind/route.ts`). These need a person to press a button. The tie-break answer path (`recordTieOwnerEvent`, `lib/poll-outcomes.ts:230`) has nothing to act on: no tie decision exists, and none can be created while the switch is off.

## Live state before and after

Read from the live database at 2026-11-26T14:47:05Z (before) and 14:47:16Z, 14:49:23Z and 14:50:18Z (after). The only differences between the reads are the `enabled` value and the settings document's write time.

- Date polls: 3, all `closed` (`september-2026`, `automation-month-2026-10`, `k5J7IsmeXjkr9UWsWvbo`). Open polls: 0, before and after.
- Email queue (`email_reminders`): 51 records before and after, none `pending`. Newest record created 2026-11-14T13:34:28.122Z; newest server modification 2026-11-14T13:50:01.334Z. Nothing was queued or sent by this change.
- December questionnaire `meeting_automation_requests/month-2026-12`: untouched. State `awaiting_owner`, no answer recorded, no poll attached, its event ledger holds only `question_sent`, last modified 2026-11-16T14:00:53.319Z, content hash `f6b551cf...7dfb` identical before and after. It was not answered, closed or deleted.
- Tie decisions waiting on Robert: 0.
- Meetings: 4, the same as before, including December 13 (`h54OozqepceXLj5V3wju`).

## The jobs observed with the switch off

- The serving build is the code read above: Firebase App Hosting sends 100% of traffic to `build-2026-11-14-001`, and all 209 site files under `app`, `components`, `hooks`, `lib`, `public` and `middleware.ts` in this checkout (commit `c304bb8`) match that build's source archive byte for byte.
- Before the change, the deployed daily job logged `{"created": 0, "enabled": true}` on November 25 and November 26 at 14:00:06 UTC.
- After the change, both job bodies (`runMeetingAutomation` and `runPollOutcomes`, the same files the serving build runs) were run once against the live database at 2026-11-26T14:49:06Z. Results: `{"created":0,"enabled":false}` and `{"processed":0,"booked":0,"reportsQueued":0,"ties":0,"errors":[]}`. The live state read afterwards was identical.
- The deployed `pollResultsTick` ran at 14:48:04 UTC, after the change, and logged zero processed, booked, reports queued and ties, with no errors. The deployed `remindersTick` ran at 14:50:01 UTC and logged `attempted 0, sent 0, failed 0`.
- Existing unit tests cover the off state for poll results (`tests/poll-outcomes.test.ts:128`, "honors an explicit disabled configuration"). `npx vitest run tests/meeting-automation.test.ts tests/poll-outcomes.test.ts`: 47 passed.

## Not proven

- The deployed `meetingPollTick` has not yet run with the switch off; it next runs on November 27 at 9:00 AM New York. Its log line should then read `{"created": 0, "enabled": false}`. The local run above used the same code and the live database, not the deployed endpoint (the scheduler secret is not available to this task).
- The list of Cloud Scheduler jobs could not be read with the project credential (403). The three job names come from `functions/src/index.ts` and from their Cloud Logging entries (`meetingpolltick`, `pollresultstick`, `reminderstick`).
- Whether Praxis keeps reminding Robert about the December questionnaire until it expires was not checked; nothing on the Praxis side was changed.

## Checks

`npm run lint`: exit 0 (0 errors, 36 existing warnings). `npm test`: exit 0 (lint, type check, smoke tests, build).

## Retained artifacts

`/Volumes/Projects/BuildArtifacts/gayiclub-automation-off-2026-11-26/`: `inspect.mjs` with `state-before.json`, `state-after.json`, `state-after-2.json` and `state-final.json`; `apply.mjs` with `applied.json`; `run-jobs-switch-off.mts` and its log; `verify-serving.py` and its logs (serving build comparison and scheduler log lines); `lint.log` and `npm-test.log`.
