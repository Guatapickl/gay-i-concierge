import { describe, expect, it, vi } from 'vitest';
import type { Auth } from 'firebase-admin/auth';
import type { Firestore } from 'firebase-admin/firestore';
import { MemoryFirestore } from './_memoryFirestore';
import { FakeAdminAuth } from './_fakeAdminDb';

const state = vi.hoisted(() => ({ db: null as unknown }));
vi.mock('@/lib/firebase/admin', () => ({ adminDb: () => state.db }));
import { runDatePicking, datePickingOverview, computeDatePickingResults } from '@/lib/date-picking-organizer';
import { ballotDocId, savePollBallot } from '@/lib/poll-ballots';
import { adminToIso } from '@/lib/firebase/adminDb';

const auth = new FakeAdminAuth([{ uid: 'organizer', email: 'host@example.test' }, { uid: 'member', email: 'member@example.test' }]) as unknown as Auth;

describe('monthly date picking from the scheduled meeting', () => {
  // Separate opening and closing meetings exercise winter and both US DST changes.
  it.each([
    ['2026-12-13T23:30:00Z', '2026-11-30T14:00:00Z', '2027-01', '2026-12-14T05:00:00.000Z', 'EST'],
    ['2027-03-14T06:30:00Z', '2027-02-01T14:00:00Z', '2027-04', '2027-03-15T04:00:00.000Z', 'EDT'],
    ['2027-11-07T04:30:00Z', '2027-10-01T14:00:00Z', '2027-12', '2027-11-08T05:00:00.000Z', 'EST'],
  ])('%s opens %s with an exclusive New York cutoff', async (meeting, known, month, cutoff, zone) => {
    const memory = new MemoryFirestore({
      'events/opener': { event_datetime: meeting.slice(0, 7) + '-01T17:00:00Z' },
      'events/monthly': { event_datetime: meeting },
      'meeting_automation_config/default': { ownerUid: 'organizer', defaultMeetingTime: '18:30', defaultMeetingLocation: 'Test room' },
    });
    state.db = memory;
    const db = memory as unknown as Firestore;
    const tick = (now: Date) => runDatePicking(db, auth, now);
    const opened = new Date(known);
    const end = Date.parse(cutoff);
    const pollId = 'date-picking-' + month;
    const path = 'meeting_polls/' + pollId;
    const ballot = { preferredOptionIds: [], unavailableOptionIds: [] };
    const [first, second] = await Promise.all([tick(opened), tick(opened)]);
    expect([...first.errors, ...second.errors]).toEqual([]);
    expect([...first.started, ...second.started].filter(row => row.created)).toHaveLength(1);
    expect(adminToIso(memory.get(path)?.closes_at)).toBe(cutoff);
    expect((await datePickingOverview(db, opened)).nextMonthCycle?.closesAt).toBe(cutoff);
    expect((await computeDatePickingResults(db, auth, month, opened)).closesAt).toBe(cutoff);
    const mail = () => memory.paths('email_reminders').map(p => memory.get(p)!).filter(row => row.poll_id === pollId);
    expect(mail().filter(row => row.kind === 'date_picking_invite')).toHaveLength(2);
    await tick(new Date(end - 1));
    expect(mail().filter(row => row.kind === 'date_picking_reminder')).toHaveLength(2);
    for (const row of mail()) expect(row.body_text).toContain('12:00 AM ' + zone);
    await savePollBallot(pollId, 'member', ballot, new Date(end - 1));
    const stored = memory.get('meeting_poll_ballots/' + ballotDocId(pollId, 'member'));
    for (const ms of [end, end + 1]) {
      await expect(savePollBallot(pollId, 'member', ballot, new Date(ms))).rejects.toMatchObject({ status: 409 });
    }
    const [a, b] = await Promise.all([tick(new Date(end)), tick(new Date(end))]);
    expect([...a.errors, ...b.errors]).toEqual([]);
    expect(a.closes!.booked + b.closes!.booked).toBe(1);
    expect(memory.get(path)?.status).toBe('closed');
    await tick(new Date(end + 1));
    expect(memory.get('meeting_poll_ballots/' + ballotDocId(pollId, 'member'))).toEqual(stored);
    expect(mail().filter(row => row.kind === 'date_picking_invite')).toHaveLength(2);
    expect(mail().filter(row => row.kind === 'date_picking_results')).toHaveLength(1);
    expect(mail().filter(row => row.kind === 'date_picking_booked')).toHaveLength(2);
  });
});

