# Date picking starts itself, reminds, ranks and books (build 2): November 27, 2026

**Built and checked, not live.** The organizer side of date picking is built on its branch. A QA review found two timing problems (a hold saved at the wrong moment could be ignored, and a ballot saved in the last instant could be left out of the result); both are fixed, with tests, and every check passes again. It still needs QA to pass and a release before it does anything. Nothing has been rolled out to gayiclub.com, so no cycle can start on its own yet. A first release attempt on November 27, 2026 stopped before anything went live: App Hosting's build failed on `scripts/date-picking-test-mail.ts`, which imports from `tests/`, a folder the release copy leaves out. See `docs/launch/date-picking-organizer-rollout-2026-11-27.md`.

**Every email reached a test inbox.** Invitation, day-four reminder, Robert's results email and the booking email were produced by the real scheduler code and delivered through the live sender to test addresses only. All four arrived in the Praxis support inbox at 2026-11-27T14:00:02Z to 14:00:03Z, in the inbox and not in spam, with SPF, DKIM and DMARC passing. No member address was sent anything.

**Still open:**

- Rollout to the live site (see "Rollout").
- The old ranked polls and the old weekend automation are still there and unchanged; removing them is build 3.
- The mail provider's test sink addresses have no inbox anyone can open. For those the record stops at "the provider accepted it".

Checks, test locations, task and commit details: [evidence/date-picking-organizer/checks.md](evidence/date-picking-organizer/checks.md).

## What happens each month

1. **A meeting ends.** Two hours after a meeting's start (or at its stored end time, if it has one), the five-minute scheduler opens date picking for the following month and queues the invitation, "Pick your <Month> dates", to every member once.
2. **Day four, 10 am New York.** One reminder, "Reminder: pick your <Month> dates", goes to members with no saved answer. A member who saves after it was queued but before it was sent is skipped at send time.
3. **The week ends.** Voting closes. Days are ranked fewest "cannot make it" first, then most "I prefer this day" (D2). Any day Robert marked unavailable is dropped before ranking (D3). If both still tie, the earlier date wins.
4. **Robert gets the results** by email, "<Month> dates: booked for <when>", and on `/dates/YYYY-MM/results`: the top five days, how many can come, prefer it and cannot make it, who cannot make each, how many answered and who did not, and which days were left out because of his own answer.
5. **The top day is booked** at the saved default time (6:30 pm) in the saved default place, and members get "Next meeting: <when>" (D6). Members sign in to see the place, the same privacy rule the existing poll result email follows.

Nothing is booked when nobody answered, when Robert marked every day unavailable, when nobody who answered can make the top day, or when the saved time or place is missing. Robert's results email says which.

## What Robert controls

`/dates/manage`, linked from the Events page for organizers only (D1):

- **Send it now** starts next month's date picking immediately, before the meeting ends. It works on a held month too, because the organizer asked for it explicitly.
- **Hold this month** stops the automatic start for that month, even if the scheduler is already in the middle of starting it: the hold is checked again in the same step that creates the month. If the month had already started, the page says so. **Remove the hold** lets it start on the next scheduler run.
- The list of past and current cycles, with links to each results page.

Both actions go through `POST /api/dates/organizer`, which answers 401 when signed out and 403 for a signed-in member who is not in `app_admins`, and writes nothing in either case.

## Safeguards

All structural, so a retry, an overlapping scheduler run or a crash halfway cannot send anything twice:

