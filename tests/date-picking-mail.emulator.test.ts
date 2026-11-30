import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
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
  afterAll(async () => {
    vi.useRealTimers();
    if (db) await db.terminate();
    if (app) await deleteApp(app);
  });

  const render = (kind: VotingMail, closesAt: string) => (kind === 'date_picking_invite' ? datePickingInviteEmail : datePickingReminderEmail)({ target_month: month, closes_at: closesAt });
  const setCycle = (status: string, closesAt: string) => db.collection('meeting_polls').doc(cycleId).set(adminPayloadOf({ kind: 'date_picking', target_month: month, status, closes_at: closesAt }));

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

  it.each(kinds)('renders a delayed %s with the new stored deadline in HTML and plain text', async kind => {
    await setCycle('open', oldClose);
    const ref = await queue(kind);
    await setCycle('open', newClose);
    await processDueReminders();
    const current = render(kind, newClose);
    expect(current.html).not.toBe(render(kind, oldClose).html);
    expect(current.text).not.toBe(render(kind, oldClose).text);
    expect(sendEmail).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ subject: current.subject, html: current.html, text: current.text }));
    expect((await ref.get()).data()).toMatchObject({ status: 'sent', subject: current.subject, body_html: current.html, body_text: current.text });
  });

  it.each(kinds)('cancels %s whose deadline passed or whose cycle closed while waiting', async kind => {
    for (const [status, deadline] of [['open', '2035-12-01T12:00:00Z'], ['open', '2001-01-01T05:00:00Z'], ['closed', newClose]]) {
      const ref = await queue(kind);
      await setCycle(status, deadline);
      await processDueReminders();
      expect(sendEmail).not.toHaveBeenCalled();
      expect((await ref.get()).get('status')).toBe('cancelled');
    }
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