it('keeps staged launch mail away from the old sender and releases it once with the pending deadline', async () => {
  const { openDatePicking } = await import('@/lib/date-picking');
  const memory = new MemoryFirestore({ 'events/dec': { event_datetime: '2026-12-13T23:30:00Z' } });
  const db = memory as unknown as Firestore;
  const now = new Date('2026-11-30T14:00:00Z');
  const args = { month: '2027-01', openedAt: now, createdBy: null, stagedAudience: [{ email: 'member@example.test', user_id: 'member' }] };
  expect((await openDatePicking(db, args)).created).toBe(true);
  expect((await openDatePicking(db, args)).created).toBe(false);
  const rows = () => memory.paths('email_reminders').map(p => memory.get(p)!);
  expect(rows().map(r => r.status)).toEqual(['awaiting_club_sender', 'awaiting_club_sender']);
  const cycle = memory.get('meeting_polls/date-picking-2027-01')!;
  expect(cycle.invites_queued_at).toBeTruthy();
  expect(cycle.reminder_queued_at).toBeTruthy();
  for (const row of rows()) expect(row.body_text).toMatch(/closing date is pending/i);
  vi.stubEnv('EMAIL_FROM', 'Old sender <noreply@example.test>');
  try {
    await runDatePicking(db, auth, now);
    expect(rows().every(row => row.status === 'awaiting_club_sender')).toBe(true);
  } finally { vi.unstubAllEnvs(); }
  await Promise.all([runDatePicking(db, auth, now), runDatePicking(db, auth, now)]);
  expect(rows().map(r => r.status)).toEqual(['pending', 'pending']);
  expect(adminToIso(rows().find(r => r.kind === 'date_picking_reminder')!.send_at)).toBe('2026-12-03T15:00:00.000Z');
  const before = rows();
  await runDatePicking(db, auth, now);
  expect(rows()).toEqual(before);
});

it('preserves an existing ballot while a new meeting date changes the room-notice days', async () => {
  const memory = new MemoryFirestore({ 'events/dec': { event_datetime: '2026-12-13T23:30:00Z' } });
  const db = memory as unknown as Firestore;
  state.db = memory;
  const month = '2027-01';
  const pollId = 'date-picking-' + month;
  const preferred = pollId + '-2027-01-01';
  const savedAt = new Date('2026-12-01T12:00:00Z');
  await runDatePicking(db, auth, savedAt);
  await savePollBallot(pollId, 'member', { preferredOptionIds: [preferred], unavailableOptionIds: [] }, savedAt);
  const path = 'meeting_poll_ballots/' + ballotDocId(pollId, 'member');
  const saved = memory.get(path);
  const invites = memory.paths('email_reminders');
  // A New Year's Eve meeting closes January 1, so Robert's seven-day notice permits January 8 onward.
  memory.put('events/next', { event_datetime: '2026-12-31T23:30:00Z' });
  expect((await runDatePicking(db, auth, savedAt)).errors).toEqual([]);
  expect(memory.paths('meeting_poll_options')).toHaveLength(24);
  const standings = await computeDatePickingResults(db, auth, month, savedAt);
  expect(standings.closesAt).toBe('2027-01-01T05:00:00.000Z');
  expect(standings.ranked[0].date).toBe('2027-01-08');
  expect(standings.answered).toBe(1);
  await expect(savePollBallot(pollId, 'member', { preferredOptionIds: [preferred], unavailableOptionIds: [] }, savedAt)).rejects.toMatchObject({ status: 400 });
  expect(memory.get(path)).toEqual(saved);
  // Reschedule back before either deadline. The prior preference is readable again without a resubmission.
  memory.put('events/next', { event_datetime: '2026-12-14T23:30:00Z' });
  expect((await runDatePicking(db, auth, savedAt)).errors).toEqual([]);
  expect((await computeDatePickingResults(db, auth, month, savedAt)).ranked[0]).toMatchObject({ date: '2027-01-01', preferred: 1 });
  expect(memory.get(path)).toEqual(saved);
  expect(memory.paths('email_reminders')).toEqual(invites);
});

