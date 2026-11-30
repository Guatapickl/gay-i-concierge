import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { initializeApp, deleteApp, type App } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { adminPayloadOf } from '@/lib/firebase/adminDb';
import { datePickingInviteEmail, datePickingReminderEmail } from '@/lib/emailTemplates';

const state = vi.hoisted(() => ({ db: null as unknown }));
vi.mock('@/lib/firebase/admin', () => ({ adminDb: () => state.db }));
vi.mock('@/lib/email', () => ({ sendEmail: vi.fn().mockResolvedValue({ ok: true }) }));
import { sendEmail } from '@/lib/email';
import { processDueReminders } from '@/lib/reminders';

const kinds = ['date_picking_invite', 'date_picking_reminder'] as const;
type VotingMail = typeof kinds[number];

describe.skipIf(process.env.RUN_FIREBASE_RULES_TESTS !== '1')('Firestore delivery of queued date-picking mail', () => {
  const run = randomUUID();
  const cycleId = 'date-picking-2036-01';
  const month = '2036-01';
  const oldClose = '2035-12-09T05:00:00.000Z';
  const newClose = '2035-12-16T05:00:00.000Z';
  let app: App;
  let db: Firestore;
  beforeAll(() => {
    if (process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8080') throw new Error('Local Firestore emulator required.');
    app = initializeApp({ projectId: 'demo-gayiclub' }, run);
    db = getFirestore(app, `mail-${run.slice(0, 8)}`);
    state.db = db;
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2035-12-01T12:00:00Z'));
  });
  beforeEach(async () => {
    vi.setSystemTime(new Date('2035-12-01T12:00:00Z'));
    await db.collection('events').doc('opening-meeting').set(adminPayloadOf({
      title: 'Gay I Club Meeting', event_datetime: '2035-12-01T23:30:00Z',
    }));
    await db.collection('events').doc('next-meeting').delete();
  });

  afterAll(async () => {
    vi.useRealTimers();
    if (db) await db.terminate();
    if (app) await deleteApp(app);
  });

  const render = (kind: VotingMail, closesAt: string | null) => (kind === 'date_picking_invite' ? datePickingInviteEmail : datePickingReminderEmail)({ target_month: month, closes_at: closesAt });
  const setCycle = (status: string, closesAt: string | null) => db.collection('meeting_polls').doc(cycleId).set(adminPayloadOf({
    kind: 'date_picking', target_month: month, source_event_id: 'opening-meeting', status, closes_at: closesAt,
  }));
  const scheduleNextMeeting = (when: string) => db.collection('events').doc('next-meeting').set(adminPayloadOf({
    title: 'Gay I Club Meeting', event_datetime: when,
  }));

  async function queue(kind: VotingMail, overrides: Record<string, unknown> = {}) {
    vi.mocked(sendEmail).mockClear();
    const old = render(kind, oldClose);
    const ref = db.collection('email_reminders').doc();
    await ref.set(adminPayloadOf({
      poll_id: cycleId, recipient_email: 'mail-test@example.test', recipient_user_id: 'test-member', kind,
      subject: old.subject, body_html: old.html, body_text: old.text,
      status: 'pending', attempts: 0, send_at: '2000-01-01T00:00:00.000Z', ...overrides,
    }));
    return ref;
  }

  it.each(kinds)('renders a delayed %s with the rescheduled next meeting deadline in HTML and plain text', async kind => {
    await setCycle('open', oldClose);
    await scheduleNextMeeting('2035-12-08T23:30:00Z');
    const ref = await queue(kind);
    await scheduleNextMeeting('2035-12-15T23:30:00Z');
    vi.setSystemTime(new Date('2035-12-10T12:00:00Z')); // The cached cutoff has passed.
    await processDueReminders();
    const current = render(kind, newClose);
    expect(current.html).not.toBe(render(kind, oldClose).html);
    expect(current.text).not.toBe(render(kind, oldClose).text);
    expect(sendEmail).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ subject: current.subject, html: current.html, text: current.text }));
    expect((await ref.get()).data()).toMatchObject({ status: 'sent', subject: current.subject, body_html: current.html, body_text: current.text });
  });

  it.each(kinds)('cancels %s whose deadline passed or whose cycle closed while waiting', async kind => {
    await scheduleNextMeeting('2035-12-15T23:30:00Z');
    for (const [status, now] of [['open', newClose], ['open', '2035-12-16T05:00:00.001Z'], ['closed', '2035-12-01T12:00:00Z']]) {
      vi.setSystemTime(new Date(now));
      const ref = await queue(kind);
      await setCycle(status, null);
      await processDueReminders();
      expect(sendEmail).not.toHaveBeenCalled();
      expect((await ref.get()).get('status')).toBe('cancelled');
    }
  });

  it.each(kinds)('sends %s with a pending cutoff when only the opening meeting remains', async kind => {
    await setCycle('open', oldClose);
    vi.setSystemTime(new Date('2035-12-10T12:00:00Z'));
    for (const change of ['cancelled', 'deleted']) {
      await scheduleNextMeeting('2035-12-08T23:30:00Z');
      const ref = await queue(kind);
      const meeting = db.collection('events').doc('next-meeting');
      if (change === 'deleted') await meeting.delete();
      else await meeting.update({ status: 'cancelled' });
      await processDueReminders();
      const sent = vi.mocked(sendEmail).mock.calls[0]?.[0];
      expect(sendEmail).toHaveBeenCalledTimes(1);
      for (const body of [sent?.html, sent?.text]) {
        expect(body).toContain('The closing date is pending');
        expect(body).not.toContain('Open until');
        expect(body).toContain('/alerts/unsubscribe');
      }
      expect(sent?.html).not.toContain('closes soon');
      expect((await ref.get()).data()).toMatchObject({ status: 'sent', body_html: sent?.html, body_text: sent?.text });
    }
  });

  it.each(kinds)('sends %s with the newly scheduled meeting when the cached deadline is still pending', async kind => {
    await setCycle('open', null);
    const ref = await queue(kind);
    await scheduleNextMeeting('2036-01-02T23:30:00Z');
    await processDueReminders();
    const current = render(kind, '2036-01-03T05:00:00.000Z');
    expect(sendEmail).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ html: current.html, text: current.text }));
    expect((await ref.get()).data()).toMatchObject({ status: 'sent', body_html: current.html, body_text: current.text });
  });

  it.each(kinds)('uses a later December meeting for a January %s opened manually before any meeting existed', async kind => {
    await db.collection('events').doc('opening-meeting').delete();
    await db.collection('meeting_polls').doc(cycleId).set(adminPayloadOf({
      kind: 'date_picking', target_month: month, status: 'open',
      source_event_id: null, opened_at: '2035-11-29T12:00:00Z', closes_at: null,
    }));
    const ref = await queue(kind);
    await scheduleNextMeeting('2035-12-15T23:30:00Z');
    await processDueReminders();
    const current = render(kind, newClose);
    expect(sendEmail).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ html: current.html, text: current.text }));
    expect((await ref.get()).get('body_text')).toBe(current.text);
  });

  it.each(kinds)('only an explicitly marked test-inbox %s can use its queued body without a cycle', async kind => {
    const testCycle = 'test-inbox-date-picking-2036-01-1';
    for (const [id, marked, uid, shouldSend] of [
      [testCycle, true, null, true], [testCycle, false, null, false],
      [testCycle, true, 'member', false], ['date-picking-2036-02', true, null, false],
    ] as const) {
      const ref = await queue(kind, { poll_id: id, test_inbox: marked, recipient_user_id: uid });
      await processDueReminders();
      if (shouldSend) {
        const old = render(kind, oldClose);
        expect(sendEmail).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ html: old.html, text: old.text }));
      } else {
        expect(sendEmail).not.toHaveBeenCalled();
      }
      expect((await ref.get()).get('status')).toBe(shouldSend ? 'sent' : 'cancelled');
    }
  });
});
