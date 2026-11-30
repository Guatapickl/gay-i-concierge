import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Firestore } from 'firebase-admin/firestore';
import { MemoryFirestore } from './_memoryFirestore';

const mocks = vi.hoisted(() => ({ db: null as unknown }));
vi.mock('@/lib/firebase/admin', () => ({ adminDb: () => mocks.db }));
import { ballotDocId, savePollBallot, validateDateBallot } from '@/lib/poll-ballots';
import { openDatePicking } from '@/lib/date-picking';
import { datePickingOptionId } from '@/lib/date-picking-days';
import { adminToIso } from '@/lib/firebase/adminDb';

const MONTH = '2027-01';
const POLL = 'date-picking-2027-01';
const opened = new Date('2026-12-15T15:00:00Z'); // closes 2026-12-22T05:00:00Z, all 31 days offered
const during = new Date('2026-12-16T12:00:00Z');
const later = new Date('2026-12-18T09:30:00Z');
const day = (n: number) => datePickingOptionId(POLL, `${MONTH}-${String(n).padStart(2, '0')}`);
const ballotPath = (userId: string) => `meeting_poll_ballots/${ballotDocId(POLL, userId)}`;

let db: MemoryFirestore;
let allDays: string[];
beforeEach(async () => {
  db = new MemoryFirestore({ 'events/opener': { event_datetime: '2026-12-01T23:30:00Z' }, 'events/meeting': { event_datetime: '2026-12-21T23:30:00Z' } });
  mocks.db = db;
  const cycle = await openDatePicking(db as unknown as Firestore, { month: MONTH, openedAt: opened, createdBy: 'organizer' });
  allDays = cycle.days.map(date => datePickingOptionId(POLL, date));
  db.attempts = 0;
  db.commits = 0;
});

