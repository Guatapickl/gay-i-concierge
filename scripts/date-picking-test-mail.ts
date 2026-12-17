/**
 * Prove every date picking email path with TEST INBOXES ONLY, before the
 * organizer side is live.
 *
 * How: the real scheduler code (`runDatePicking` in
 * lib/date-picking-organizer.ts) runs a whole month against an IN-MEMORY
 * database whose only accounts are the test inboxes: a meeting is scheduled, the
 * cycle opens and invites, one test member saves, the meeting-end reminder goes
 * to members who have not, the organizer saves, voting closes, the top day is
 * booked and the results and booking emails are queued. The rows that run
 * produced are then copied, unchanged apart from their IDs, into the live
 * `email_reminders` queue, where the deployed ten-minute sender delivers them.
 *
 * Safeguards, all structural:
 *   - The simulation never touches the live database: it runs on
 *     tests/_memoryFirestore.ts and a fake account list. The live project is
 *     only read for the account check and written only for the queue rows.
 *   - Every address is checked against every Firebase Auth account (disabled
 *     ones included). If one belongs to an account, nothing is queued.
 *   - Live row IDs are `test-inbox-date-picking-<batch>-<simulated row ID>`
 *     and are created only if absent, so a rerun sends nothing twice and no ID
 *     can be one the real January cycle will use. `poll_id` is replaced by a
 *     test-only cycle ID and `event_id` / `recipient_user_id` are cleared, so
 *     nothing on the live site links these rows to a calendar or meeting.
 *
 * Dry run (default) queues nothing and prints the rows it would queue:
 *   GOOGLE_APPLICATION_CREDENTIALS=<service account> npm run dates:test-mail -- --project gayiclub \
 *     --organizer inbox@example.com --saver sink@example.com --silent sink+2@example.com [--out dir]
 * Real run: add --apply. Check what the sender did: add --status instead.
 * Read-only plan against the live meetings and cycles (writes nothing): --live-plan
 */
/* eslint-disable no-console -- command line report */
export {}; // a module, so its top-level names stay out of the other scripts' scope
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { MeetingPoll } from '@/types/supabase';

const args = process.argv.slice(2);
const flag = (name: string) => { const i = args.indexOf(`--${name}`); return i === -1 ? undefined : args[i + 1]; };
const apply = args.includes('--apply');
const status = args.includes('--status');
const livePlan = args.includes('--live-plan');
const project = flag('project') ?? process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
const batch = flag('batch') ?? '1';
const out = flag('out');
const organizer = flag('organizer')?.trim().toLowerCase();
const saver = flag('saver')?.trim().toLowerCase();
const silent = flag('silent')?.trim().toLowerCase();
const EMAIL = /^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/;
const usage = 'usage: date-picking-test-mail --project <id> (--live-plan | --organizer <addr> --saver <addr> --silent <addr> [--batch <label>] [--out <dir>] [--apply | --status])';
if (!project || (apply && status) || !/^[a-z0-9-]+$/.test(batch)) { console.error(usage); process.exit(2); }
if (!livePlan && (![organizer, saver, silent].every(e => e && EMAIL.test(e)) || new Set([organizer, saver, silent]).size !== 3)) { console.error(usage); process.exit(2); }
process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID = project;

/** The scenario's clock: the 13 December meeting at 6:30 pm New York, known in advance. */
const MEETING_AT = '2026-12-13T23:30:00.000Z';
const STEPS = {
  meetingScheduled: new Date('2026-11-30T14:00:00Z'),
  saverSaves: new Date('2026-12-01T12:00:00Z'),
  reminderDue: new Date('2026-12-14T01:30:00Z'),
  organizerSaves: new Date('2026-12-15T12:00:00Z'),
  votingClosed: new Date('2026-12-17T05:00:00Z'),
};
const LOCATION = 'LGBTQ center, 208 W 13th St, room 304';

