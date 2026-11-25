# New meeting place and the December 13 meeting: November 25, 2026

Robert emailed on 2026-11-25: meetings are now held at the LGBTQ center, 208 W 13th St, room 304; the next meeting is December 13; meeting days are open to the whole calendar; the time stays 6:30 pm. Nexus task `c8384f4b-98db-4b10-8e85-37a001ab382b`.

## What changed

This was a data change on the live Firebase project `gayiclub`. No site code changed and no rollout was needed: the site reads meetings from the `events` collection at request time.

1. Created `events/h54OozqepceXLj5V3wju`, with the same fields and types the site's own `createEvent` (`lib/events.ts`) writes:
   - `title`: "Gay I Club Meeting"
   - `description`: null
   - `event_datetime`: 2026-12-13T23:30:00.000Z (Sunday, December 13, 2026 at 6:30 PM, America/New_York)
   - `location`: "LGBTQ center, 208 W 13th St, room 304"
   - `created_at`: 2026-11-25T19:05:07.388Z
2. Updated `meeting_automation_config/default.defaultMeetingLocation` to "LGBTQ center, 208 W 13th St, room 304". This is the place the site uses when a date poll is booked into a meeting (`settings()` in `lib/poll-outcomes.ts`). `defaultMeetingTime` was left at `18:30`.

Both writes ran in one transaction that first confirmed no upcoming meeting already existed. Past meetings (September 13, October 18, November 15) keep the address they were held at.

## Searches used, and what they found

- Place in site source: `git grep -niE "57th|apt 7b|208 W|13th|room 304|lgbtq center|the center|manhattan|chelsea|in person|in-person|apartment|host(ed)? at|meeting (place|location|address|spot)|where (we|the club) meet|new york|NYC" -- app components lib public hooks middleware.ts scripts/smoke-tests.mjs`. Result: no file in the site source states a meeting address. Matches are "NYC" and "New York" as the city, time zone messages, and the line "Sign in to view the meeting location and details". The place lives only in saved data, which is why it was updated there.
- Place in saved data: every document in `events`, `meeting_automation_config`, `meeting_polls` and `meeting_automation_requests` was read. Only the default location above stated a current meeting place. No upcoming meeting and no open poll existed.
- Fixed meeting day in site source: `git grep -niE "weekend|saturday|sunday|weekday|monthly|every month|each month|once a month|first (sat|sun)|second (sat|sun)|recurr|fixed day|same day" -- app components lib public hooks`. Result: no member-facing copy promises a meeting day. "Monthly meetups" (front page and page metadata) states how often, not which day, and stays true. The remaining matches are date formatting, the unused recurring-series code, and the organizer-facing weekend questionnaire below.

## Not changed, and why

- `lib/meeting-automation.ts` still offers Robert only Saturdays and Sundays when it asks for his availability (`weekendDates`). This is the organizer questionnaire sent through Praxis, not site copy, and replacing it is part of the date-picking system Robert asked to have planned first (`docs/plans/2026-11-25-streamlined-site-plan.md`, decision D5). Until he decides, the automation will ask him about January weekend days on December 14.
- The open questionnaire `meeting_automation_requests/month-2026-12` (December weekend days, state `awaiting_owner`, expires 2026-11-30) was left alone. Answering it with available days would open a December member poll even though December 13 is set.
- The address stays readable by signed-in members only (`firestore.rules`, `match /events/{eventId}`), as before.

## No email was sent

Paths that put mail in the `email_reminders` queue, all read before the write: an RSVP (`app/api/rsvp/route.ts` and `app/api/events/rsvp/route.ts` through `lib/reminders.ts`), the organizer reminder (`app/api/events/remind/route.ts` through `lib/meetingReminders.ts`), poll invitations and results (`app/api/polls/[id]/notify/route.ts`, `lib/meeting-automation.ts`, `lib/poll-outcomes.ts`). None of them runs on an event being created or on the settings document changing: `createEvent` is a plain document write, and the only Cloud Functions are schedulers (`functions/src/index.ts`), with no database triggers. The automatic 24 hour and 1 hour reminders are also switched off (`app_settings/reminders.event_reminders_enabled` is false, set 2026-10-17).

Evidence: the queue held 51 documents before the write (45 sent, 2 failed, 4 cancelled, none pending) and the same 51 after it and again after verification; the newest queued message is still the one from 2026-11-14T13:34:28.122Z. No RSVP was created and neither reminder route was called.

## Live verification

2026-11-25, `verify-live.mjs`, all checks passed:

- A temporary signed-in member (no email address, removed afterwards; accounts 12 before and 12 after) ran the query the site runs for upcoming meetings, through the deployed security rules. It returned one meeting: `h54OozqepceXLj5V3wju`, "Gay I Club Meeting", Sunday, December 13, 2026 at 6:30 PM New York time, "LGBTQ center, 208 W 13th St, room 304". The dashboard takes the first result of `getUpcomingEvents`, and `/events` lists its results. The calendar queries the same collection for the displayed month.
- The same query without sign-in was refused (403). `/calendar` and `/events/h54OozqepceXLj5V3wju` redirect guests to sign-in (307) and serve the page to a session (200). The public front page, privacy page and sitemap do not contain the address.

So gayiclub.com shows the new details to signed-in members now. Not done in a browser: nobody looked at the rendered page with a real member session in this run.

### Independent checks against production on November 25

Firebase App Hosting sent 100% of traffic to `build-2026-11-14-001`. All 209 site files under `app`, `components`, `hooks`, `lib`, `public` and `middleware.ts` matched that build's source archive byte for byte. The deployed Firestore rules also matched the repository. This connects the copy searches above and the dashboard's choice of the first upcoming event to the serving build.

Firestore's ordered query returned one upcoming meeting, with the ID, time and address above. Its server creation time was `2026-11-25T19:05:07.891907Z`. The booking defaults read `18:30` and the same address. There were zero open polls with a possible override. A fresh, email-less QA member received the identical event record under the deployed rules. With its genuine session cookie both the events list and the December event page returned HTTP 200. Each redirected a guest to sign-in (307). The QA account was removed and had no profile.

The delivery worker's own Cloud Logging entries at 19:00:01, 19:10:01 and 19:20:01 UTC each reported `attempted: 0, sent: 0, failed: 0`, bracketing the 19:05 write and covering two subsequent ticks. All 51 queue records predated the write. The latest server modification was November 14 at 13:50:01 UTC and the latest recorded send was November 14 at 13:34:32 UTC. The worker claims a queue row before contacting the mail provider and records its result on that row (`lib/reminders.ts`, `processDueReminders`).

To repeat the checks, run this command from the review checkout. It lists every file changed since dispatch, counts U+2014 in each, then reads the serving archive, Firestore and Cloud Logging directly. An existing QA member ID token in `GAYICLUB_QA_MEMBER_ID_TOKEN` also exercises the member query. The command reads current upcoming meetings, so the December meeting check applies before its start.

```sh
python3 docs/launch/evidence/verify-meeting-release.py --credentials /Volumes/Projects/gay-i-concierge/service-account.json
```

## Retained artifacts

`/Volumes/Projects/BuildArtifacts/gayiclub-meeting-details-2026-11-25/`: `inspect.mjs`, `apply.mjs` and `applied.json` (the saved record and queue counts), `verify-live.mjs` and `live-verification.json`, `usage.mjs` and `usage.json` (counts used in the plan). Two files there are private because they contain the previous address: `before-full.private.json` and `config-before.private.json`. To undo: delete the event document and restore `defaultMeetingLocation` from `config-before.private.json`.
