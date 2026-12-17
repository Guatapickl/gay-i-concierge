import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Auth } from 'firebase-admin/auth';
import type { Firestore } from 'firebase-admin/firestore';
import { MemoryFirestore } from './_memoryFirestore';
import { FakeAdminAuth, type FakeAuthUser } from './_fakeAdminDb';

const mocks = vi.hoisted(() => ({ db: null as unknown }));
vi.mock('@/lib/firebase/admin', () => ({ adminDb: () => mocks.db }));
import { savePollBallot } from '@/lib/poll-ballots';
import { DATE_PICKING_INVITE_KIND, datePickingInviteQueueId } from '@/lib/date-picking';
import { datePickingOptionId, monthDays } from '@/lib/date-picking-days';
import {
  BOOKED_MEETING_TITLE, DATE_PICKING_BOOKED_KIND, DATE_PICKING_REMINDER_KIND, DATE_PICKING_RESULTS_KIND,
  datePickingQueueId, datePickingResultsQueueId, planAutomaticStarts, reminderDueAt, runDatePicking,
  sendDatePickingNow, setDatePickingHold,
} from '@/lib/date-picking-organizer';
import { pollEventId } from '@/lib/poll-outcomes';
import { adminToIso } from '@/lib/firebase/adminDb';

// The first meeting opens voting and sets both dates. The second cannot displace it.
const MEETING = { id: 'test-meeting', event_datetime: '2026-12-10T23:30:00.000Z', title: 'Gay I Club Meeting', location: 'Test room' };
const MONTH = '2027-01';
const POLL = 'date-picking-2027-01';
const beforeFirstTick = new Date('2026-11-30T13:55:00Z');
const firstTick = new Date('2026-11-30T14:00:00Z');
const day = (n: number) => datePickingOptionId(POLL, `${MONTH}-${String(n).padStart(2, '0')}`);

const ORGANIZER = 'robert';
const users: FakeAuthUser[] = [
  { uid: ORGANIZER, email: 'organizer@example.test', displayName: 'Robert' },
  { uid: 'ana', email: 'ana@example.test', displayName: 'Ana' },
  { uid: 'ben', email: 'Ben@Example.test' },
  { uid: 'cy', email: 'cy@example.test', displayName: 'Cy' },
  { uid: 'dee', email: 'dee@example.test', displayName: 'Dee' },
  { uid: 'gone', email: 'gone@example.test', disabled: true },
  { uid: 'nomail' },
];

let memory: MemoryFirestore;
let db: Firestore;
let auth: Auth;
let fakeAuth: FakeAdminAuth;

function rows(kind: string) {
  return memory.paths('email_reminders').map(p => memory.get(p)!).filter(r => r.kind === kind);
}
async function save(uid: string, preferred: number[], unavailable: number[], at = new Date('2026-12-01T12:00:00Z')) {
  await savePollBallot(POLL, uid, { preferredOptionIds: preferred.map(day), unavailableOptionIds: unavailable.map(day) }, at);
}

beforeEach(() => {
  memory = new MemoryFirestore({
    [`events/${MEETING.id}`]: { ...MEETING },
    'events/next-meeting': { event_datetime: '2026-12-13T23:30:00Z' },
    'meeting_automation_config/default': { enabled: false, ownerUid: ORGANIZER, defaultMeetingTime: '18:30', defaultMeetingLocation: 'Test room' },
    // Dee unsubscribed from club email.
    'alerts_subscribers/dee': { email: 'dee@example.test', email_opt_in: false },
    // Ben has a profile name, which wins over the sign-in name.
    'user_profiles/ben': { full_name: 'Ben Profile' },
  });
  db = memory as unknown as Firestore;
  mocks.db = memory;
  fakeAuth = new FakeAdminAuth(users.map(u => ({ ...u })));
  auth = fakeAuth as unknown as Auth;
});