async function simulate() {
  const { MemoryFirestore } = await import('../tests/_memoryFirestore');
  const { FakeAdminAuth } = await import('../tests/_fakeAdminDb');
  const { runDatePicking } = await import('@/lib/date-picking-organizer');
  const { ballotDocId } = await import('@/lib/poll-ballots');
  const { datePickingOptionId } = await import('@/lib/date-picking-days');
  const memory = new MemoryFirestore({
    'events/test-meeting': { title: 'Gay I Club Meeting', event_datetime: MEETING_AT, location: LOCATION },
    'meeting_automation_config/default': { enabled: false, ownerUid: 'test-organizer', defaultMeetingTime: '18:30', defaultMeetingLocation: LOCATION },
  });
  const auth = new FakeAdminAuth([
    { uid: 'test-organizer', email: organizer, displayName: 'Test organizer' },
    { uid: 'test-saver', email: saver, displayName: 'Test member who saved' },
    { uid: 'test-silent', email: silent, displayName: 'Test member who did not answer' },
  ]);
  type Db = Parameters<typeof runDatePicking>[0];
  type Auth = Parameters<typeof runDatePicking>[1];
  const db = memory as unknown as Db;
  const poll = 'date-picking-2027-01';
  const day = (n: number) => datePickingOptionId(poll, `2027-01-${String(n).padStart(2, '0')}`);
  // Ballots are written in the stored shape directly: savePollBallot would use the live database.
  const save = (uid: string, preferred: number[], unavailable: number[], at: Date) => memory.put(`meeting_poll_ballots/${ballotDocId(poll, uid)}`, {
    poll_id: poll, user_id: uid, preferred_option_ids: preferred.map(day), unavailable_option_ids: unavailable.map(day),
    available_option_ids: [], created_at: at.toISOString(), updated_at: at.toISOString(),
  });
  const log: Record<string, unknown>[] = [];
  const tick = async (label: string, at: Date) => { const result = await runDatePicking(db, auth as unknown as Auth, at); log.push({ step: label, at: at.toISOString(), result }); if (result.errors.length) throw new Error(`${label}: ${JSON.stringify(result.errors)}`); };
  await tick('preceding meeting scheduled', STEPS.meetingScheduled);
  save('test-saver', [8, 20], [22], STEPS.saverSaves);
  await tick('scheduled meeting end', STEPS.reminderDue);
  save('test-organizer', [20], [8], STEPS.organizerSaves);
  await tick('voting closed', STEPS.votingClosed);
  const rows = memory.paths('email_reminders').map((path): Record<string, unknown> & { id: string } => ({ ...memory.get(path)!, id: path.split('/')[1] })).filter(row => row.poll_id === poll);
  return { rows, log, poll: memory.get(`meeting_polls/${poll}`), event: memory.paths('events').map(p => memory.get(p)).filter(event => event?.source_poll_id === poll) };
}

