# Gay I Club voting schedule release and verification

**Live on gayiclub.com, December 17, 2026.** February voting remains open through Tuesday, January 12, 2027 in New York. The reminder becomes due Saturday, January 9 at 8:30 PM EST. Voting closes Wednesday, January 13 at 12:00 AM EST.

For future votes the scheduled meeting in the previous New York month sets both dates. The reminder uses the recorded end or two hours after the start. Voting stays open through the third local day after the meeting. Actual delivery follows the five-minute scheduling and ten-minute mail cycles. A schedule change can move both dates.

**No early send, result or booking.** The three ballots, all 28 dates and all 24 mail records were unchanged. The normal scheduler updated February once. The normal sender attempted zero messages. No production job was invoked by hand.

Task `5f556905-3b38-409f-bdd9-e73d3b98fa9a`. All log times below are UTC on December 17, 2026.

## February before and after

The open poll `meeting_polls/date-picking-2027-02` came from the January 9 meeting. Firestore had its start at `2027-01-09T23:30:00.000Z` and no end. I used the established two-hour fallback (`docs/launch/date-picking-organizer-2026-11-27.md:53`). January 10, 11 and 12 are the three full voting days after that meeting.

| Stored field or observation | Before deployment | After normal scheduling |
|---|---|---|
| Poll status | open | open |
| Deadline meeting | unset | same January meeting as the source |
| Reminder due | unset | `2027-01-10T01:30:00.000Z` |
| Exclusive cutoff | unset | `2027-01-13T05:00:00.000Z` |
| Ballot revision | 3 | 4 |
| Saved ballots / date options / room lead | 3 / 28 / 7 days | 3 / 28 / 7 days |
| Initial invitations | 12 sent, 1 failed | 12 sent, 1 failed |
| Legacy reminders | 10 sent, 1 failed | 10 sent, 1 failed |
| New reminder rows / results / bookings | 0 / 0 / 0 | 0 / 0 / 0 |

The original invitation marker remained `2026-12-14T05:03:04.375Z`. The Dec 17 reminder marker remained `15:03:04.367Z` and the last recorded February send remained `15:11:09.727Z`. The two failed mail records predated this release. I did not retry either.

The audience read returned 14 distinct addresses after excluding disabled accounts and opt-outs. Removing saved voters left 11 potential reminders. Using the reviewed queue function with the poll, `date_picking_meeting_end` and each remaining address produced 11 distinct keys and zero matches among existing rows. The new completion marker was absent. The December receipts use `date_picking_reminder`. Eligibility is evaluated again at meeting end and at delivery, so the final count can change.

I compared SHA-256 fingerprints of sorted Firestore document IDs and contents, including ballot selections and complete mail rows. These digests matched before and after deployment, after the first reconciliation and on repeat reads.

| Unchanged records | SHA-256 |
|---|---|
| Ballots | `bc483bccce53db4260d1c77bd6118be67b9c253fd3142cd25e9bf41214e42c68` |
| Mail | `b6a7a5d32f6e12c8cd8fc605558805144ed0f7e5aeec4c7f5cbf7b234b65fe25` |
| Options | `d08f94d4ce4b24c9856530d6a1e3b357c2fdc9f21586b77dc58828f3c22eac72` |
| Events | `fbc0e65e082caceea67e1571c07882057fb2a9e54578efdec6a68f34559ba48e` |
| Other date-picking polls | `b889abd61838b2827e8d57ad24ac398cc33bbf3fd3bcf0beb750f97355ddb914` |
| Organizer holds | `44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a` |

## Live readback

I resumed `pollResultsTick` at 16:07:24. The first scheduled call updated February at 16:12:00.941. The read at 16:12:27 confirmed the new times, matching source and deadline meeting, no new mail rows, no pending or sending messages and no results or booking. I resumed `remindersTick` at 16:12:33.

All four requests below reached `gayiclub-web-build-2026-12-17-001` with HTTP 200. Cloud Logging showed zero starts, recovered invitations, reminders queued, closures, bookings, booking emails and errors on each voting run.