describe('Save my dates', () => {
  it('stores the unavailable and preferred days; every other day is available', async () => {
    await savePollBallot(POLL, 'member', { unavailableOptionIds: [day(3), day(4)], preferredOptionIds: [day(16), day(23)] }, during);
    const row = db.get(ballotPath('member'))!;
    expect(row).toMatchObject({ poll_id: POLL, user_id: 'member', unavailable_option_ids: [day(3), day(4)], preferred_option_ids: [day(16), day(23)] });
    expect(row.available_option_ids).toEqual(allDays.filter(id => id !== day(3) && id !== day(4)));
    expect(adminToIso(row.created_at)).toBe(during.toISOString());
    expect(adminToIso(row.updated_at)).toBe(during.toISOString());
  });

  it('accepts every offered day as preferred: there is no limit', async () => {
    await savePollBallot(POLL, 'member', { unavailableOptionIds: [], preferredOptionIds: allDays }, during);
    const row = db.get(ballotPath('member'))!;
    expect(row.preferred_option_ids).toEqual(allDays);
    expect(row.preferred_option_ids).toHaveLength(31);
    expect(row.unavailable_option_ids).toEqual([]);
  });

  it('accepts a save with nothing marked as a real answer', async () => {
    await savePollBallot(POLL, 'member', { unavailableOptionIds: [], preferredOptionIds: [] }, during);
    expect(db.get(ballotPath('member'))).toMatchObject({ available_option_ids: allDays, unavailable_option_ids: [], preferred_option_ids: [] });
  });

  it('replaces the first save with the second, keeping one ballot and its first-saved time', async () => {
    await savePollBallot(POLL, 'member', { unavailableOptionIds: [day(3)], preferredOptionIds: [day(16), day(23)] }, during);
    await savePollBallot(POLL, 'member', { unavailableOptionIds: [day(16)], preferredOptionIds: [day(9)] }, later);
    const row = db.get(ballotPath('member'))!;
    expect(row.unavailable_option_ids).toEqual([day(16)]);
    expect(row.preferred_option_ids).toEqual([day(9)]);
    expect(row.available_option_ids).toContain(day(3));
    expect(row.available_option_ids).not.toContain(day(16));
    expect(adminToIso(row.created_at)).toBe(during.toISOString());
    expect(adminToIso(row.updated_at)).toBe(later.toISOString());
    expect(db.paths('meeting_poll_ballots')).toEqual([ballotPath('member')]);
    expect(db.get(`meeting_polls/${POLL}`)!.ballot_revision).toBe(2);
  });

  it('refuses a save at and after closing time and keeps the earlier answer', async () => {
    await savePollBallot(POLL, 'member', { unavailableOptionIds: [day(3)], preferredOptionIds: [day(16)] }, during);
    const before = db.get(ballotPath('member'));
    for (const late of [new Date('2026-12-22T05:00:00Z'), new Date('2026-12-22T05:00:01Z'), new Date('2027-01-05T00:00:00Z')]) {
      await expect(savePollBallot(POLL, 'member', { unavailableOptionIds: [], preferredOptionIds: [day(9)] }, late)).rejects.toMatchObject({ status: 409 });
    }
    expect(db.get(ballotPath('member'))).toEqual(before);
    expect(db.get(`meeting_polls/${POLL}`)!.ballot_revision).toBe(1);
  });

  it('refuses a first save after closing, so the member stays without a ballot', async () => {
    await expect(savePollBallot(POLL, 'latecomer', { unavailableOptionIds: [], preferredOptionIds: [] }, new Date('2026-12-23T00:00:00Z'))).rejects.toMatchObject({ status: 409 });
    expect(db.paths('meeting_poll_ballots')).toEqual([]);
  });

  it('refuses a save once the cycle is closed, even before the deadline', async () => {
    db.put(`meeting_polls/${POLL}`, { ...db.get(`meeting_polls/${POLL}`), status: 'closed' });
    await expect(savePollBallot(POLL, 'member', { unavailableOptionIds: [], preferredOptionIds: [] }, during)).rejects.toMatchObject({ status: 409 });
    expect(db.paths('meeting_poll_ballots')).toEqual([]);
  });

  it('accepts a save one second before closing', async () => {
    await expect(savePollBallot(POLL, 'member', { unavailableOptionIds: [], preferredOptionIds: [day(9)] }, new Date('2026-12-22T04:59:59Z'))).resolves.toEqual({ ok: true });
  });

  it.each([
    ['a day both unavailable and preferred', () => ({ unavailableOptionIds: [day(3)], preferredOptionIds: [day(3)] })],
    ['a day listed twice', () => ({ unavailableOptionIds: [day(3), day(3)], preferredOptionIds: [] })],
    ['a day that is not offered', () => ({ unavailableOptionIds: [], preferredOptionIds: ['date-picking-2027-01-2027-02-01'] })],
    ['a non-text day', () => ({ unavailableOptionIds: [7], preferredOptionIds: [] })],
    ['a missing preferred list', () => ({ unavailableOptionIds: [] })],
    ['the ranked-poll ballot shape', () => ({ availableOptionIds: allDays, unavailableOptionIds: [] })],
    ['nothing', () => null],
  ])('rejects %s and stores nothing', async (_name, input) => {
    await expect(savePollBallot(POLL, 'member', input(), during)).rejects.toMatchObject({ status: 400 });
    expect(db.paths('meeting_poll_ballots')).toEqual([]);
    expect(db.get(`meeting_polls/${POLL}`)!.ballot_revision).toBe(0);
  });

  it('rejects a calendar with no offered days', () => {
    expect(() => validateDateBallot([], { unavailableOptionIds: [], preferredOptionIds: [] })).toThrow();
  });
});

