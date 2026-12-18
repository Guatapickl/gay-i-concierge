import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeAdminAuth, FakeAdminDb } from './_fakeAdminDb';
import { POST } from '@/app/api/events/reschedule/route';
import { processDueReminders } from '@/lib/reminders';
import { sendEmail } from '@/lib/email';

const state = vi.hoisted(() => ({ db: null as unknown as FakeAdminDb, auth: null as unknown as FakeAdminAuth }));
vi.mock('@/lib/firebase/admin', () => ({
  adminDb: () => state.db,
  adminAuth: () => ({
    listUsers: state.auth.listUsers.bind(state.auth),
    getUser: async (uid: string) => state.auth.users.find(u => u.uid === uid),
  }),
  userFromRequest: async (req: Request) => {
    const token = req.headers.get('authorization')?.split(' ')[1];
    return token === 'organizer' || token === 'member' ? { uid: token, email: token + '@example.test' } : null;
  },
  isAdminUid: async (uid: string) => uid === 'organizer',
}));
vi.mock('@/lib/email', async original => ({ ...await original<typeof import('@/lib/email')>(), sendEmail: vi.fn() }));

const input = { date: '2099-07-10', time: '19:15', location: 'Studio B', note: 'Bring <ideas> & snacks' };
const nowBooked = '2099-01-12T23:30:00.000Z';
const call = async (body: unknown, token = 'organizer') => {
  const res = await POST(new Request('https://example.test/api/events/reschedule', {
    method: 'POST', headers: token ? { Authorization: 'Bearer ' + token } : {}, body: JSON.stringify(body),
  }));
  const data = await res.json();
  expect(JSON.stringify(data)).not.toContain('@');
  expect(res.headers.get('cache-control')).toContain('no-store');
  return { status: res.status, data };
};
const preview = async (patch = {}) => (await call({ ...input, ...patch, dry_run: true })).data;
const confirm = (confirmation: string, patch = {}) => call({ ...input, dry_run: false, confirmation, ...patch }, 'scheduler');
const queue = () => state.db.rows('email_reminders');
const meeting = () => state.db.rows('events')[0].data;