| Time | Scheduled function | Request insert ID | Function result insert ID |
|---|---|---|---|
| 16:12:00 | pollResultsTick | `6b2409d200049c60dcea3ca8` | `6b2409d20004b2e12387acb7` |
| 16:17:04 | pollResultsTick | `6b240b010001b20d2bd64347` | `6b240b010001cf50a6eb7082` |
| 16:22:03 | remindersTick | `6b240c2b0004edf85f3f7ee4` | `6b240c2b000530f9ec39482c` |
| 16:22:04 | pollResultsTick | `6b240c2d000350142dea546a` | `6b240c2d0003796c724c6b5a` |

The sender logged `{"ok":true,"attempted":0,"sent":0,"failed":0}`. At 16:22:15 both jobs were ENABLED in `America/New_York` on their original five- and ten-minute intervals. Resuming shifted their next run times. App Hosting and Cloud Run still showed 100% on the new build. The previous build was READY.

The 16:17:35 and 16:22:26 reads showed the same revision 4 and update time. Comparing the final Firestore documents at 16:22:40 with the private copy showed only six changed poll fields, `closes_at`, `deadline_event_id`, `reminder_due_at`, `reminder_needs_sync` (false), `updated_at` and `ballot_revision`. All ballot, option and mail documents were equal. I removed both private copies after comparison.

From the isolated export, `npm run dates:test-mail -- --project gayiclub --live-plan` printed `"mode": "live-plan (read-only)"`, `"wouldStartNow": []`, `"reminderDue": "2027-01-10T01:30:00.000Z"` and `"votingCutoff": "2027-01-13T05:00:00.000Z"` at 16:22:27. The live-plan command calculates the expected times. The separate Firestore reads verified the stored values.

I used the live calendar and organizer data in an isolated local render with a simulated signed-in viewer and no saved answer. The temporary check `npm run test:unit -- display.test.tsx --no-cache` passed after reconciliation. The member page displayed `Open until Jan 13, 2027, 12:00 AM EST`. The organizer page also showed `Reminder due Jan 9, 2027, 8:30 PM EST.` HTML and plain-text previews agreed on the cutoff. I did not sign in as a member, submit a ballot, change an account, send mail or test future inbox delivery.

## Release checks

Nexus listed dependency `3ace6216-6da0-4869-a7ed-6348cd4f2f6b` as completed. Its closing commit `d2bc2a98499854fc72a70e3cd0757f30b7643f07` has the same tree as `8ddb797`. The automated Praxis review `mxrqois1-8` was deferred for quota. I used the independent review process documented in `docs/launch/reminder-editor-and-rsvp-time-release-2026-11-30.md:47`.

Before deployment, a separate reviewer (`/root/independent_qa`) returned **PASS** for production commit `21962d38e37532ff8a722d707e109002fb1e2eb4` plus the change from `0d4fbd437486` to `d2bc2a9`. The reviewer checked all 24 changed files and their callers, ran 179 focused tests in two time zones, and independently exercised 16,434 calendar and lead-time combinations. Four simultaneous scheduler runs in the February simulation produced one notice per eligible nonvoter. Closure and booking occurred once at cutoff.

The reviewer flagged a recovery path for an inconsistent open vote already linked to a booking. I checked for a linked event, an event sourced from the poll, a result document and result or booking markers before rollout. None existed. A late recovery of the initial invitations can leave the organizer page showing a due time even when the scheduler suppresses that reminder. February's invitations were already queued December 14. Neither case applied.

I downloaded the archive serving 100% of traffic and ran `python3 verify-serving.py 21962d38e37532ff8a722d707e109002fb1e2eb4 pre` from a private copy of the prior release tools. All 256 files matched Git, including 223 site files. The SHA-256 of the rollback archive was `889bf94d847309cf1029852be0fda1393f5d6659fb731b448780c9e6728046d3`.

I overlaid the 24 reviewed files onto that Git baseline in a clean test export. Each file had the same starting bytes at both baselines. After `npm ci --no-fund --no-audit --prefer-offline`, `firebase emulators:exec --project demo-gayiclub --only auth,firestore 'RUN_FIREBASE_RULES_TESTS=1 npm run test:unit -- --no-cache --no-file-parallelism'` printed `73 passed (73)` files and `556 passed (556)` tests. The unreleased Hub change and its eight tests belong to the newer checkout. The clean build of the upload passed `./node_modules/.bin/tsc --noEmit --incremental false` and `npm run build` with `Compiled successfully` and `49/49` static pages.

