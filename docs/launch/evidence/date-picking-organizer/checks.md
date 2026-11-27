# Date picking build 2: checks and where each promise is tested

Supporting detail for `docs/launch/date-picking-organizer-2026-11-27.md`. Nexus task `de7577c5-33b0-4fab-8b3c-20aecc395a2c`, build stage 2 of `docs/plans/2026-11-25-streamlined-site-plan.md`, branch `praxis/run/de7577c5-33b0-4fab-8b3c-20aecc395a2c`. The feature is in commit `5e7c22a`; the per-month failure fix, the mail proof script and the record are in `a336fd4`. The QA repair round (hold race, late ballot at closing, request size limit) is uncommitted in the working tree, under the commit hold for that round.

## Checks

All run on 2026-11-27 in the task worktree, after the QA repair round.

| Check | Result |
|---|---|
| `npm run lint` | exit 0 (0 errors, 36 warnings, all in files this work did not touch) |
| `npm test` (lint, type check, smoke tests, production build), through the storage helper | exit 0 |
| `npx vitest run` | 61 files passed, 466 tests passed, 17 skipped (emulator-only) |
| Emulator run of `tests/date-picking-organizer.emulator.test.ts` and `tests/date-picking.emulator.test.ts` | 8 of 8 passed against a real local Firestore |
| The reviewer's two race diagnostics (`data/tasks/de7577c5-33b0-4fab-8b3c-20aecc395a2c/evidence/*.test.ts.txt`), which assert the defective state | before the repair both passed (defect present); after it both fail (defect gone): the hold leaves `started: []`, and the booking moves off 20 January to the stored top day 1 January |

The emulator command:

```
firebase emulators:exec --project demo-gayiclub --only firestore \
  "RUN_FIREBASE_RULES_TESTS=1 npx vitest run tests/date-picking-organizer.emulator.test.ts tests/date-picking.emulator.test.ts"
```

**A failure that is not from this work.** `tests/poll-outcomes.emulator.test.ts` ("concurrent duplicate tie callbacks") fails on this machine with "Transaction is invalid or closed". The untouched baseline `5ad61b1`, checked out separately, fails the same way, so it is the local emulator and not this change. The ordinary `npm test` does not run emulator files.

## Where each promise is tested

| Promise | Test |
|---|---|
| A meeting whose end has passed opens one cycle and one invitation per member | `tests/date-picking-organizer.test.ts:79`; five simultaneous runs on real Firestore, `tests/date-picking-organizer.emulator.test.ts:51` |
| A rerun creates nothing more; overlapping runs fire once; an interrupted run resends nothing | `tests/date-picking-organizer.test.ts:95`, `:111`, `:118`; the cron route twice, `tests/date-picking-organizer.routes.test.ts:87` |
| Nothing before the meeting ends; nothing for a month already booked, past or too close | `tests/date-picking-organizer.test.ts:71`, `:136`, `:142` |
| The live meetings as of today start nothing until 13 December | `tests/date-picking-organizer.test.ts:149`, and read from the live project in `live-plan.json` |
| Hold prevents the automatic start; Send it now starts early, even on a held month | `tests/date-picking-organizer.test.ts:167`, `:179`, `:196`, `:228` |
| A hold saved after the scheduler planned its run but before it created the cycle still stops it; Send it now still works afterwards | `tests/date-picking-organizer.test.ts:201` |
| A hold saved after the cycle exists reports that it already started | `tests/date-picking-organizer.test.ts:223` |
| Both controls are organizer-only | `tests/date-picking-organizer.routes.test.ts:32` (401), `:41` (403), `:53` (organizer) |
| The reminder: day four at 10 am, once, only non-voters | `tests/date-picking-organizer.test.ts:236`, `:241`, `:265`; real Firestore `tests/date-picking-organizer.emulator.test.ts:67`; send-time skip `tests/reminders.queue.test.ts:76`, `:83` |
| Ranking: fewest unavailable, then most preferred, ties | `tests/date-picking-ranking.test.ts:8`, `:13`, `:18` |
| Robert's unavailable days are dropped | `tests/date-picking-ranking.test.ts:38`, `:44`, `:49`; `tests/date-picking-organizer.test.ts:276`, `:351` |
| A ballot that commits after the closer read the ballots is in the stored ranking, the results email and the booking | `tests/date-picking-organizer.test.ts:393` |
| Answers that keep landing during the close leave the cycle open; the next run closes it with all of them | `tests/date-picking-organizer.test.ts:421` |
| Results email to Robert with top five, counts, who cannot come, who did not answer; booked at 6:30 pm in the saved place; booking email queued | `tests/date-picking-organizer.test.ts:276`, `:326`; real Firestore `tests/date-picking-organizer.emulator.test.ts:78` |
| Nothing booked without answers, a day, a time or an organizer | `tests/date-picking-organizer.test.ts:339`, `:351`, `:360`, `:369` |
| One month that cannot close does not stop a later one | `tests/date-picking-organizer.test.ts:377` |
| The old automation switch is ignored | `tests/date-picking-organizer.test.ts:443` |

## Queue markers, in detail

- One email per cycle, kind and address: each queue row ID is derived from the three and created only if absent (`datePickingQueueId`, `lib/date-picking-organizer.ts:93`). The results email has one ID per cycle (`:96`).
- Each step finishes once: `invites_queued_at` (`:195`), `reminder_queued_at` (`:370`), `booking_emails_queued_at` (`:554`). An invitation run interrupted before its marker is finished by the next tick; the rows already queued are skipped by their IDs (`:276`).
- Close and book in one transaction, guarded by `results_queued_at` (`:530`) and by the ballot revision the ranking was read at (`:532`).