describe('the automatic start (D1)', () => {
  it('does nothing until a meeting date is established', async () => {
    memory = new MemoryFirestore();
    db = memory as unknown as Firestore;
    mocks.db = memory;
    const result = await runDatePicking(db, auth, beforeFirstTick);
    expect(result.errors).toEqual([]);
    expect(result.started).toEqual([]);
    expect(memory.paths('meeting_polls')).toEqual([]);
    expect(memory.paths('email_reminders')).toEqual([]);
  });

  it('refuses to create a cycle at or after the actual voting cutoff', async () => {

    for (const at of ['2026-12-14T05:00:00Z', '2026-12-14T05:00:00.001Z']) {
      await expect(sendDatePickingNow(db, auth, MONTH, ORGANIZER, new Date(at))).rejects.toMatchObject({ status: 409 });
    }
    expect(memory.paths('meeting_polls')).toEqual([]);
    expect(memory.paths('meeting_poll_options')).toEqual([]);
    expect(memory.paths('email_reminders')).toEqual([]);
  });

  it.each([
    ['2027-03-14T22:30:00Z', '2027-04', '2027-03-18T04:00:00.000Z'],
    ['2027-11-07T23:30:00Z', '2027-12', '2027-11-11T05:00:00.000Z'],
  ])('accepts a ballot until midnight after the third day after %s', async (meetingTime, month, cutoff) => {
    memory.put(`events/${MEETING.id}`, { ...MEETING, event_datetime: meetingTime });
    memory.put('events/next-meeting', { event_datetime: meetingTime.slice(0, 7) + '-20T17:00:00Z' });
    const result = await runDatePicking(db, auth, firstTick);
    expect(result.errors).toEqual([]);
    expect(result.started).toEqual([{ month, created: true, invitesQueued: 4 }]);
    const pollId = `date-picking-${month}`;
    const pollPath = `meeting_polls/${pollId}`;
    expect(adminToIso(memory.get(pollPath)!.closes_at)).toBe(cutoff);
    const ballot = { preferredOptionIds: [datePickingOptionId(pollId, `${month}-15`)], unavailableOptionIds: [] };
    await savePollBallot(pollId, 'ana', ballot, new Date(Date.parse(cutoff) - 1));
    const ballotPaths = memory.paths('meeting_poll_ballots');
    expect(ballotPaths).toHaveLength(1);
    for (const time of [Date.parse(cutoff), Date.parse(cutoff) + 1]) {
      await expect(savePollBallot(pollId, 'ben', ballot, new Date(time))).rejects.toMatchObject({ status: 409 });
    }
    expect(memory.paths('meeting_poll_ballots')).toEqual(ballotPaths);
    expect(memory.get(pollPath)!.ballot_revision).toBe(1);
  });

  it('opens exactly one cycle for the following month and queues one invitation per recipient', async () => {
    const result = await runDatePicking(db, auth, firstTick);
    expect(result.errors).toEqual([]);
    expect(result.started).toEqual([{ month: MONTH, created: true, invitesQueued: 4 }]);
    expect(memory.paths('meeting_polls')).toEqual([`meeting_polls/${POLL}`]);
    const poll = memory.get(`meeting_polls/${POLL}`)!;
    expect(poll).toMatchObject({ kind: 'date_picking', target_month: MONTH, status: 'open', started_by: 'automatic', source_event_id: MEETING.id, invites_count: 4 });
    expect(adminToIso(poll.closes_at)).toBe('2026-12-14T05:00:00.000Z');
    expect(memory.paths('meeting_poll_options')).toHaveLength(monthDays(MONTH).length);
    // Everyone with an email address and a working sign-in, Robert included (D3), minus Dee who unsubscribed.
    const invites = rows(DATE_PICKING_INVITE_KIND);
    expect(invites.map(r => r.recipient_email).sort()).toEqual(['ana@example.test', 'ben@example.test', 'cy@example.test', 'organizer@example.test']);
    expect(invites.every(r => r.poll_id === POLL && r.status === 'pending' && r.subject === 'Pick your January dates')).toBe(true);
    expect(invites[0].body_text).toMatch(/Monday, December 14.*12:00\sAM EST/);
    expect(memory.get(`email_reminders/${datePickingInviteQueueId(POLL, 'ana@example.test')}`)).toBeDefined();
  });

  it('creates nothing more when the scheduler runs again, even after a new member joins', async () => {
    await runDatePicking(db, auth, firstTick);
    const pollBefore = memory.get(`meeting_polls/${POLL}`);
    const queueBefore = memory.paths('email_reminders');
    fakeAuth.users.push({ uid: 'newcomer', email: 'newcomer@example.test' });
    for (const minutes of [5, 10, 60]) {
      const again = await runDatePicking(db, auth, new Date(firstTick.getTime() + minutes * 60_000));
      expect(again.errors).toEqual([]);
      expect(again.started).toEqual([]);
      expect(again.resumedInvites).toBe(0);
    }
    expect(memory.paths('meeting_polls')).toEqual([`meeting_polls/${POLL}`]);
    expect(memory.get(`meeting_polls/${POLL}`)).toEqual(pollBefore);
    expect(memory.paths('email_reminders')).toEqual(queueBefore);
  });

  it('does not backfill a meeting moved to yesterday between discovery and opening', async () => {
    const now = new Date('2026-12-10T15:00:00Z');
    memory.afterReads = async () => {
      memory.afterReads = null;
      memory.put('events/' + MEETING.id, { ...MEETING, event_datetime: '2026-12-09T23:30:00Z' });
    };
    const result = await runDatePicking(db, auth, now);
    expect(result.started).toEqual([]);
    expect(memory.paths('meeting_polls')).toEqual([]);
    expect(memory.paths('email_reminders')).toEqual([]);
  });

  it('fires once when two scheduler runs overlap', async () => {
    const [a, b] = await Promise.all([runDatePicking(db, auth, firstTick), runDatePicking(db, auth, firstTick)]);
    expect([...a.started, ...b.started].filter(s => s.created)).toHaveLength(1);
    expect(memory.paths('meeting_polls')).toHaveLength(1);
    expect(rows(DATE_PICKING_INVITE_KIND)).toHaveLength(4);
  });

  it('finishes an interrupted invitation run without sending anyone a second copy', async () => {
    await runDatePicking(db, auth, firstTick);
    // Simulate a crash after two rows: remove two rows and the marker.
    const invites = memory.paths('email_reminders');
    const poll = memory.get(`meeting_polls/${POLL}`)!;
    memory.put(`meeting_polls/${POLL}`, { ...poll, invites_queued_at: null });
    const rest = new Map(invites.slice(0, 2).map(p => [p, memory.get(p)!]));
    const fresh = new MemoryFirestore(Object.fromEntries([
      ...memory.paths('meeting_polls'), ...memory.paths('meeting_poll_options'), ...memory.paths('events'),
      'meeting_automation_config/default', 'alerts_subscribers/dee',
    ].map(p => [p, memory.get(p)!]).concat([...rest])));
    memory = fresh; db = fresh as unknown as Firestore; mocks.db = fresh;
    const result = await runDatePicking(db, auth, new Date(firstTick.getTime() + 300_000));
    expect(result.resumedInvites).toBe(2);
    expect(rows(DATE_PICKING_INVITE_KIND)).toHaveLength(4);
    expect(memory.get(`meeting_polls/${POLL}`)!.invites_queued_at).toBeTruthy();
  });

  it('skips the already-booked January and opens February from the January meeting', () => {
    const plan = planAutomaticStarts({ events: [MEETING, { id: 'jan', event_datetime: '2027-01-20T23:30:00.000Z' }], cycleMonths: new Set(), heldMonths: new Set(), now: firstTick });
    expect(plan.start).toEqual([{ month: '2027-02', sourceEventId: 'jan' }]);
    expect(plan.skipped).toEqual([{ month: MONTH, eventId: MEETING.id, reason: 'meeting_already_booked' }]);
  });

  it('does not replay starts for historical meetings, including an unstarted current month', () => {
    const plan = planAutomaticStarts({ events: [{ id: 'sep', event_datetime: '2026-09-13T22:30:00.000Z' }, { id: 'oct', event_datetime: '2026-10-18T22:30:00.000Z' }], cycleMonths: new Set(), heldMonths: new Set(), now: new Date('2026-11-27T12:00:00Z') });
    expect(plan).toEqual({ start: [], skipped: [
      { month: '2026-10', eventId: 'sep', reason: 'past_month' },
      { month: '2026-11', eventId: 'oct', reason: 'too_late' },
    ] });
  });

  it('with the live meetings as of November 27, January opens ahead of the upcoming meeting and a missed historical start is not replayed', () => {
    const live = [
      { id: 'sep', event_datetime: '2026-09-13T22:30:00.000Z' }, { id: 'oct', event_datetime: '2026-10-18T22:30:00.000Z' },
      { id: 'nov', event_datetime: '2026-11-15T23:30:00.000Z' }, { id: 'dec', event_datetime: '2026-12-13T23:30:00.000Z' },
    ];
    for (const time of ['2026-11-27T12:00:00Z', '2026-12-14T01:35:00Z', '2026-12-14T04:59:59.999Z']) {
      const plan = planAutomaticStarts({ events: live, cycleMonths: new Set(), heldMonths: new Set(), now: new Date(time) });
      expect(plan.start).toEqual([{ month: MONTH, sourceEventId: 'dec' }]);
    }
    for (const time of ['2026-12-14T05:00:00Z', '2026-12-14T05:00:00.001Z']) {
      const plan = planAutomaticStarts({ events: live, cycleMonths: new Set(), heldMonths: new Set(), now: new Date(time) });
      expect(plan.start).toHaveLength(0);
      expect(plan.skipped.find(item => item.month === MONTH)?.reason).toBe('too_late');
    }
  });

  it('reconciles an open cycle to its rescheduled opening meeting and preserves ballots and mail', async () => {
    await runDatePicking(db, auth, firstTick);
    await save('ana', [20], []);
    const pollPath = `meeting_polls/${POLL}`;
    const ballotPath = memory.paths('meeting_poll_ballots')[0];
    const ballot = memory.get(ballotPath);
    const queue = memory.paths('email_reminders');
    const original = memory.get(pollPath)!;
    memory.put(pollPath, { ...original, closes_at: '2026-12-08T14:00:00.000Z' });
    memory.put(`events/${MEETING.id}`, { title: MEETING.title, event_datetime: '2026-12-19T02:30:00Z' }); // Friday the 18th in New York.
    const at = new Date('2026-12-02T14:00:00Z');
    const retry = await runDatePicking(db, auth, at);
    expect(retry.errors).toEqual([]);
    expect(retry.started).toEqual([]);
    const corrected = memory.get(pollPath)!;
    expect(corrected.source_event_id).toBe(MEETING.id);
    expect(corrected.deadline_event_id).toBe(MEETING.id);
    expect(corrected.opened_at).toEqual(original.opened_at);
    expect(adminToIso(corrected.closes_at)).toBe('2026-12-22T05:00:00.000Z');
    expect(corrected.invites_queued_at).toEqual(original.invites_queued_at);
    expect(memory.get(ballotPath)).toEqual(ballot);
    expect(memory.paths('email_reminders')).toEqual(queue);
    await runDatePicking(db, auth, at);
    expect(memory.get(pollPath)).toEqual(corrected);
    expect(memory.paths('meeting_poll_ballots')).toEqual([ballotPath]);
    expect(memory.paths('email_reminders')).toEqual(queue);
  });

  it('follows a reschedule at the former deadline and never restarts the terminal cycle', async () => {
    await runDatePicking(db, auth, firstTick);
    const pollPath = `meeting_polls/${POLL}`;
    const cutoff = '2026-12-14T05:00:00.000Z';
    memory.put(`events/${MEETING.id}`, { event_datetime: '2026-12-23T23:30:00Z' });
    expect((await runDatePicking(db, auth, new Date(cutoff))).closes?.closed).toBe(0);
    const result = await runDatePicking(db, auth, new Date('2026-12-27T05:00:00Z'));
    expect(result.errors).toEqual([]);
    expect(result.closes).toMatchObject({ closed: 1, booked: 0 });
    expect(result.started).toEqual([]);
    const terminal = memory.get(pollPath)!;
    expect(terminal.status).toBe('closed');
    expect(adminToIso(terminal.closes_at)).toBe('2026-12-27T05:00:00.000Z');
    const queue = memory.paths('email_reminders');
    memory.put(`events/${MEETING.id}`, { event_datetime: null });
    const oldTrigger = new Date('2026-12-27T05:05:00Z');
    expect((await runDatePicking(db, auth, oldTrigger)).started).toEqual([]);
    expect(await sendDatePickingNow(db, auth, MONTH, ORGANIZER, oldTrigger)).toMatchObject({ created: false, invitesQueued: 0 });
    expect(memory.get(pollPath)).toEqual(terminal);
    expect(memory.paths('email_reminders')).toEqual(queue);
  });

  it('uses the meeting start’s New York date even when its stored end falls the next day', () => {
    const long = { ...MEETING, end_datetime: '2026-12-14T07:00:00.000Z' };
    expect(planAutomaticStarts({ events: [MEETING, { ...long, id: 'overnight', event_datetime: '2026-12-13T23:30:00Z' }], cycleMonths: new Set(), heldMonths: new Set(), now: firstTick }).start).toEqual([{ month: MONTH, sourceEventId: MEETING.id }]);
    expect(planAutomaticStarts({ events: [MEETING, { ...long, id: 'overnight', event_datetime: '2026-12-13T23:30:00Z' }], cycleMonths: new Set(), heldMonths: new Set(), now: new Date('2026-12-14T05:00:00Z') }).start).toEqual([]);
  });
});

