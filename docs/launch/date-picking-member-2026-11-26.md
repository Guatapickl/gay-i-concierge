# Members pick dates on a month calendar (build 1): November 26, 2026

**Live since November 27, 2026.** The calendar was rolled out to gayiclub.com on 2026-11-27 as `build-2026-11-27-001`, made from main at `5ad61b1`. The release and the live checks are in [date-picking-member-rollout-2026-11-27.md](date-picking-member-rollout-2026-11-27.md). The rest of this note records the build as checked on November 26, when it was finished on a branch and not yet live.

**The invitation reached a real test inbox.** "Pick your December dates" arrived in the Praxis support inbox at 2026-11-26T16:10:03Z, one second after the live sender sent it, in the inbox and not in spam. No member address was sent anything.

**Still open:**

- Rollout to the live site: done on 2026-11-27, see [the rollout note](date-picking-member-rollout-2026-11-27.md).
- Nothing starts a cycle. No screen or schedule opens a month or invites members. That is build 2 (automatic start, reminder, ranking, results, booking). The old ranked polls are still there and unchanged; removing them is build 3.
- The second test address, the mail provider's own test sink, has no inbox anyone can open. For that address the record stops at "the provider accepted it".
- The button in the test email points at the live address. It answered "page not found" until the rollout; since 2026-11-27 it leads to sign-in and then the calendar ([the rollout note](date-picking-member-rollout-2026-11-27.md)).
- The calendar was proven in a browser against local test databases. After the rollout a signed-in test member opened it on the live site and saw "No date picking for December 2026" ([the rollout note](date-picking-member-rollout-2026-11-27.md)). Marking and saving days on the live site waits for the first real cycle, which build 2 starts.

## What a member gets

- One link from a club email (`/dates/2026-12` for December). After signing in, by password or by emailed magic link, they land on that month's calendar.
- Every offered day starts as available. Tapping a day changes it to "I prefer this day", tapping again changes it to "unavailable", and a third tap returns it to available. Each state has its own icon and words.
- They can prefer as many days as they like, press Save my dates, and come back later to change the answer. The newest save replaces the earlier one. Once voting closes the calendar is read-only and a late save is refused.
- Days that fall less than 7 days after voting closes are shown as "Too soon" and cannot be tapped, because the room could not be requested in time.

## What Robert gets

- The invitation email, "Pick your December dates", with one button.
- A stored record the organizer side will read in build 2: for each member, saved or no answer; for each day, how many members prefer it and how many cannot make it. A member who never pressed Save is reported as no answer and is not counted as available on any day.

Nexus task `2024e4b0-a560-416f-a840-aca59791359d`, build stage 1 of `docs/plans/2026-11-25-streamlined-site-plan.md`, member side only. Branch `praxis/run/2024e4b0-a560-416f-a840-aca59791359d`.

## How it is stored

The calendar reuses the existing poll collections, so the ballot goes through the same save transaction the ranked polls already use.

| Thing | Where |
|---|---|
| One cycle per month | `meeting_polls/date-picking-YYYY-MM`, `kind: 'date_picking'`, `target_month`, `auto_schedule: false` (`lib/date-picking.ts:49`) |
| One option per offered day | `meeting_poll_options/date-picking-YYYY-MM-YYYY-MM-DD` |
| One ballot per member | `meeting_poll_ballots/<hash of poll and member>` with `unavailable_option_ids`, `preferred_option_ids` and `available_option_ids` (every offered day not marked unavailable) |
| No answer | No ballot document exists. `readDatePickingAnswers` (`lib/date-picking.ts:130`) lists that member as `no_answer` and adds them to no day's counts |

Safeguards are structural:

- **One cycle per month.** The cycle ID is the month and it is written with a transactional create, so a retry or two simultaneous starts end with one cycle (`openDatePicking`, `lib/date-picking.ts:49`).
- **One ballot per member.** The ballot ID is derived from the cycle and the member. A save rewrites the whole ballot and bumps the cycle's revision counter in one transaction (`lib/poll-ballots.ts:45`), so two simultaneous saves are applied one after the other and the stored ballot is always one complete answer.
- **Closed means closed.** The open check runs inside that transaction (`lib/poll-ballots.ts:53`), so a save that races with closing is either wholly stored or refused.
- **One invitation per cycle and address.** The queue row ID is derived from both and created only if absent (`queueDatePickingInvites`, `lib/date-picking.ts:184`). It queues only the addresses it is handed and never looks members up.
- **The old machinery ignores calendar cycles.** The old results job only scores polls with `auto_schedule` on; a calendar cycle has it off. The old "email members about this poll" action refuses a calendar cycle (`app/api/polls/[id]/notify/route.ts:56`). The old vote pages send a calendar cycle to the calendar.
- **An unsubscribe still wins.** The sender rechecks the unsubscribe list for this invitation just before sending (`lib/reminders.ts:240`).