- **One cycle per month, by identity.** The cycle ID is the month (`meeting_polls/date-picking-YYYY-MM`) and it is created in a transaction only if absent.
- **One email per cycle, kind and address, and each step finishes once.** Queue row IDs are derived from cycle, kind and address and created only if absent; a marker on the cycle stops each step from running again (details in [checks.md](evidence/date-picking-organizer/checks.md#queue-markers-in-detail)).
- **A hold always wins over the automatic start.** The automatic start reads the hold inside the transaction that creates the month (`lib/date-picking.ts:78`, called with `respectHold` from `lib/date-picking-organizer.ts:216`), and saving a hold is itself a transaction that reads the month (`lib/date-picking-organizer.ts:299`). So either the hold lands first and nothing is created or sent, or the month already exists and the hold reports "already started". Send it now does not read the hold.
- **Close and book in one transaction, with every accepted ballot.** Closing the cycle, creating the meeting, writing the stored results and queueing Robert's email happen together, guarded by `results_queued_at`. Two closes at once produce one meeting and one email. The ranking is read just before that transaction, so the transaction also checks the cycle's ballot counter, which every save increases (`lib/date-picking-organizer.ts:532`). A save that started just before the deadline but landed after the ranking was read makes the close rank again with it included. Once the close commits the cycle is closed and every later save is refused, so the stored ranking, Robert's email and the booking always reflect every accepted answer. If answers keep landing through five attempts, the cycle stays open and the next five-minute run closes it.
- **The old switch is not read.** `meeting_automation_config/default.enabled` stays false (D5) and date picking ignores it; only `ownerUid`, `defaultMeetingTime` and `defaultMeetingLocation` are read from that settings document.
- **An unsubscribe still wins.** The sender rechecks unsubscribes just before sending every member-wide date picking email (`lib/reminders.ts:20`, `:244`).
- **One stuck month does not hold up the others.** A cycle that fails to remind or close (for example a stray meeting already holding its booking ID) is reported as a scheduler error and the loop carries on, so later months still close and book (`tests/date-picking-organizer.test.ts`, "one month that cannot close does not stop a later month closing"). An independent review of the diff found this gap; it is fixed in the second commit.
- **Months that cannot work are skipped, not retried.** A meeting whose following month is in the past, already has a meeting, already has a cycle, is held, or is too close to offer any day after the lead time is skipped quietly (`planAutomaticStarts`, `lib/date-picking-organizer.ts:226`).

## Where the numbers come from

| Number | Where | Source |
|---|---|---|
| 5 days in the results | `RESULTS_TOP_DAYS`, `lib/date-picking-ranking.ts:19` | Plan D2, "The report shows your top five days" |
| 2 hour meeting length | `MEETING_LENGTH_HOURS`, `lib/date-picking-organizer.ts:55` | Plan D1, "when the meeting's scheduled end passes (two hours after its start)" |
| Day 4, 10:00 reminder | `REMINDER_DAY`, `REMINDER_TIME`, `lib/date-picking-organizer.ts:63` | Plan section 4, "One email at 10 am on day four" |
| 6:30 pm and the place | read from `meeting_automation_config/default` | Robert's saved defaults (D6) |
| 7 day lead time | `ROOM_BOOKING_LEAD_DAYS`, `lib/date-picking-days.ts:19`, unchanged | Robert's D4 answer; still the one named setting |
| 7 voting days | `VOTING_DAYS`, `lib/date-picking-days.ts:26`, unchanged | Plan, "A week to vote" |
| 5 closing attempts | `CLOSE_ATTEMPTS`, `lib/date-picking-organizer.ts:472` | Firestore's own default for a transaction, `DEFAULT_MAX_TRANSACTION_ATTEMPTS` = 5 ("maxAttempts ... Defaults to 5", `node_modules/@google-cloud/firestore/types/firestore.d.ts:507`) |

An earlier draft capped the organizer request body at 2,000 characters with no named source. QA flagged it; it is removed. The route is organizer-only and reads two short fields.

## Checks

`npm run lint` and `npm test` both exit 0, all 466 unit tests and the 8 real-Firestore tests pass, and the reviewer's two timing diagnostics no longer reproduce. The full table, the emulator command, one older emulator test that fails on this machine without this change, and the test behind each promise are in [evidence/date-picking-organizer/checks.md](evidence/date-picking-organizer/checks.md).

## Every email, test inboxes only

Sent with `npm run dates:test-mail` (`scripts/date-picking-test-mail.ts`). The script runs the real scheduler (`runDatePicking`) through one whole month against an in-memory database whose only accounts are three test addresses, then copies exactly the queue rows that run produced into the live mail queue under test-only IDs. Nothing in the simulation touches the live database.

The month it simulated: a meeting on 13 December ends; January opens and three invitations are queued; the test member `delivered@resend.dev` saves (prefers the 8th and 20th, cannot make the 22nd); on day four the reminder goes to the two who have not saved; the organizer test inbox saves (prefers the 20th, cannot make the 8th); voting closes, the 8th is dropped because of the organizer's answer, Wednesday 20 January is booked at 6:30 pm in the saved place, the results go to the organizer inbox and the booking email to all three (`evidence/date-picking-organizer/dry-run.json`, the `simulation` section).

- Recipients: `praxis+gayiclub@vibeshiftai.com` (the Praxis support inbox, standing in for Robert), `delivered@resend.dev` and `delivered+noanswer@resend.dev` (the mail provider's own test sink).
- Before queueing, all three were compared with all 12 club accounts, disabled ones included: none is one. The script refuses the whole run otherwise, and also refuses if the simulation produced a row for any other address (`dry-run.json`: `recipientsThatAreAccounts: 0`, `rowsToNonTestAddresses: 0`).
- 9 rows were written to the live mail queue at 2026-11-27T13:57:50Z (`queued.json`): 3 invitations, 2 reminders (not to the member who saved), 1 results email, 3 booking emails. Their IDs start `test-inbox-date-picking-1-`, their cycle ID is the test-only `test-inbox-date-picking-2027-01-1`, and they carry no member or meeting ID, so nothing on the live site links to them.
- The live ten-minute sender picked up all 9 on its 14:00 run and the mail provider accepted each on the first attempt: status `sent`, no error, between 2026-11-27T14:00:01.110Z and 14:00:03.829Z (`sent.json`). "Sent" means the provider accepted it; arrival is the next line.
- **Arrival, seen in the inbox.** A read-only search of the Praxis support mailbox (`scripts/inbox-receipt.mjs`, the same script build 1 used, copied here) looked only at messages with each subject and kept only delivery headers. The mailbox login was read from the environment and is in no file.

  | Email | Receipt | Arrived | Folder | Sender checks |
  |---|---|---|---|---|
  | Pick your January dates | `inbox-receipt-invite.json`, inbox message 49 | 14:00:03Z | inbox; 0 in spam | From `noreply@gayiclub.com`; SPF, DKIM, DMARC pass |
  | Reminder: pick your January dates | `inbox-receipt-reminder.json`, inbox message 48 | 14:00:03Z | inbox; 0 in spam | same |
  | January dates: booked for Jan 20, 2027, 6:30 PM EST | `inbox-receipt-results.json`, inbox message 50 | 14:00:03Z | inbox; 0 in spam | same |
  | Next meeting: Wednesday, January 20 at 6:30 PM EST | `inbox-receipt-booked.json`, inbox message 47 | 14:00:02Z | inbox; 0 in spam | same |

  The mailbox subject search matches on part of the subject, so the invitation search also lists the reminder (message 48); the invitation itself is message 49. Every message has `Delivered-To` the test address.
- **The provider's test sink.** `delivered@resend.dev` and `delivered+noanswer@resend.dev` have no inbox to open; for them the evidence is acceptance only. The member who saved (`delivered@resend.dev`) got no reminder row at all (`queued.json`).
- The emails as queued, HTML and text: `evidence/date-picking-organizer/rendered/`.

These 9 rows are the only production change made by this stage. No cycle, meeting, ballot, setting or member record was written on the live project. The December weekend questionnaire `meeting_automation_requests/month-2026-12` was not touched.

## Rollout

Not rolled out, as instructed. What the release will need:

- **Site code only**, the usual App Hosting release from main. The first attempt (2026-11-27) showed that the release copy must also leave out `scripts/`, or App Hosting's type check fails on `scripts/date-picking-test-mail.ts`; see `docs/launch/date-picking-organizer-rollout-2026-11-27.md`.
- **No rules change.** The two new server-only collections, `date_picking_controls` and `date_picking_results`, have no rule and are therefore denied to browsers by Firestore's default; only the server reads them.
- **No index change.** Every new query is a single equality filter.
- **No new scheduled job.** The existing `pollResultsTick` (every 5 minutes, `/api/cron/poll-results`) now also runs date picking, and the existing `remindersTick` (every 10 minutes) delivers the new emails.

What to check on the live site afterwards:

1. `npm run dates:test-mail -- --project gayiclub --live-plan` (read-only) shows `wouldStartNow: []`, `dateCycles: []` and the config with `ownerUidSet: true`, `defaultMeetingTime: "18:30"`, `defaultMeetingLocationSet: true`. As of today that is what it shows (`evidence/date-picking-organizer/live-plan.json`).
2. Signed in as Robert, the Events page shows a "Date picking" button and `/dates/manage` shows January 2027 as the next month, not held, not started. Signed in as a member, `/dates/manage` refuses.
3. The scheduler logs for `pollResultsTick` show 200 responses, not 500.
4. Shortly after 2026-12-14T01:30Z (two hours after the 13 December meeting starts) `meeting_polls/date-picking-2027-01` exists and one `date_picking_invite` row per member is queued. If Robert wants to see it first, Hold January before then.
5. On 2026-12-16 at 10 am New York the reminder rows appear for non-voters only; on 2026-12-21 at closing the results email reaches Robert and January's meeting appears on the Events page.

## Things the reviewer should know

- The booking email leaves the address out, following the rule the existing poll result email already follows. Showing the place in member email is decision D17, a later stage.
- When two days tie on both "cannot make it" and "prefer", the earlier date wins. The plan does not say; I chose it so the result is the same however the days are stored.
- Send it now overrides a hold. Hold only stops the automatic start.
- `date_picking_controls` and `date_picking_results` rely on Firestore's default deny rather than an explicit rule.
- The results page and API are organizer-only and strip internal fields; members never see who cannot make which day.
- Robert's own answer counts like everyone else's in the counts; it additionally removes the days he marked unavailable.