At 15:58:05 UTC the old scheduler logged zero starts, reminders, closures, bookings and errors. The sender logged zero attempts at 16:01:01 UTC. I paused `remindersTick` at 16:01:18 UTC and `pollResultsTick` at 16:01:19 UTC after both requests finished. The drained read at 16:01:22 UTC matched the initial read at 15:58:26 UTC. I saved the February poll, options, ballots and mail privately with owner-only permissions and verified the snapshot by reading it back and comparing its SHA-256.

## What reached gayiclub.com

I used `firebase deploy --only apphosting --project gayiclub --non-interactive --force` from the clean export. The CLI printed `Rollout for backend gayiclub-web complete!` and exited 0. Cloud Build `99cfd5bb-dd81-49f6-a7dc-46dbc4d4041f` succeeded. No functions, rules, indexes, secrets or other backends were deployed.

The App Hosting read at 16:07:06 UTC showed `build-2026-12-17-001` READY, rollout SUCCEEDED, 100% traffic. Cloud Run also reported 100% on `gayiclub-web-build-2026-12-17-001`. Host, ownership and certificate were active. The image digest was `sha256:338149b2e460a31b04ac41a2082b91ef39b73851a212d24f3b9d58cdce7058a0`.

The upload and the download named by the serving build had SHA-256 `aa2ab60f87830f0a3e1aa1ad3227d0d9349ef5d58ac9bc9c7325edc597d861e2`. I checked the full path set and contents. Of the 256 files, 246 were unchanged and 10 matched the reviewed Git versions. No new files, local environment files, credential files, Hub changes or robot prompt were included.

| Reviewed files in the release | Paths |
|---|---|
| Views and schedule | `app/dates/manage/page.tsx`, `lib/date-picking-client.ts`, `lib/date-picking-days.ts` |
| Scheduler and reconciliation | `lib/date-picking-organizer.ts`, `lib/date-picking.ts` |
| Mail and eligibility | `lib/emailTemplates.ts`, `lib/meetingReminders.ts`, `lib/reminders.ts` |
| Stored fields | `lib/firebase/fields.ts`, `types/supabase.ts` |

Cloud Run logged the following signed-out GET requests on the new revision with query `release_check=vote-5f556905-live`.

| UTC on Dec 17 | Path | HTTP | Log insert ID |
|---|---|---|---|
| 16:07:12 | `/` | 200 | `6b2408b2000c02ec66ddcedc` |
| 16:07:14 | `/dates/2027-02` | 307 | `6b2408b2000eb64f6ca3a4e7` |
| 16:07:15 | `/dates/manage` | 307 | `6b2408b3000191d83a854ce3` |
| 16:07:15 | `/api/dates/organizer` | 401 | `6b2408b30004b0a2619ca0bf` |

The first two static URLs used local compilation hashes and returned 404. I verified the production image manifest and application layer by digest, then used the actual filenames from that layer. All five asset GETs returned 200 and matched the image byte for byte. They included the member page `page-9a59b7ecf123a14c.js` (27,866 bytes), the organizer page `page-802e38616fe8796c.js` (4,985 bytes), the results page and two shared chunks. The organizer bundle included the meeting-end reminder and three-day text.

## How to roll back

1. Pause `remindersTick` and `pollResultsTick` in Cloud Scheduler in `us-east4`. Confirm both are paused and the last running requests have finished. Check the poll, receipts and pending work again. Keep any new meeting-end work and obsolete retries isolated from the old worker.
2. In Firebase App Hosting for `gayiclub`, backend `gayiclub-web`, roll out the existing READY build `build-2026-11-30-003`. Confirm 100% App Hosting and Cloud Run traffic there and repeat the site and queue reads. The prior sender does not understand `date_picking_meeting_end`.
3. Preserve current ballots, options, receipts and completion markers. Do not restore the database snapshot, clear sent markers or replay notices. The prior app resolved February to a pending deadline and its scheduler could overwrite the new dates. Leave scheduling paused until the three-day cutoff is protected by a reviewed fix. Resume delivery only once queued work is safe for the serving version, then verify normal runs and recheck February.

Rollback was available and was not exercised.