## The lead time setting

`ROOM_BOOKING_LEAD_DAYS = 7` in `lib/date-picking-days.ts:19`. Its comment cites Robert's answer to decision D4 on 2026-11-25, "Hide days within 7 days of closing", and notes the Center's real notice period is still unknown. It is the only place the number lives: the offered days (`lib/date-picking-days.ts:78`), the stored cycle and the sentence under the calendar all read it. The other number introduced, `VOTING_DAYS = 7` (`lib/date-picking-days.ts:26`), cites the plan's "A week to vote" row.

A day is offered when it is at least 7 New York calendar days after the day voting closes. Example from the browser check: opened November 26, closes December 3, so December 1 to 9 are "Too soon" and December 10 to 31 (22 days) are offered.

## Checks

All run on 2026-11-26 in the task worktree.

| Check | Result |
|---|---|
| `npm run lint` | exit 0 (0 errors; the warnings are in files this work did not add) |
| `npm test` (lint, type check, smoke tests, production build) | exit 0 |
| `npm run test:unit` | 58 files passed, 418 tests passed; 6 emulator-only files skipped |
| Emulator run: `tests/date-picking.emulator.test.ts` and the existing `tests/poll-outcomes.emulator.test.ts` | 8 of 8 passed against a real local Firestore |
| Signed-in browser check, `evidence/date-picking-member/browser-check.json` | pass |

The emulator command:

```
firebase emulators:exec --project demo-gayiclub --only firestore,auth \
  "RUN_FIREBASE_RULES_TESTS=1 npx vitest run tests/date-picking.emulator.test.ts tests/poll-outcomes.emulator.test.ts"
```

Where each promise is tested:

| Promise | Test |
|---|---|
| Stores unavailable and preferred days | `tests/date-picking-ballots.test.ts:32` |
| No limit on preferred days (all 31 accepted) | `tests/date-picking-ballots.test.ts:41` |
| A second save replaces the first | `tests/date-picking-ballots.test.ts:54`, and on real Firestore in `tests/date-picking.emulator.test.ts` |
| A save at or after closing is refused | `tests/date-picking-ballots.test.ts:68`, `:78`, `:83`, `:156` |
| Two simultaneous saves do not corrupt the ballot | `tests/date-picking-ballots.test.ts:121` and `:144`; six at once on real Firestore in `tests/date-picking.emulator.test.ts` |
| Days inside the lead time are not offered | `tests/date-picking-days.test.ts`, `tests/date-picking.test.ts` ("does not offer days inside the lead time after closing") |
| No saved ballot is reported as no answer | `tests/date-picking.test.ts` ("reports a member with no saved ballot as no answer, not as available") |
| One button in the invitation | `tests/date-picking.test.ts` ("has one button, which opens the month calendar") |
| Old ranked polls unchanged | existing `tests/poll-ballots.test.ts`, `tests/poll-outcomes.test.ts`, `tests/polls.notify.test.ts`, `tests/meeting-automation.test.ts` all pass unmodified apart from two added cases; `tests/date-picking-ballots.test.ts:175` checks the ranked ballot row keeps its exact fields |

## Browser check

A production build pointed at the local Firebase emulators, driven in headless Chrome through the real sign-in page (`evidence/date-picking-member/scripts/browser-check.mjs`). Two test members and one cycle were created in the emulator only. What it asserted, in order:

1. Signed out, the email link goes to sign-in with the calendar remembered (`/auth/sign-in?next=%2Fdates%2F2026-12`).
2. A magic-link sign-in from there lands on the calendar.
3. A password sign-in from there lands on the calendar.
4. All 22 offered days show as Available; the 9 days inside the lead time are not buttons; nothing is stored by opening the page.
5. Three taps on one day read "I prefer this day", "Unavailable", "Available".
6. Save my dates stored exactly the marked days (2 preferred, 1 unavailable).
7. Reopening the link shows the saved marks.
8. A second save (9 preferred, 1 unavailable) replaced the first: still one ballot, same first-saved time.
9. The stored answers read 1 saved and 2 no answer, and no day counts more than 1 member available.
10. The old vote page address for the cycle goes to the calendar.
11. With voting closed while the page was still open, Save was refused (HTTP 409, "Voting has closed. Your previous response has been kept.") and the stored ballot did not change.
12. Reopened after closing, the calendar is read-only and shows the saved answer.