describe('two simultaneous saves', () => {
  /** Holds both transactions after their reads so each has seen the same starting data before either writes. */
  function holdUntilBothHaveRead() {
    let waiting = 0;
    let release!: () => void;
    const both = new Promise<void>(resolve => { release = resolve; });
    db.afterReads = async () => { waiting += 1; if (waiting >= 2) release(); await both; };
  }

  it('from one member leave one whole ballot, never a mixture', async () => {
    await savePollBallot(POLL, 'member', { unavailableOptionIds: [day(1)], preferredOptionIds: [day(2)] }, during);
    db.attempts = 0;
    const first = { unavailableOptionIds: [day(3), day(4)], preferredOptionIds: [day(16)] };
    const second = { unavailableOptionIds: [day(20)], preferredOptionIds: [day(9), day(10), day(23)] };
    holdUntilBothHaveRead();
    await Promise.all([savePollBallot(POLL, 'member', first, later), savePollBallot(POLL, 'member', second, later)]);

    // Both read the same data, so one of them had to run again.
    expect(db.attempts).toBe(3);
    const row = db.get(ballotPath('member'))!;
    const stored = { unavailableOptionIds: row.unavailable_option_ids, preferredOptionIds: row.preferred_option_ids };
    const winner = [first, second].find(candidate => JSON.stringify(candidate) === JSON.stringify(stored));
    expect(winner).toBeDefined();
    // The three lists agree with each other: available is exactly the days the winning save did not mark unavailable.
    expect(row.available_option_ids).toEqual(allDays.filter(id => !winner!.unavailableOptionIds.includes(id)));
    expect((row.preferred_option_ids as string[]).every(id => (row.available_option_ids as string[]).includes(id))).toBe(true);
    expect(db.paths('meeting_poll_ballots')).toEqual([ballotPath('member')]);
    expect(adminToIso(row.created_at)).toBe(during.toISOString());
    // Both saves were counted: one before the test's pair, two in it.
    expect(db.get(`meeting_polls/${POLL}`)!.ballot_revision).toBe(3);
  });

  it('from two members keep both ballots and count both', async () => {
    holdUntilBothHaveRead();
    await Promise.all([
      savePollBallot(POLL, 'ana', { unavailableOptionIds: [day(3)], preferredOptionIds: [day(16)] }, during),
      savePollBallot(POLL, 'ben', { unavailableOptionIds: [day(16)], preferredOptionIds: [day(3)] }, during),
    ]);
    expect(db.attempts).toBe(3);
    expect(db.get(ballotPath('ana'))).toMatchObject({ user_id: 'ana', unavailable_option_ids: [day(3)], preferred_option_ids: [day(16)] });
    expect(db.get(ballotPath('ben'))).toMatchObject({ user_id: 'ben', unavailable_option_ids: [day(16)], preferred_option_ids: [day(3)] });
    expect(db.get(`meeting_polls/${POLL}`)!.ballot_revision).toBe(2);
  });

  it('do not let a save slip in after a close that happened between its read and its write', async () => {
    let closed = false;
    db.afterReads = async () => {
      if (closed) return;
      closed = true;
      db.put(`meeting_polls/${POLL}`, { ...db.get(`meeting_polls/${POLL}`), status: 'closed' });
    };
    await expect(savePollBallot(POLL, 'member', { unavailableOptionIds: [], preferredOptionIds: [day(9)] }, during)).rejects.toMatchObject({ status: 409 });
    expect(db.paths('meeting_poll_ballots')).toEqual([]);
  });
});

describe('old ranked polls', () => {
  beforeEach(() => {
    db.put('meeting_polls/ranked', { status: 'open', closes_at: null, ballot_revision: 0 });
    db.put('meeting_poll_options/r1', { poll_id: 'ranked' });
    db.put('meeting_poll_options/r2', { poll_id: 'ranked' });
  });

  it('retains historical ranked ballots and refuses new ranked writes', async () => {
    const path = `meeting_poll_ballots/${ballotDocId('ranked', 'member')}`;
    const original = { poll_id: 'ranked', user_id: 'member', available_option_ids: ['r2', 'r1'], unavailable_option_ids: [], created_at: during, updated_at: during };
    db.put(path, original);
    await expect(savePollBallot('ranked', 'member', { availableOptionIds: ['r1', 'r2'], unavailableOptionIds: [] }, later)).rejects.toMatchObject({ status: 410 });
    expect(db.get(path)).toEqual(original);
    const row = db.get(`meeting_poll_ballots/${ballotDocId('ranked', 'member')}`)!;
    expect(Object.keys(row).sort()).toEqual(['available_option_ids', 'created_at', 'poll_id', 'unavailable_option_ids', 'updated_at', 'user_id']);
    expect(row.available_option_ids).toEqual(['r2', 'r1']);
  });

  it('still refuse a calendar ballot', async () => {
    await expect(savePollBallot('ranked', 'member', { unavailableOptionIds: [], preferredOptionIds: ['r1'] }, during)).rejects.toMatchObject({ status: 410 });
  });
});
