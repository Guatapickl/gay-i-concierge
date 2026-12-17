import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryFirestore } from './_memoryFirestore';
import { FakeAdminAuth } from './_fakeAdminDb';

const mocks = vi.hoisted(() => ({ db: null as unknown, auth: null as unknown, user: null as null | { uid: string; email: string | null }, admins: new Set<string>() }));
vi.mock('@/lib/firebase/admin', () => ({
  adminDb: () => mocks.db,
  adminAuth: () => mocks.auth,
  userFromRequest: async () => mocks.user,
  isAdminUid: async (uid: string) => mocks.admins.has(uid),
}));
import { GET as overviewGET, POST as organizerPOST } from '@/app/api/dates/organizer/route';
import { GET as resultsGET } from '@/app/api/dates/[month]/results/route';
import { POST as cronPOST } from '@/app/api/cron/poll-results/route';

let memory: MemoryFirestore;
const post = (body: unknown) => new Request('http://localhost/api/dates/organizer', { method: 'POST', body: JSON.stringify(body) });
const resultsCall = (month: string) => resultsGET(new Request(`http://localhost/api/dates/${month}/results`), { params: Promise.resolve({ month }) });

afterEach(() => vi.useRealTimers());
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-30T14:00:00Z'));
  memory = new MemoryFirestore({
    'events/dec': { event_datetime: '2026-12-13T23:30:00.000Z', title: 'Gay I Club Meeting' },
    'meeting_automation_config/default': { enabled: false, ownerUid: 'robert', defaultMeetingTime: '18:30', defaultMeetingLocation: 'Test room' },
  });
  mocks.db = memory;
  mocks.auth = new FakeAdminAuth([{ uid: 'robert', email: 'organizer@example.test' }, { uid: 'ana', email: 'ana@example.test' }]);
  mocks.user = null;
  mocks.admins = new Set(['robert']);
});

describe('organizer-only controls', () => {
  it('refuses Send it now and Hold this month when signed out (401) and writes nothing', async () => {
    expect((await organizerPOST(post({ action: 'send_now', month: '2027-01' }))).status).toBe(401);
    expect((await organizerPOST(post({ action: 'hold', month: '2027-01' }))).status).toBe(401);
    expect((await overviewGET(new Request('http://localhost/api/dates/organizer'))).status).toBe(401);
    expect(memory.paths('meeting_polls')).toEqual([]);
    expect(memory.paths('date_picking_controls')).toEqual([]);
    expect(memory.paths('email_reminders')).toEqual([]);
  });

  it('refuses a signed-in member who is not an organizer (403) and writes nothing', async () => {
    mocks.user = { uid: 'ana', email: 'ana@example.test' };
    expect((await organizerPOST(post({ action: 'send_now', month: '2027-01' }))).status).toBe(403);
    expect((await organizerPOST(post({ action: 'hold', month: '2027-01' }))).status).toBe(403);
    expect((await organizerPOST(post({ action: 'release', month: '2027-01' }))).status).toBe(403);
    expect((await overviewGET(new Request('http://localhost/api/dates/organizer'))).status).toBe(403);
    expect((await resultsCall('2027-01')).status).toBe(403);
    expect(memory.paths('meeting_polls')).toEqual([]);
    expect(memory.paths('date_picking_controls')).toEqual([]);
    expect(memory.paths('email_reminders')).toEqual([]);
  });

  it('lets an organizer hold the month, see it, and send it now', async () => {
    mocks.user = { uid: 'robert', email: 'organizer@example.test' };
    const held = await organizerPOST(post({ action: 'hold', month: '2027-01' }));
    expect(held.status).toBe(200);
    expect(await held.json()).toEqual({ month: '2027-01', held: true, alreadyStarted: false });
    expect(memory.get('date_picking_controls/2027-01')).toMatchObject({ held: true, updated_by: 'robert' });
    const overview = await (await overviewGET(new Request('http://localhost/api/dates/organizer'))).json();
    expect(overview).toMatchObject({ nextMonth: '2027-01', nextMonthHeld: true, nextMonthCycle: null, scheduledCutoff: '2026-12-17T05:00:00.000Z' });

    const sent = await organizerPOST(post({ action: 'send_now', month: '2027-01' }));
    expect(sent.status).toBe(200);
    expect(await sent.json()).toMatchObject({ month: '2027-01', created: true, invitesQueued: 2 });
    expect(memory.paths('meeting_polls')).toEqual(['meeting_polls/date-picking-2027-01']);
    const results = await resultsCall('2027-01');
    expect(results.status).toBe(200);
    expect(await results.json()).toMatchObject({ month: '2027-01', open: true, closesAt: '2026-12-17T05:00:00.000Z', answered: 0, members: 2, booking: { kind: 'pending' } });
  });

  it('rejects an unknown action or a bad month', async () => {
    mocks.user = { uid: 'robert', email: 'organizer@example.test' };
    expect((await organizerPOST(post({ action: 'delete', month: '2027-01' }))).status).toBe(400);
    expect((await organizerPOST(post({ action: 'hold', month: 'soon' }))).status).toBe(400);
    expect((await organizerPOST(new Request('http://localhost/api/dates/organizer', { method: 'POST', body: '{' }))).status).toBe(400);
  });
});

describe('the five-minute scheduler route', () => {
  it('refuses a call without the scheduler secret', async () => {
    process.env.CRON_SECRET = 'test-secret';
    const res = await cronPOST(new Request('http://localhost/api/cron/poll-results', { method: 'POST' }));
    expect(res.status).toBe(401);
    expect(memory.paths('meeting_polls')).toEqual([]);
  });

  it('starts date picking once the meeting has ended, and a second call adds nothing', async () => {
    process.env.CRON_SECRET = 'test-secret';
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-14T01:35:00Z'));
    try {
      const call = () => cronPOST(new Request('http://localhost/api/cron/poll-results', { method: 'POST', headers: { authorization: 'Bearer test-secret' } }));
      const first = await call();
      expect(first.status).toBe(200);
      expect((await first.json()).datePicking.started).toEqual([{ month: '2027-01', created: true, invitesQueued: 2 }]);
      const queue = memory.paths('email_reminders');
      expect(queue).toHaveLength(2);
      expect(queue.every(path => memory.get(path)?.kind === 'date_picking_invite')).toBe(true);
      const second = await call();
      expect(second.status).toBe(200);
      expect((await second.json()).datePicking.started).toEqual([]);
      expect(memory.paths('email_reminders')).toEqual(queue);
      expect(memory.paths('meeting_polls')).toEqual(['meeting_polls/date-picking-2027-01']);
    } finally { vi.useRealTimers(); }
  });
});