it('keeps January open until a distinct next meeting exists, follows a move across DST, and clears an unscheduled deadline', async () => {
  const memory = new MemoryFirestore({
    'events/dec': { event_datetime: '2026-12-13T23:30:00Z' },
    'meeting_automation_config/default': { ownerUid: 'organizer', defaultMeetingTime: '18:30', defaultMeetingLocation: 'Test room' },
  });
  state.db = memory;
  const db = memory as unknown as Firestore;
  const month = '2027-01';
  const pollId = 'date-picking-' + month;
  const cycle = () => memory.get('meeting_polls/' + pollId)!;
  const tick = (iso: string) => runDatePicking(db, auth, new Date(iso));
  const save = (iso: string) => savePollBallot(pollId, 'member', { preferredOptionIds: [], unavailableOptionIds: [] }, new Date(iso));
  await tick('2026-11-30T14:00:00Z');
  expect(cycle()).toMatchObject({ status: 'open', closes_at: null });
  await save('2026-12-14T05:00:00Z');
  const saved = memory.get('meeting_poll_ballots/' + ballotDocId(pollId, 'member'));
  await tick('2026-12-14T05:00:00Z');
  expect(cycle().status).toBe('open');
  expect(memory.paths('date_picking_results')).toEqual([]);
  // March 13 is standard time in New York. March 14 ends in daylight time.
  memory.put('events/next', { event_datetime: '2027-03-13T18:00:00Z' });
  const overview = async () => (await datePickingOverview(db)).cycles.find(c => c.month === month)!;
  expect((await overview()).closesAt).toBe('2027-03-14T05:00:00.000Z');
  memory.put('events/next', { event_datetime: '2027-03-14T18:00:00Z' });
  expect((await overview()).closesAt).toBe('2027-03-15T04:00:00.000Z');
  await tick('2027-03-14T05:00:00Z');
  expect(cycle().status).toBe('open');
  expect(memory.get('meeting_poll_ballots/' + ballotDocId(pollId, 'member'))).toEqual(saved);
  await expect(save('2027-03-15T04:00:00Z')).rejects.toMatchObject({ status: 409 });
  // The meeting disappears before finalization. Even a cached, expired deadline cannot book.
  memory.put('events/next', { event_datetime: null });
  expect((await overview()).closesAt).toBeNull();
  await tick('2027-03-15T04:00:00Z');
  expect(cycle()).toMatchObject({ status: 'open', closes_at: null });
  await save('2027-03-15T04:00:00Z');
  expect(memory.paths('date_picking_results')).not.toContain('date_picking_results/' + pollId);
});

it('lets an organizer open a vote with no meetings and uses the first subsequently scheduled meeting', async () => {
  const { sendDatePickingNow } = await import('@/lib/date-picking-organizer');
  const memory = new MemoryFirestore();
  const db = memory as unknown as Firestore;
  state.db = memory;
  const opened = new Date('2027-02-01T15:00:00Z');
  const result = await sendDatePickingNow(db, auth, '2027-04', 'organizer', opened);
  expect(result).toMatchObject({ created: true, closesAt: null });
  const pollId = result.pollId;
  await savePollBallot(pollId, 'member', { preferredOptionIds: [], unavailableOptionIds: [] }, opened);
  memory.put('events/next', { event_datetime: '2027-03-14T18:00:00Z' });
  const deadline = '2027-03-15T04:00:00.000Z';
  expect((await computeDatePickingResults(db, auth, '2027-04', opened)).closesAt).toBe(deadline);
  await expect(savePollBallot(pollId, 'member', { preferredOptionIds: [], unavailableOptionIds: [] }, new Date(deadline))).rejects.toMatchObject({ status: 409 });
});

it('accepts a ballot at the superseded spring deadline, then books once at the moved New York midnight', async () => {
  const memory = new MemoryFirestore({
    'events/opening': { event_datetime: '2027-03-01T18:00:00Z' },
    'meeting_automation_config/default': { ownerUid: 'organizer', defaultMeetingTime: '18:30', defaultMeetingLocation: 'Test room' },
  });
  state.db = memory;
  const db = memory as unknown as Firestore;
  const month = '2027-04';
  const pollId = 'date-picking-' + month;
  const tick = (at: string) => runDatePicking(db, auth, new Date(at));
  const save = (at: string) => savePollBallot(pollId, 'member', { preferredOptionIds: [pollId + '-2027-04-19'], unavailableOptionIds: [] }, new Date(at));
  await tick('2027-02-25T17:00:00Z');
  const queue = () => memory.paths('email_reminders').map(path => memory.get(path)!).filter(r => r.poll_id === pollId);
  expect(queue().every(row => String(row.body_text).includes('closing date is pending'))).toBe(true);
  memory.put('events/next', { event_datetime: '2027-03-13T18:00:00Z' });
  await tick('2027-03-02T14:00:00Z');
  const oldCutoff = '2027-03-14T05:00:00Z';
  expect(queue().every(row => String(row.body_text).includes('12:00 AM EST'))).toBe(true);
  await expect(save(oldCutoff)).rejects.toMatchObject({ status: 409 });
  memory.put('events/next', { event_datetime: '2027-03-14T18:00:00Z' });
  // No scheduler between the edit and save: the authoritative event is read inside the ballot transaction.
  await save(oldCutoff);
  expect((await tick(oldCutoff)).closes?.closed).toBe(0);
  expect(queue().filter(row => row.kind === 'date_picking_invite')).toHaveLength(2);
  expect(queue().every(row => String(row.body_text).includes('12:00 AM EDT'))).toBe(true);
  const cutoff = '2027-03-15T04:00:00Z';
  await save('2027-03-15T03:59:59.999Z');
  for (const instant of [cutoff, '2027-03-15T04:00:00.001Z']) {
    await expect(save(instant)).rejects.toMatchObject({ status: 409 });
  }
  const runs = await Promise.all([tick(cutoff), tick(cutoff)]);
  expect(runs.flatMap(run => run.errors)).toEqual([]);
  expect(runs.reduce((total, run) => total + run.closes!.booked, 0)).toBe(1);
  expect((await computeDatePickingResults(db, auth, month)).booking).toMatchObject({ kind: 'booked', when: expect.stringContaining('Apr 19') });
  const ids = memory.paths('email_reminders');
  await tick('2027-03-15T05:00:00Z');
  expect(memory.paths('email_reminders')).toEqual(ids);
});