async function main() {
  const { adminAuth, adminDb } = await import('@/lib/firebase/admin');
  const { adminRowOf } = await import('@/lib/firebase/adminDb');
  const db = adminDb();

  if (livePlan) {
    // Read-only: what the scheduler would decide now, from the live meetings, cycles and holds.
    const { planAutomaticStarts } = await import('@/lib/date-picking-organizer');
    const { isScheduledMeeting, resolveDatePickingDeadline } = await import('@/lib/date-picking-days');
    const { followingMonth } = await import('@/lib/meeting-workflow-dates');
    const { newYorkDate } = await import('@/lib/poll-scheduling');
    const now = new Date();
    const [events, cycles, holds] = await Promise.all([db.collection('events').get(), db.collection('meeting_polls').where('kind', '==', 'date_picking').get(), db.collection('date_picking_controls').get()]);
    const rows = events.docs.map(d => adminRowOf<{ id: string; event_datetime: string; status?: string; source_poll_id?: string }>(d));
    const anchors = new Map(cycles.docs.map(d => [d.get('target_month'), adminRowOf<MeetingPoll>(d)]));
    const plan = planAutomaticStarts({ events: rows, cycleMonths: new Set(cycles.docs.map(d => String(d.data().target_month))), heldMonths: new Set(holds.docs.filter(d => d.data().held === true).map(d => d.id)), now });
    const config = (await db.collection('meeting_automation_config').doc('default').get()).data() || {};
    console.log(JSON.stringify({
      mode: 'live-plan (read-only)', project, checkedAt: now.toISOString(),
      meetings: rows.filter(isScheduledMeeting).map(meeting => {
        const month = followingMonth(newYorkDate(meeting.event_datetime));
        const cycle = anchors.get(month);
        const deadline = cycle?.status === 'closed'
          ? { eventId: cycle.deadline_event_id, closesAt: cycle.closes_at, reminderAt: cycle.reminder_due_at }
          : resolveDatePickingDeadline(rows, month, cycle ?? {});
        return { id: meeting.id, start: meeting.event_datetime, reminderDue: deadline.reminderAt, votingCutoff: deadline.closesAt, deadlineEventId: deadline.eventId };
      }).sort((a, b) => a.start.localeCompare(b.start)),
      dateCycles: cycles.docs.map(d => d.id), holds: holds.docs.map(d => ({ month: d.id, held: d.data().held === true })),
      wouldStartNow: plan.start, skipped: plan.skipped,
      configForBooking: { ownerUidSet: typeof config.ownerUid === 'string' && !!config.ownerUid, defaultMeetingTime: config.defaultMeetingTime ?? null, defaultMeetingLocationSet: typeof config.defaultMeetingLocation === 'string' && !!config.defaultMeetingLocation, oldAutomationEnabled: config.enabled ?? null },
    }, null, 2));
    return;
  }

  const recipients = [organizer!, saver!, silent!];
  const liveId = (id: string) => `test-inbox-date-picking-${batch}-${id}`;
  const testPoll = `test-inbox-date-picking-2027-01-${batch}`;
  const { rows, log, poll, event } = await simulate();
  const summary = rows.map(r => ({ liveId: liveId(r.id), kind: r.kind, to: r.recipient_email, subject: r.subject }));

  if (status) {
    const current = await Promise.all(rows.map(async r => {
      const snap = await db.collection('email_reminders').doc(liveId(r.id)).get();
      const data = snap.data();
      return { liveId: snap.id, exists: snap.exists, kind: data?.kind, to: data?.recipient_email, subject: data?.subject, status: data?.status, attempts: data?.attempts ?? 0, error: data?.error ?? null, queuedAt: data?.created_at?.toDate?.().toISOString() ?? null, sentAt: data?.sent_at?.toDate?.().toISOString() ?? null };
    }));
    console.log(JSON.stringify({ mode: 'status', project, checkedAt: new Date().toISOString(), rows: current }, null, 2));
    return;
  }

  // A member address is never a test inbox. Compare against every account, including disabled ones.
  const accountEmails = new Set<string>();
  let accounts = 0;
  let pageToken: string | undefined;
  do {
    const page = await adminAuth().listUsers(1000, pageToken);
    for (const user of page.users) { accounts += 1; if (user.email) accountEmails.add(user.email.trim().toLowerCase()); }
    pageToken = page.pageToken;
  } while (pageToken);
  const memberAddresses = recipients.filter(e => accountEmails.has(e));
  const strayRows = rows.filter(r => !recipients.includes(String(r.recipient_email)));
  const report = { mode: apply ? 'apply' : 'dry-run', project, batch, recipients, accountsChecked: accounts, recipientsThatAreAccounts: memberAddresses.length, simulatedRows: rows.length, rowsToNonTestAddresses: strayRows.length, simulation: log, simulatedCycle: poll, simulatedBooking: event, rows: summary };
  if (out) {
    mkdirSync(out, { recursive: true });
    for (const r of rows) {
      writeFileSync(join(out, `${r.kind}-${String(r.recipient_email).replace(/[^a-z0-9]+/gi, '_')}.html`), String(r.body_html));
      writeFileSync(join(out, `${r.kind}-${String(r.recipient_email).replace(/[^a-z0-9]+/gi, '_')}.txt`), String(r.body_text));
    }
  }
  if (memberAddresses.length || strayRows.length) {
    console.error(JSON.stringify({ ...report, refused: 'An address belongs to a club account, or the simulation produced a row for a non-test address. Nothing was queued.' }, null, 2));
    process.exit(1);
  }
  if (!apply) { console.log(JSON.stringify({ ...report, note: 'Dry run: nothing was queued. Add --apply to send.' }, null, 2)); return; }

  const now = new Date();
  let queued = 0;
  for (const r of rows) {
    const ref = db.collection('email_reminders').doc(liveId(r.id));
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- the simulated ID and timestamps are replaced
    const { id, send_at, created_at, sent_at, ...rest } = r;
    const created = await db.runTransaction(async tx => {
      if ((await tx.get(ref)).exists) return false;
      tx.create(ref, { ...rest, poll_id: testPoll, event_id: null, recipient_user_id: null, test_inbox: true, simulated_row_id: id, send_at: now, sent_at: null, created_at: now, status: 'pending', error: null, attempts: 0 });
      return true;
    });
    if (created) queued += 1;
  }
  console.log(JSON.stringify({ ...report, queued, queuedAt: now.toISOString() }, null, 2));
}

main().then(() => process.exit(0), error => { console.error(error); process.exit(1); });