describe('Send it now and Hold this month (D1)', () => {
  it('Hold this month prevents the automatic start, and removing the hold lets it start', async () => {
    await setDatePickingHold(db, MONTH, true, ORGANIZER, beforeFirstTick);
    const held = await runDatePicking(db, auth, firstTick);
    expect(held.started).toEqual([]);
    expect(held.skipped).toEqual([{ month: MONTH, eventId: MEETING.id, reason: 'held' }]);
    expect(memory.paths('meeting_polls')).toEqual([]);
    expect(memory.paths('email_reminders')).toEqual([]);
    await setDatePickingHold(db, MONTH, false, ORGANIZER, firstTick);
    const released = await runDatePicking(db, auth, new Date(firstTick.getTime() + 300_000));
    expect(released.started).toEqual([{ month: MONTH, created: true, invitesQueued: 4 }]);
  });

  it('Send it now uses the same three-day extension and a later scheduler run adds nothing', async () => {
    const early = beforeFirstTick;
    const result = await sendDatePickingNow(db, auth, MONTH, ORGANIZER, early);
    expect(result).toMatchObject({ month: MONTH, pollId: POLL, created: true, invitesQueued: 4 });
    expect(memory.get(`meeting_polls/${POLL}`)).toMatchObject({ started_by: 'send_now', created_by: ORGANIZER, source_event_id: MEETING.id });
    expect(result.closesAt).toBe('2026-12-14T05:00:00.000Z');
    const invites = rows(DATE_PICKING_INVITE_KIND);
    expect(invites).toHaveLength(4);
    const after = await runDatePicking(db, auth, firstTick);
    expect(after.started).toEqual([]);
    expect(after.skipped).toEqual([{ month: MONTH, eventId: MEETING.id, reason: 'already_started' }]);
    expect(memory.paths('meeting_polls')).toEqual([`meeting_polls/${POLL}`]);
    expect(rows(DATE_PICKING_INVITE_KIND)).toEqual(invites);
    // Pressing it again sends nothing.
    expect(await sendDatePickingNow(db, auth, MONTH, ORGANIZER, firstTick)).toMatchObject({ created: false, invitesQueued: 0 });
    expect(rows(DATE_PICKING_INVITE_KIND)).toEqual(invites);
  });

  it('Send it now works on a held month: the organizer asked for it explicitly', async () => {
    await setDatePickingHold(db, MONTH, true, ORGANIZER, beforeFirstTick);
    expect(await sendDatePickingNow(db, auth, MONTH, ORGANIZER, beforeFirstTick)).toMatchObject({ created: true });
  });

  it('a hold saved after the scheduler planned its run, but before it created the cycle, still stops it', async () => {
    // The scheduler has read no hold and planned to start January; Robert's hold
    // commits just before the scheduler's creating transaction runs.
    const transaction = memory.runTransaction.bind(memory);
    let holdResponse: unknown = null;
    memory.runTransaction = (async (fn: Parameters<typeof transaction>[0]) => {
      if (holdResponse === null) { holdResponse = 'pending'; holdResponse = await setDatePickingHold(db, MONTH, true, ORGANIZER, firstTick); }
      return transaction(fn);
    }) as typeof memory.runTransaction;
    const result = await runDatePicking(db, auth, firstTick);
    expect(holdResponse).toEqual({ month: MONTH, held: true, alreadyStarted: false });
    expect(result.errors).toEqual([]);
    expect(result.started).toEqual([]);
    expect(result.skipped).toEqual([{ month: MONTH, eventId: MEETING.id, reason: 'held' }]);
    expect(memory.paths('meeting_polls')).toEqual([]);
    expect(memory.paths('meeting_poll_options')).toEqual([]);
    expect(memory.paths('email_reminders')).toEqual([]);
    // Send it now still starts the held month.
    memory.runTransaction = transaction;
    expect(await sendDatePickingNow(db, auth, MONTH, ORGANIZER, firstTick)).toMatchObject({ created: true, held: false, invitesQueued: 4 });
  });

  it('a hold saved after the cycle was created says it already started', async () => {
    await runDatePicking(db, auth, firstTick);
    expect(await setDatePickingHold(db, MONTH, true, ORGANIZER, firstTick)).toEqual({ month: MONTH, held: true, alreadyStarted: true });
  });

  it('Send it now refuses a past month, a month with no possible room notice, or an invalid month', async () => {
    // On November 30 no November day can give the Center the seven days required by D4.
    await expect(sendDatePickingNow(db, auth, '2026-11', ORGANIZER, firstTick)).rejects.toMatchObject({ status: 409 });
    await expect(sendDatePickingNow(db, auth, '2026-10', ORGANIZER, firstTick)).rejects.toMatchObject({ status: 409 });
    await expect(sendDatePickingNow(db, auth, 'January', ORGANIZER, firstTick)).rejects.toMatchObject({ status: 400 });
    expect(memory.paths('meeting_polls')).toEqual([]);
  });
});