it('aborts a booking if the deadline meeting is removed between ranking and the final transaction', async () => {
  const { runDatePickingCloses } = await import('@/lib/date-picking-organizer');
  const memory = new MemoryFirestore({
    'events/opening': { event_datetime: '2026-12-01T12:00:00Z' },
    'events/next': { event_datetime: '2026-12-13T23:30:00Z' },
    'meeting_automation_config/default': { ownerUid: 'organizer', defaultMeetingTime: '18:30', defaultMeetingLocation: 'Test room' },
  });
  state.db = memory;
  const db = memory as unknown as Firestore;
  const opened = new Date('2026-11-30T15:00:00Z');
  await runDatePicking(db, auth, opened);
  const id = 'date-picking-2027-01';
  await savePollBallot(id, 'member', { preferredOptionIds: [], unavailableOptionIds: [] }, opened);
  const original = memory.runTransaction.bind(memory);
  let removed = false;
  memory.runTransaction = async callback => {
    if (!removed) {
      removed = true;
      await db.runTransaction(tx => { tx.delete(db.collection('events').doc('next')); return Promise.resolve(); });
    }
    return original(callback);
  };
  const result = await runDatePickingCloses(db, auth, new Date('2026-12-14T05:00:00Z'));
  expect(removed).toBe(true);
  expect(result).toMatchObject({ closed: 0, booked: 0, failures: [] });
  expect(memory.paths('date_picking_results')).toEqual([]);
  expect(memory.paths('events')).toEqual(['events/opening']);
  expect(memory.get('meeting_polls/' + id)?.status).toBe('open');
});

it('shows the same pending deadline before and after reconciling an older vote without a recorded opening meeting ID', async () => {
  const memory = new MemoryFirestore({
    'events/dec': { event_datetime: '2026-12-13T23:30:00Z' },
    'meeting_polls/date-picking-2027-01': { kind: 'date_picking', target_month: '2027-01', status: 'open',
      opened_at: '2026-11-30T14:00:00Z', closes_at: '2026-12-14T05:00:00Z' },
  });
  const db = memory as unknown as Firestore;
  const now = new Date('2026-12-01T12:00:00Z');
  expect((await datePickingOverview(db, now)).cycles[0].closesAt).toBeNull();
  await runDatePicking(db, auth, now);
  expect(memory.get('meeting_polls/date-picking-2027-01')).toMatchObject({ source_event_id: 'dec', status: 'open', closes_at: null });
});

it('the close worker can finalize a newly shortened deadline without waiting for a separate scheduler run', async () => {
  const { runDatePickingCloses } = await import('@/lib/date-picking-organizer');
  const memory = new MemoryFirestore({
    'events/opening': { event_datetime: '2026-12-01T18:00:00Z' },
    'events/next': { event_datetime: '2026-12-20T18:00:00Z' },
    'meeting_automation_config/default': { ownerUid: 'organizer', defaultMeetingTime: '18:30', defaultMeetingLocation: 'Test room' },
  });
  state.db = memory;
  const db = memory as unknown as Firestore;
  const now = new Date('2026-11-30T14:00:00Z');
  await runDatePicking(db, auth, now);
  const pollId = 'date-picking-2027-01';
  await savePollBallot(pollId, 'member', { preferredOptionIds: [], unavailableOptionIds: [] }, now);
  memory.put('events/next', { event_datetime: '2026-12-13T18:00:00Z' });
  const result = await runDatePickingCloses(db, auth, new Date('2026-12-14T05:00:00Z'));
  expect(result).toMatchObject({ closed: 1, booked: 1, failures: [] });
  expect(adminToIso(memory.get('meeting_polls/' + pollId)?.closes_at)).toBe('2026-12-14T05:00:00.000Z');
});