Screenshots are in `evidence/date-picking-member/` (desktop, mobile, and mobile dark). No horizontal scrolling at 390 pixels wide.

## The invitation, test inboxes only

Sent with `npm run dates:test-invite` (`scripts/date-picking-test-invite.ts`). The script only queues the addresses named on the command line, refuses the whole run if any of them belongs to a club account, and uses a test-only cycle ID, so it created no calendar and could not reach a member.

- Recipients: `delivered@resend.dev` (the mail provider's own test sink) and `praxis+gayiclub@vibeshiftai.com` (the Praxis support inbox already used for the September launch mail test).
- Before queueing, both addresses were compared with all 12 club accounts: neither is one (`evidence/date-picking-member/test-invite-dry-run.json`).
- 2 rows were written to the live mail queue at 2026-11-26T16:00:44Z. Before that the project held 0 date picking invitation rows; after, 2, both to the test addresses (`evidence/date-picking-member/test-invite-queued.json`).
- The live ten-minute sender picked both up on its next run and the mail provider accepted both on the first attempt: status `sent`, no error, at 2026-11-26T16:10:01Z and 16:10:02Z (`evidence/date-picking-member/test-invite-sent.json`). "Sent" means the provider accepted the message; it is not the proof of arrival. That is the next line.
- **Arrival, seen in the inbox.** A read-only search of the Praxis support mailbox found exactly one message with this subject (`evidence/date-picking-member/test-invite-inbox-receipt.json`, made by `evidence/date-picking-member/scripts/inbox-receipt.mjs`):

  | What | Observed | Line in the receipt file |
  |---|---|---|
  | Recipient | `Delivered-To` and `To` are both the Praxis support test address | 32, 36 |
  | Subject | "Pick your December dates" | 38 |
  | Sent | `Date: Thu, 26 Nov 2026 16:10:02 +0000`, matching the queue row's `sentAt` of 16:10:02.059Z | 40 |
  | Arrived | stored by the mailbox at 2026-11-26T16:10:03Z | 28 |
  | Where | 1 in the inbox, 0 in spam | 12 to 21 |
  | Sender | From `noreply@gayiclub.com`; SPF, DKIM and DMARC all pass | 34, 35 |

  The search opened each folder read-only, looked only at messages with this subject, and kept only delivery headers. It is the same kind of check the September mail test used (`mail-findings-2026-09-06.md`).
- **The provider's test sink.** `delivered@resend.dev` is a simulator address with no inbox to open, and its delivery event can only be read with the mail provider's key, which this run does not hold. For that address the evidence is acceptance only.
- The message as queued: `evidence/date-picking-member/invitation-email.html`, `.txt` and `.png`. Subject "Pick your December dates"; one button, "Pick your dates"; the account footer and unsubscribe link of the existing poll invitation.

These 2 rows are the only production change made by this stage. No cycle, poll, ballot, setting or member record was written on the live project.

## Rollout

**Update, November 27, 2026: rolled out.** Main at `5ad61b1`, which includes this build, was released to gayiclub.com as `build-2026-11-27-001`. The live checks came out as predicted below: a signed-out visitor to `https://gayiclub.com/dates/2026-12` is sent to sign-in, and a signed-in member sees "No date picking for December 2026". Details are in [date-picking-member-rollout-2026-11-27.md](date-picking-member-rollout-2026-11-27.md). The two paragraphs that follow are the November 26 record.

On November 26 it was not rolled out, by my choice. This task's rules keep the work on its own branch and forbid merging it to main, and releasing an unreviewed branch would put a new protected page and a changed sign-in return path on the live site ahead of that review. So the live site is unchanged, and criterion evidence for the calendar comes from the local production build described above.

When this lands on main, rollout is the usual App Hosting release. Nothing else is needed: no database rules, indexes or scheduled jobs changed, and no cycle exists until build 2 starts one. After release, `https://gayiclub.com/dates/2026-12` should answer with the sign-in redirect for a signed-out visitor and "No date picking for December 2026" for a signed-in member.

## Things the reviewer should know

- Signed-in members can read the ballots collection directly, as they already can for the ranked polls (`firestore.rules`, `meeting_poll_ballots`). The calendar inherits that. If preferred and unavailable days should be private between members, that is a rules change for both kinds of ballot and was not made here.
- An organizer could still call the old "book this poll" action against a calendar cycle through the API. No screen offers it, and build 2 replaces booking.
- The magic-link return path (`lib/firebase/authClient.ts`, `app/auth/callback/page.tsx`) was changed so that the email link returns to the calendar for members who sign in that way. Before, a magic-link sign-in always went to the home page.
- The roster for "no answer" is every enabled account with an email address, the same list the meeting reminder uses.