beforeEach(() => {
  vi.stubEnv('CRON_SECRET', 'scheduler');
  vi.mocked(sendEmail).mockReset().mockResolvedValue({ ok: true, provider: 'resend', id: 'captured' });
  state.auth = new FakeAdminAuth([
    { uid: 'organizer', email: 'owner@example.test' }, { uid: 'member', email: 'member@example.test' },
    { uid: 'duplicate', email: 'Member@EXAMPLE.TEST' }, { uid: 'missing' },
    { uid: 'disabled', email: 'disabled@example.test', disabled: true }, { uid: 'quiet', email: 'quiet@example.test' },
  ]);
  state.db = new FakeAdminDb()
    .seed('events', [
      { id: 'next', data: { title: 'Club night', event_datetime: nowBooked, location: 'Studio A' } },
      { id: 'later', data: { title: 'Later', event_datetime: '2099-10-12T23:30:00Z' } },
    ])
    .seed('rsvps', [{ id: 'next_quiet', data: { event_id: 'next', profile_id: 'quiet' } }])
    .seed('app_settings', [{ id: 'reminders', data: { event_reminders_enabled: false } }])
    .seed('alerts_subscribers', [{ id: 'quiet', data: { email: ' Quiet@Example.Test ', email_opt_in: false } }]);
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe('reschedule the next meeting', () => {
  it('requires an organizer or the scheduler even for a preview and rejects ambiguous requests', async () => {
    for (const [token, status] of [['', 401], ['wrong', 401], ['member', 403]] as const) {
      expect((await call({ ...input, dry_run: true }, token)).status).toBe(status);
      expect((await call({ ...input, dry_run: false }, token)).status).toBe(status);
    }
    for (const bad of [{ dry_run: 'true' }, { date: '2020-01-12' }, { time: '25:00' }, { date: '2099-02-31' },
      { date: '2036-03-09', time: '02:30' }, { to: [] }, { note: 'member@example.test' }, { dry_run: false }]) {
      expect((await call({ ...input, dry_run: true, ...bad })).status).toBe(400);
    }
    expect((await call({ ...input, event_id: 'later', dry_run: true })).status).toBe(409);
    expect(meeting().event_datetime).toBe(nowBooked);
    expect(queue()).toHaveLength(0);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('previews exactly the private copies, excludes an unsubscribed yes and drains only this batch', async () => {
    state.db.seed('email_reminders', [{ id: 'other', data: { status: 'pending', kind: 'custom', send_at: '2000-01-01T00:00:00Z' } }]);
    const p = await preview();
    expect(p).toMatchObject({ dry_run: true, queued: 0, recipient_count: 2, excluded_yes: 1, unsubscribed: 1 });
    expect(p.subject).toMatch(/rescheduled/i);
    for (const part of ['January 12', '6:30 PM EST', 'July 10', '7:15 PM EDT', input.note, 'Studio B', '/events/next', 'update your RSVP']) {
      expect(p.text).toContain(part);
    }
    expect(meeting().event_datetime).toBe(nowBooked);
    expect(queue()).toHaveLength(1);
    expect(sendEmail).not.toHaveBeenCalled();
    const result = await confirm(p.confirmation);
    expect(result.data).toMatchObject({ moved: true, queued: 2, delivery: { sent: 2 } });
    expect(meeting().location).toBe(input.location);
    expect(queue()[0].data.status).toBe('pending');
    const copies = vi.mocked(sendEmail).mock.calls.map(([mail]) => mail);
    expect(copies.map(m => m.to).sort()).toEqual(['member@example.test', 'owner@example.test']);
    for (const mail of copies) {
      expect(mail.text).toBe(p.text);
      expect(mail.subject).toBe(p.subject);
      expect(mail.html).toContain('&lt;ideas&gt; &amp; snacks');
      expect(mail.html).toContain('href="https://gayiclub.com/events/next"');
    }
  });

  it('does nothing for the current time, even with a note or a different room', async () => {
    const same = { date: '2099-01-12', time: '18:30' };
    expect(await preview(same)).toMatchObject({ unchanged: true, queued: 0 });
    expect(meeting()).toEqual({ title: 'Club night', event_datetime: nowBooked, location: 'Studio A' });
    expect(queue()).toHaveLength(0);
  });

  it('treats the displayed minute as unchanged even when an imported meeting has seconds', async () => {
    const instant = '2099-01-12T23:30:29.000Z';
    meeting().event_datetime = instant;
    expect(await preview({ date: '2099-01-12', time: '18:30' })).toMatchObject({ unchanged: true, queued: 0 });
    expect(meeting().event_datetime).toBe(instant);
    expect(queue()).toHaveLength(0);
  });

  it('uses the next document identity even when a stored field names another event', async () => {
    meeting().id = 'later';
    const plan = await preview();
    expect(plan.text).toContain('/events/next');
    expect((await confirm(plan.confirmation)).data.queued).toBe(2);
    expect(meeting().location).toBe('Studio B');
    expect(state.db.rows('events')[1].data.event_datetime).toBe('2099-10-12T23:30:00Z');
  });

  it('keeps the date when a reminder is in flight or nobody can receive the notice', async () => {
    state.db.seed('email_reminders', [{ id: 'sending', data: { status: 'sending', kind: 'event_reminder', event_id: 'next' } }]);
    expect((await confirm((await preview()).confirmation)).data.error).toMatch(/being sent/);
    state.auth.users = [];
    expect((await confirm((await preview()).confirmation)).data.error).toMatch(/Nobody/);
    expect(meeting().event_datetime).toBe(nowBooked);
    expect(queue()).toHaveLength(1);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('rejects stale previews after edits, audience changes or a different move', async () => {
    const p = await preview();
    expect((await confirm(p.confirmation, { note: 'Something else' })).status).toBe(409);
    state.auth.users.push({ uid: 'new', email: 'new@example.test' });
    expect((await confirm(p.confirmation)).status).toBe(409);
    expect(queue()).toHaveLength(0);
    const a = await preview();
    const b = await preview({ time: '20:00' });
    expect((await confirm(a.confirmation)).data.queued).toBe(3);
    expect((await confirm(b.confirmation, { time: '20:00' })).status).toBe(409);
    expect(queue()).toHaveLength(3);
  });

  it('aborts both halves on queue failure, without leaking provider details', async () => {
    const p = await preview();
    const transaction = state.db.runTransaction.bind(state.db);
    vi.spyOn(state.db, 'runTransaction').mockImplementationOnce(fn => transaction(async tx => {
      await fn({ ...tx, create: (ref, data) => {
        if (ref.collection === 'email_reminders') throw new Error('failure at member@example.test');
        tx.create(ref, data);
      } });
      throw new Error('expected queue writes');
    }));
    const result = await confirm(p.confirmation);
    expect(result.status).toBe(500);
    expect(result.data).toMatchObject({ moved: false, queued: 0 });
    expect(meeting().event_datetime).toBe(nowBooked);
    expect(queue()).toHaveLength(0);
    expect(sendEmail).not.toHaveBeenCalled();
    expect((await confirm(p.confirmation)).data.queued).toBe(2);
  });

  it('retains a single provider identity on delivery retry and honors a late opt-out', async () => {
    vi.mocked(sendEmail).mockResolvedValue({ ok: false, error: 'Failure at member@example.test' });
    const result = await confirm((await preview()).confirmation);
    expect(result.data).toMatchObject({ moved: true, queued: 2, delivery: { failed: 2 } });
    expect(queue().every(row => row.data.status === 'pending' && !String(row.data.error).includes('@'))).toBe(true);
    const initial = vi.mocked(sendEmail).mock.calls.find(([mail]) => mail.to === 'owner@example.test')![0];
    state.db.seed('alerts_subscribers', [{ id: 'late', data: { email: 'member@example.test', email_opt_in: false } }]);
    vi.mocked(sendEmail).mockClear().mockResolvedValue({ ok: true, provider: 'resend', id: 'captured' });
    await processDueReminders();
    expect(sendEmail).toHaveBeenCalledExactlyOnceWith(initial);
    expect(queue().map(row => row.data.status).sort()).toEqual(['cancelled', 'sent']);
  });

  it('keeps addresses and content out of local transport logs', async () => {
    vi.stubEnv('RESEND_API_KEY', '');
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const transport = await vi.importActual<typeof import('@/lib/email')>('@/lib/email');
    await transport.sendEmail({ to: 'member@example.test', subject: 'Rescheduled', html: '', text: 'Private details' });
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/@|Private details/);
  });
});