it('binds the opening meeting for a designated cycle across rescheduling, cancellation and ballot saves', async () => {
  const { openDatePicking } = await import('@/lib/date-picking');
  const memory = new MemoryFirestore({ 'events/club': { event_datetime: '2027-03-13T23:30:00Z' } });
  state.db = memory;
  const db = memory as unknown as Firestore;
  const month = '2027-04';
  const now = new Date('2027-03-01T12:00:00Z');
  const { pollId } = await openDatePicking(db, { month, openedAt: now, createdBy: null,
    stagedAudience: [{ email: 'member@example.test', user_id: 'member' }] });
  const cycle = db.collection('meeting_polls').doc(pollId);
  await cycle.update({ deadline_from_opening_meeting: true });
  const queueIds = memory.paths('email_reminders');
  const tick = async () => expect((await runDatePicking(db, auth, now)).errors).toEqual([]);
  const save = (iso: string) => savePollBallot(pollId, 'member', {
    preferredOptionIds: [pollId + '-2027-04-17'], unavailableOptionIds: [],
  }, new Date(iso));
  await tick();
  expect(adminToIso(memory.get('meeting_polls/' + pollId)?.closes_at)).toBe('2027-03-14T05:00:00.000Z');
  expect(memory.get('meeting_polls/' + pollId)?.deadline_event_id).toBe('club');
  await save('2027-03-14T04:59:59.999Z');
  await expect(save('2027-03-14T05:00:00Z')).rejects.toMatchObject({ status: 409 });

  memory.put('events/other', { event_datetime: '2027-03-13T20:30:00Z' });
  memory.put('events/club', { event_datetime: '2027-03-14T22:30:00Z' });
  await save('2027-03-14T05:00:00Z');
  await save('2027-03-15T03:59:59.999Z');
  for (const at of ['2027-03-15T04:00:00Z', '2027-03-15T04:00:00.001Z']) {
    await expect(save(at)).rejects.toMatchObject({ status: 409 });
  }
  await tick();
  expect((await computeDatePickingResults(db, auth, month, now)).closesAt).toBe('2027-03-15T04:00:00.000Z');
  for (const id of queueIds) {
    for (const field of ['body_html', 'body_text']) expect(memory.get(id)?.[field]).toContain('12:00 AM EDT');
  }
  const ballotPath = 'meeting_poll_ballots/' + ballotDocId(pollId, 'member');
  const saved = memory.get(ballotPath);
  memory.put('events/club', { event_datetime: '2027-03-14T22:30:00Z', status: 'cancelled' });
  await tick();
  expect(memory.get('meeting_polls/' + pollId)?.deadline_event_id).toBe('other');
  memory.put('events/other', { status: 'draft' });
  await tick();
  expect((await cycle.get()).data()).toMatchObject({ source_event_id: 'club', deadline_event_id: null, closes_at: null, status: 'open' });
  expect(memory.paths('email_reminders')).toEqual(queueIds);
  expect(memory.get(ballotPath)).toEqual(saved);
  expect(memory.paths('date_picking_results')).toEqual([]);
});

it('records the replacement meeting if the designated opener is cancelled during same-day finalization', async () => {
  const { runDatePickingCloses } = await import('@/lib/date-picking-organizer');
  const memory = new MemoryFirestore({
    'events/opener': { event_datetime: '2027-03-13T18:00:00Z' },
    'events/replacement': { event_datetime: '2027-03-13T20:00:00Z' },
    'meeting_automation_config/default': { ownerUid: 'organizer' },
  });
  state.db = memory;
  const db = memory as unknown as Firestore;
  const opened = new Date('2027-03-01T12:00:00Z');
  const cycle = db.collection('meeting_polls').doc('date-picking-2027-04');
  await runDatePicking(db, auth, opened);
  await cycle.update({ deadline_from_opening_meeting: true });
  await runDatePicking(db, auth, opened);
  expect((await cycle.get()).data()?.deadline_event_id).toBe('opener');
  const transact = memory.runTransaction.bind(memory);
  memory.runTransaction = callback => {
    memory.put('events/opener', { status: 'cancelled' });
    return transact(callback);
  };
  await runDatePickingCloses(db, auth, new Date('2027-03-14T05:00:00Z'));
  expect((await cycle.get()).data()).toMatchObject({ status: 'closed', deadline_event_id: 'replacement' });
});