describe('the meeting-end reminder', () => {
  it('uses the scheduled end or two elapsed hours after the start', () => {
    expect(reminderDueAt(MEETING.event_datetime)).toBe('2026-12-11T01:30:00.000Z');
    expect(reminderDueAt(MEETING.event_datetime, '2026-12-11T02:45:00Z')).toBe('2026-12-11T02:45:00.000Z');
  });

  it('goes once, only to members with no saved ballot, and never a second time', async () => {
    await runDatePicking(db, auth, firstTick);
    await save('ana', [5], []);
    await save(ORGANIZER, [], [9]);
    expect((await runDatePicking(db, auth, new Date('2026-12-11T01:29:59.999Z'))).reminders).toEqual({ cycles: 0, queued: 0, failures: [] });
    expect(rows(DATE_PICKING_REMINDER_KIND)).toEqual([]);

    const due = await runDatePicking(db, auth, new Date('2026-12-11T01:30:00Z'));
    expect(due.reminders).toEqual({ cycles: 1, queued: 2, failures: [] });
    const reminders = rows(DATE_PICKING_REMINDER_KIND);
    // Ben and Cy have not saved. Ana and Robert have; Dee unsubscribed.
    expect(reminders.map(r => r.recipient_email).sort()).toEqual(['ben@example.test', 'cy@example.test']);
    expect(reminders[0]).toMatchObject({ poll_id: POLL, subject: 'Reminder: pick your January dates', status: 'pending' });
    expect(reminders[0].body_text).toMatch(/Monday, December 14.*12:00\sAM EST/);
    expect(memory.get(`email_reminders/${datePickingQueueId(POLL, DATE_PICKING_REMINDER_KIND, 'cy@example.test')}`)).toBeDefined();

    // Later runs, with Cy still silent and a new member, send no second reminder.
    fakeAuth.users.push({ uid: 'late', email: 'late@example.test' });
    for (const at of ['2026-12-11T01:35:00Z', '2026-12-12T15:00:00Z', '2026-12-13T15:00:00Z']) {
      expect((await runDatePicking(db, auth, new Date(at))).reminders).toEqual({ cycles: 0, queued: 0, failures: [] });
    }
    expect(rows(DATE_PICKING_REMINDER_KIND)).toHaveLength(2);
    expect(memory.get(`meeting_polls/${POLL}`)!.meeting_end_count).toBe(2);
  });

  it('is not sent after voting has closed', async () => {
    await runDatePicking(db, auth, firstTick);
    await runDatePicking(db, auth, new Date('2026-12-14T05:05:00Z'));
    expect(rows(DATE_PICKING_REMINDER_KIND)).toEqual([]);
  });
});

