import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { QuerySnapshot } from 'firebase/firestore';
import { calendarOptions, PENDING_DEADLINE, watchCalendarSchedule, type DatePickingSchedule } from '@/lib/date-picking-client';
import { isPollOpen } from '@/lib/poll-scheduling';
import { dayStates } from '@/lib/date-picking-days';

type Watch = { next: (snapshot: QuerySnapshot) => void; error: (error: Error) => void; stop: () => void };
const state = vi.hoisted(() => ({ watches: new Map<string, Watch>() }));
vi.mock('@/lib/firebase/client', () => ({ db: {}, firebaseAuth: {} }));
vi.mock('@/lib/firebase/db', () => ({ col: (name: string) => name, rowOf: (doc: unknown) => doc }));
vi.mock('firebase/firestore', async importOriginal => ({
  ...await importOriginal<typeof import('firebase/firestore')>(),
  query: (collection: string) => collection,
  onSnapshot: (collection: string, _options: unknown, next: Watch['next'], error: Watch['error']) => {
    const stop = vi.fn();
    state.watches.set(collection, { next, error, stop });
    return stop;
  },
}));
const january = { id: 'date-picking-2027-01', kind: 'date_picking', status: 'open', target_month: '2027-01', source_event_id: 'dec', closes_at: '2026-12-14T05:00:00Z' };
const december = { id: 'dec', event_datetime: '2026-12-13T23:30:00Z' };
const send = (name: string, docs: unknown[], fromCache = false) => state.watches.get(name)!.next({ docs, metadata: { fromCache } } as QuerySnapshot);
beforeEach(() => state.watches.clear());

describe('live calendar reading for signed-in pages', () => {
  it('waits for the schedule, exposes a pending deadline, and follows scheduling, rescheduling, unscheduling and deletion', () => {
    let data: DatePickingSchedule | null = null;
    const read = () => data!.cycles[0];
    const stop = watchCalendarSchedule(value => { data = value; }, error => { throw error; });
    send('meeting_polls', [january]);
    const unrelated = { id: 'jan', event_datetime: '2027-01-03T23:30:00Z' };
    send('events', [unrelated], true);
    expect(data).toBeNull();
    send('events', [unrelated]);
    expect(read()).toMatchObject({ closes_at: null, deadline_event_id: null });
    expect(isPollOpen(read(), Date.parse('2026-12-24'))).toBe(true);
    expect(PENDING_DEADLINE).toMatch(/pending.*preceding month/);
    expect(Object.keys(calendarOptions('2027-01', january.id, read().closes_at))).toHaveLength(31);

    const meeting = { id: 'next', event_datetime: '2026-12-27T23:30:00Z' };
    send('events', [unrelated, meeting]);
    expect(read()).toMatchObject({ closes_at: '2026-12-31T05:00:00.000Z', deadline_event_id: 'next',
      reminder_due_at: '2026-12-28T01:30:00.000Z' });
    expect(Object.keys(calendarOptions('2027-01', january.id, read().closes_at))[0]).toBe('2027-01-07');
    const saved = { preferredOptionIds: [january.id + '-2027-01-07'], unavailableOptionIds: [] };
    send('events', [unrelated, { ...meeting, event_datetime: '2026-12-31T23:30:00Z' }]);
    expect(read().closes_at).toBe('2027-01-04T05:00:00.000Z');
    expect(isPollOpen(read(), Date.parse('2027-01-04T05:00:00Z') - 1)).toBe(true);
    expect(isPollOpen(read(), Date.parse('2027-01-04T05:00:00Z'))).toBe(false);
    expect(dayStates(Object.values(calendarOptions('2027-01', january.id, read().closes_at)), saved)).not.toHaveProperty(saved.preferredOptionIds[0]);

    send('events', [unrelated, { ...meeting, status: 'cancelled' }]);
    expect(read().closes_at).toBeNull();
    expect(dayStates(Object.values(calendarOptions('2027-01', january.id, read().closes_at)), saved)[saved.preferredOptionIds[0]]).toBe('preferred');
    send('events', [unrelated, meeting]); send('events', [unrelated]);
    expect(read().closes_at).toBeNull();
    stop();
    for (const watch of state.watches.values()) expect(watch.stop).toHaveBeenCalledOnce();
  });

  it('anchors a manually opened calendar to its opening time when a meeting is scheduled before the target month', () => {
    const changed = vi.fn();
    const stop = watchCalendarSchedule(changed, error => { throw error; });
    send('meeting_polls', [{ ...january, source_event_id: null, opened_at: '2026-12-10T15:00:00Z' }]);
    const earlier = { id: 'earlier', event_datetime: '2026-12-06T23:30:00Z' };
    send('events', [earlier]);
    expect(changed.mock.lastCall![0].cycles[0].closes_at).toBeNull();
    send('events', [earlier, december]);
    expect(changed.mock.lastCall![0].cycles[0]).toMatchObject({ closes_at: '2026-12-17T05:00:00.000Z', deadline_event_id: 'dec' });
    stop();
  });

  it('retains a finalized deadline and never publishes stale meetings after its listener fails', () => {
    const changed = vi.fn();
    const failed = vi.fn();
    const stop = watchCalendarSchedule(changed, failed);
    send('meeting_polls', [{ ...january, status: 'closed' }]);
    send('events', [december, { id: 'later', event_datetime: '2027-01-07T23:30:00Z' }]);
    expect(changed.mock.lastCall![0].cycles[0]).toMatchObject({ closes_at: january.closes_at, status: 'closed' });
    state.watches.get('events')!.error(new Error('permission denied'));
    const count = changed.mock.calls.length;
    send('meeting_polls', [january]);
    expect(changed).toHaveBeenCalledTimes(count);
    expect(failed).toHaveBeenCalledOnce();
    stop();
  });
});

it('shows midnight after three full days following the designated opener on a member’s mounted calendar', () => {
  let schedule: DatePickingSchedule | null = null;
  const cycle = () => schedule!.cycles[0];
  const stop = watchCalendarSchedule(value => { schedule = value; }, error => { throw error; });
  send('meeting_polls', [{ ...january, deadline_from_opening_meeting: true, closes_at: null }]);
  send('events', [december]);
  expect(cycle()).toMatchObject({ deadline_event_id: 'dec', closes_at: '2026-12-17T05:00:00.000Z' });
  send('events', [{ ...december, event_datetime: '2026-12-15T23:30:00Z' }]);
  expect(cycle().closes_at).toBe('2026-12-19T05:00:00.000Z');
  send('events', [{ ...december, status: 'cancelled' }]);
  expect(cycle()).toMatchObject({ deadline_event_id: null, closes_at: null });
  stop();
});