describe('closing, results and the automatic booking (D2, D3, D6)', () => {
  const closed = new Date('2026-12-14T05:00:00Z');


  it('ranks, books the top day at 6:30 pm in the saved place, emails Robert the results and queues the booking email', async () => {
    await runDatePicking(db, auth, firstTick);
    await save(ORGANIZER, [15], [8]);       // Robert: prefers the 15th, cannot make the 8th
    await save('ana', [8, 15, 20], [22]);   // Ana: prefers the 8th, 15th and 20th, cannot make the 22nd
    await save('ben', [8, 22], [15]);       // Ben: prefers the 8th and 22nd, cannot make the 15th
    await save('cy', [8, 20], [29]);        // Cy: prefers the 8th and 20th, cannot make the 29th
    // Dee never answered (and is unsubscribed); everyone else answered.

    const result = await runDatePicking(db, auth, closed);
    expect(result.errors).toEqual([]);
    expect(result.closes).toMatchObject({ closed: 1, booked: 1, bookingEmailsQueued: 4 });

    // The 8th has nobody else unavailable and three preferring it, but Robert cannot make it, so it is dropped (D3).
    // Of the days nobody cannot make, the 20th has the most preferring it (Ana, Cy): it is booked.
    const poll = memory.get(`meeting_polls/${POLL}`)!;
    const eventId = pollEventId(POLL);
    expect(poll).toMatchObject({ status: 'closed', result_status: 'scheduled', event_id: eventId, selected_option_id: day(20) });
    const event = memory.get(`events/${eventId}`)!;
    expect(event).toMatchObject({ title: BOOKED_MEETING_TITLE, location: 'Test room', source_poll_id: POLL });
    // 6:30 pm New York on Wednesday 20 January 2027 (EST, UTC-5).
    expect(adminToIso(event.event_datetime)).toBe('2027-01-20T23:30:00.000Z');

    const report = rows(DATE_PICKING_RESULTS_KIND);
    expect(report).toHaveLength(1);
    expect(report[0]).toMatchObject({ recipient_email: 'organizer@example.test', recipient_user_id: ORGANIZER, poll_id: POLL, event_id: eventId });
    expect(memory.get(`email_reminders/${datePickingResultsQueueId(POLL)}`)).toBeDefined();
    const text = String(report[0].body_text);
    expect(text).toContain('booked automatically: Jan 20, 2027, 6:30 PM EST, Test room');
    expect(text).toContain('Top 5 days');
    expect(text).toContain('4 of 5 members answered.');
    expect(text).toContain('Did not answer: Dee');
    expect(text).toContain('Left out because you marked them unavailable: Friday, January 8');
    expect(text).not.toMatch(/\d\. Friday, January 8:/);
    expect(text).toContain('1. Wednesday, January 20: 4 can come, 2 prefer it, 0 cannot make it');

    const booked = rows(DATE_PICKING_BOOKED_KIND);
    expect(booked.map(r => r.recipient_email).sort()).toEqual(['ana@example.test', 'ben@example.test', 'cy@example.test', 'organizer@example.test']);
    expect(booked[0]).toMatchObject({ event_id: eventId, subject: expect.stringMatching(/^Next meeting: Wednesday, January 20(,| at) 6:30\sPM EST$/) });

    // Booking January establishes the date needed for February. Its own invitations are the only new mail.
    const nextMonth = 'date-picking-2027-02';
    expect(result.started).toContainEqual({ month: '2027-02', created: true, invitesQueued: 4 });
    const february = memory.get(`meeting_polls/${nextMonth}`)!;
    expect(february).toMatchObject({ status: 'open', source_event_id: eventId });
    expect(adminToIso(february.closes_at)).toBe('2027-01-24T05:00:00.000Z');
    expect(rows(DATE_PICKING_INVITE_KIND).filter(row => row.poll_id === nextMonth)).toHaveLength(4);
    const queue = memory.paths('email_reminders');
    for (const at of ['2026-12-14T05:05:00Z', '2026-12-15T05:05:00Z']) {
      const again = await runDatePicking(db, auth, new Date(at));
      expect(again.errors).toEqual([]);
      expect(again.closes).toEqual({ closed: 0, booked: 0, bookingEmailsQueued: 0, failures: [] });
    }
    expect(memory.paths('email_reminders')).toEqual(queue);
    expect(memory.paths('events')).toEqual([`events/${eventId}`, `events/${MEETING.id}`, 'events/next-meeting'].sort());
  });

  it('lists a day someone cannot make after the days everyone can make, naming who', async () => {
    await runDatePicking(db, auth, firstTick);
    await save('ana', [12], monthDays(MONTH).map((_, i) => i + 1).filter(n => n !== 12 && n !== 19));
    await save('ben', [19], [12]);
    await runDatePicking(db, auth, closed);
    const top = memory.get(`date_picking_results/${POLL}`)!.top as { label: string; available: number; preferred: number; unavailable: number; cannotMake: string[] }[];
    // 19th: nobody unavailable, Ben prefers it. 12th: Ben cannot make it, though Ana prefers it.
    expect(top[0]).toEqual({ label: 'Tuesday, January 19', available: 2, preferred: 1, unavailable: 0, cannotMake: [] });
    expect(top[1]).toEqual({ label: 'Tuesday, January 12', available: 1, preferred: 1, unavailable: 1, cannotMake: ['Ben Profile'] });
    expect(top[2]).toMatchObject({ unavailable: 1, cannotMake: ['Ana'] });
    expect(top).toHaveLength(5);
  });

  it('books nothing when nobody answered, and still tells Robert', async () => {
    await runDatePicking(db, auth, firstTick);
    const result = await runDatePicking(db, auth, closed);
    expect(result.closes).toMatchObject({ closed: 1, booked: 0, bookingEmailsQueued: 0 });
    expect(memory.get(`meeting_polls/${POLL}`)).toMatchObject({ status: 'closed', result_status: 'no_answers', event_id: null });
    expect(memory.paths('events')).toEqual(['events/next-meeting', `events/${MEETING.id}`].sort());
    const report = rows(DATE_PICKING_RESULTS_KIND);
    expect(report).toHaveLength(1);
    expect(String(report[0].body_text)).toContain('Nothing was booked. No member saved an answer');
    expect(rows(DATE_PICKING_BOOKED_KIND)).toEqual([]);
  });

  it('books nothing when Robert marked every day unavailable', async () => {
    await runDatePicking(db, auth, firstTick);
    await save(ORGANIZER, [], monthDays(MONTH).map((_, i) => i + 1));
    await save('ana', [3], []);
    await runDatePicking(db, auth, closed);
    expect(memory.get(`meeting_polls/${POLL}`)).toMatchObject({ result_status: 'no_day_left', event_id: null });
    expect(rows(DATE_PICKING_BOOKED_KIND)).toEqual([]);
  });

  it('does not book without a saved meeting time, and says why', async () => {
    memory.put('meeting_automation_config/default', { ownerUid: ORGANIZER, defaultMeetingLocation: 'Test room' });
    await runDatePicking(db, auth, firstTick);
    await save('ana', [3], []);
    await runDatePicking(db, auth, closed);
    expect(memory.get(`meeting_polls/${POLL}`)).toMatchObject({ result_status: 'needs_defaults', event_id: null });
    expect(String(rows(DATE_PICKING_RESULTS_KIND)[0].body_text)).toContain('saved meeting time or place is missing');
  });

  it('does not close without an organizer to send the results to, and reports the error', async () => {
    memory.put('meeting_automation_config/default', { defaultMeetingTime: '18:30', defaultMeetingLocation: 'Test room' });
    await runDatePicking(db, auth, firstTick);
    const result = await runDatePicking(db, auth, closed);
    expect(result.errors).toEqual([{ step: `close ${POLL}`, error: expect.stringContaining('ownerUid') }]);
    expect(memory.get(`meeting_polls/${POLL}`)!.results_queued_at).toBeFalsy();
  });

  it('one month that cannot close does not stop a later month closing', async () => {
    await runDatePicking(db, auth, firstTick);
    // January has an orphan booking at the first meeting and another January meeting.
    memory.put(`events/${pollEventId(POLL)}`, { title: 'Stray', event_datetime: '2027-01-01T23:30:00.000Z' });
    memory.put('events/second-january', { event_datetime: '2027-01-03T23:30:00Z' });
    await sendDatePickingNow(db, auth, '2027-02', ORGANIZER, firstTick);
    await save('ana', [20], []);
    await savePollBallot('date-picking-2027-02', 'ana', { preferredOptionIds: [datePickingOptionId('date-picking-2027-02', '2027-02-10')], unavailableOptionIds: [] }, new Date('2026-12-01T12:00:00Z'));
    // Both deadlines have passed on January 5. One conflicting booking must not stop the other.
    const result = await runDatePicking(db, auth, new Date('2027-01-05T05:00:00Z'));
    expect(result.errors).toEqual([{ step: `close ${POLL}`, error: expect.stringContaining('A meeting already exists') }]);
    expect(memory.get(`meeting_polls/${POLL}`)!.results_queued_at).toBeFalsy();
    // February still closed, booked and reported.
    expect(result.closes).toMatchObject({ closed: 1, booked: 1 });
    expect(memory.get('meeting_polls/date-picking-2027-02')).toMatchObject({ status: 'closed', result_status: 'scheduled', event_id: pollEventId('date-picking-2027-02') });
  });

  it('a ballot that commits after the ranking was read is included in the stored ranking, the results email and the booking', async () => {
    await runDatePicking(db, auth, firstTick);
    await save('ana', [20], []);
    // Robert's save was accepted just before the deadline (its open check uses its
    // request time) but commits after the closer read the ballots for its ranking.
    const transaction = memory.runTransaction.bind(memory);
    let robertSaved = false;
    memory.runTransaction = (async (fn: Parameters<typeof transaction>[0]) => {
      if (!robertSaved) { robertSaved = true; await save(ORGANIZER, [], [20], new Date('2026-12-14T04:59:59.999Z')); }
      return transaction(fn);
    }) as typeof memory.runTransaction;
    const result = await runDatePicking(db, auth, new Date('2026-12-14T05:00:00.001Z'));
    memory.runTransaction = transaction;
    expect(robertSaved).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.closes).toMatchObject({ closed: 1, booked: 1 });
    // The 20th is dropped because of Robert's accepted answer; the earliest remaining day is booked.
    const stored = memory.get(`date_picking_results/${POLL}`)!;
    expect((stored.ranked as { date: string }[]).map(d => d.date)).not.toContain('2027-01-20');
    expect((stored.ranked as { date: string }[])[0].date).toBe('2027-01-01');
    expect(adminToIso(memory.get(`events/${pollEventId(POLL)}`)!.event_datetime)).toBe('2027-01-01T23:30:00.000Z');
    const text = String(rows(DATE_PICKING_RESULTS_KIND)[0].body_text);
    expect(text).toContain('Left out because you marked them unavailable: Wednesday, January 20');
    expect(text).toContain('2 of 5 members answered.');
    // Voting is now closed: a later save is refused and changes nothing.
    await expect(save('ben', [20], [], new Date('2026-12-14T04:59:59.999Z'))).rejects.toMatchObject({ status: 409 });
  });

  it('when answers keep landing during the close, it leaves the cycle open and the next run closes it with all of them', async () => {
    await runDatePicking(db, auth, firstTick);
    const transaction = memory.runTransaction.bind(memory);
    const savers = [ORGANIZER, 'ana', 'ben', 'cy', 'dee'];
    let saving = false;
    memory.runTransaction = (async (fn: Parameters<typeof transaction>[0]) => {
      // Each closing attempt finds one more answer landing after its ranking read.
      const next = saving ? undefined : savers.shift();
      if (next) { saving = true; try { await save(next, [3], [], new Date('2026-12-14T04:59:59.999Z')); } finally { saving = false; } }
      return transaction(fn);
    }) as typeof memory.runTransaction;
    const first = await runDatePicking(db, auth, closed);
    memory.runTransaction = transaction;
    expect(savers).toEqual([]);
    expect(first.errors).toEqual([{ step: `close ${POLL}`, error: expect.stringContaining('still being saved') }]);
    expect(memory.get(`meeting_polls/${POLL}`)!.results_queued_at).toBeFalsy();
    expect(rows(DATE_PICKING_RESULTS_KIND)).toEqual([]);
    const second = await runDatePicking(db, auth, new Date(closed.getTime() + 300_000));
    expect(second.errors).toEqual([]);
    expect(String(rows(DATE_PICKING_RESULTS_KIND)[0].body_text)).toContain('5 of 5 members answered.');
  });

  it('ignores the old weekend automation switch, which Robert turned off (D5)', async () => {
    expect(memory.get('meeting_automation_config/default')!.enabled).toBe(false);
    expect((await runDatePicking(db, auth, firstTick)).started).toHaveLength(1);
  });
});
