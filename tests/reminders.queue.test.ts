import { beforeEach, describe, expect, it, vi } from 'vitest';
type Row = Record<string, unknown>;
const state = vi.hoisted(() => ({ rows: new Map<string, Row>(), optedIn: true, subscriberRows: null as null | Record<string, unknown>[], rsvp: { exists: true, status: 'yes' as string | undefined }, remindersEnabled: undefined as boolean | undefined, serial: Promise.resolve(), beforeClaim: null as null | (() => void) }));
vi.mock('@/lib/firebase/admin', () => ({ adminDb: () => ({
  collection: (name: string) => {
    const query = {
      where: () => query, orderBy: () => query, limit: () => query,
      get: async () => name === 'alerts_subscribers'
        ? { empty: false, docs: (state.subscriberRows ?? [{ email: 'member@example.com', email_opt_in: state.optedIn }]).map(row => ({ data: () => row })) }
        : { docs: [...state.rows].filter(([, row]) => row.status === 'pending').map(([id, row]) => ({ id, exists: true, data: () => ({ ...row }) })) },
      doc: (id: string) => ({
        id,
        update: async (data: Row) => { state.rows.set(id, { ...state.rows.get(id), ...data }); },
        get: async () => name === 'rsvps'
          ? { exists: state.rsvp.exists, data: () => ({ status: state.rsvp.status }) }
          : name === 'app_settings'
            ? { exists: state.remindersEnabled !== undefined, data: () => ({ event_reminders_enabled: state.remindersEnabled }) }
            : { exists: state.rows.has(id), data: () => ({ ...state.rows.get(id) }) },
      }),
    };
    return query;
  },
  runTransaction: (fn: (tx: unknown) => Promise<unknown>) => {
    const result = state.serial.then(async () => {
      state.beforeClaim?.(); state.beforeClaim = null;
      return fn({
        get: async ({ id }: { id: string }) => ({ id, exists: state.rows.has(id), data: () => ({ ...state.rows.get(id) }) }),
        update: ({ id }: { id: string }, data: Row) => state.rows.set(id, { ...state.rows.get(id), ...data }),
      });
    });
    state.serial = result.then(() => undefined);
    return result;
  },
}) }));
vi.mock('@/lib/email', () => ({ sendEmail: vi.fn().mockResolvedValue({ ok: true }) }));
import { sendEmail } from '@/lib/email';
import { processDueReminders } from '@/lib/reminders';
import { ballotDocId } from '@/lib/poll-ballots';

beforeEach(() => {
  vi.clearAllMocks(); state.rows.clear(); state.optedIn = true; state.subscriberRows = null; state.rsvp = { exists: true, status: 'yes' }; state.remindersEnabled = undefined; state.serial = Promise.resolve(); state.beforeClaim = null;
  state.rows.set('date-picking-2027-01', { kind: 'date_picking', status: 'open', target_month: '2027-01', closes_at: '2099-01-01T00:00:00Z' });
  state.rows.set('queue-1', { status: 'pending', kind: 'date_picking_invite', poll_id: 'date-picking-2027-01', send_at: '2020-01-01T00:00:00Z', attempts: 0, recipient_email: 'member@example.com', subject: 'Vote', body_html: '<p>Vote</p>' });
});
describe('reminder delivery claims', () => {
  it.each(['poll_invite', 'admin_poll_invite', 'poll_result', 'poll_owner_report'])('cancels a stale %s before either overlapping sender can deliver it', async kind => {
    const original = { ...state.rows.get('queue-1'), kind };
    state.rows.set('queue-1', original);
    const results = await Promise.all([processDueReminders(), processDueReminders()]);
    expect(results.every(result => result.sent === 0 && result.attempted === 0)).toBe(true);
    expect(sendEmail).not.toHaveBeenCalled();
    expect(state.rows.get('queue-1')).toEqual({ ...original, status: 'cancelled', error: 'Ranked date polls have been retired.' });
  });
  it('sends once when overlapping processors select the same pending row', async () => {
    const results = await Promise.all([processDueReminders(), processDueReminders()]);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(results.reduce((n, r) => n + r.attempted, 0)).toBe(1);
    expect(state.rows.get('queue-1')?.status).toBe('sent');
  });
  it('rechecks pending and due inside the claim, ignoring stale query results', async () => {
    state.beforeClaim = () => state.rows.set('queue-1', { ...state.rows.get('queue-1'), send_at: '2099-01-01T00:00:00Z' });
    await processDueReminders();
    expect(sendEmail).not.toHaveBeenCalled();
  });
  it('honors an opt-out made after a date picking invitation was queued', async () => {
    state.rows.set('queue-1', { ...state.rows.get('queue-1'), kind: 'date_picking_invite' });
    state.optedIn = false;
    await processDueReminders();
    expect(sendEmail).not.toHaveBeenCalled();
    expect(state.rows.get('queue-1')?.status).toBe('cancelled');
  });
  it('sends a date picking invitation to a member who has not unsubscribed', async () => {
    state.rows.set('queue-1', { ...state.rows.get('queue-1'), kind: 'date_picking_invite' });
    await processDueReminders();
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(state.rows.get('queue-1')?.status).toBe('sent');
  });
  it.each(['date_picking_reminder', 'date_picking_booked'])('honors an opt-out made after a %s row was queued', async kind => {
    state.rows.set('queue-1', { ...state.rows.get('queue-1'), kind, poll_id: 'date-picking-2027-01', recipient_user_id: 'member' });
    state.optedIn = false;
    await processDueReminders();
    expect(sendEmail).not.toHaveBeenCalled();
    expect(state.rows.get('queue-1')?.status).toBe('cancelled');
  });
  it('does not send the date picking reminder to a member who saved after it was queued', async () => {
    state.rows.set('queue-1', { ...state.rows.get('queue-1'), kind: 'date_picking_reminder', poll_id: 'date-picking-2027-01', recipient_user_id: 'member' });
    state.rows.set(ballotDocId('date-picking-2027-01', 'member'), { poll_id: 'date-picking-2027-01', user_id: 'member' });
    await processDueReminders();
    expect(sendEmail).not.toHaveBeenCalled();
    expect(state.rows.get('queue-1')).toMatchObject({ status: 'cancelled', error: expect.stringContaining('saved their dates') });
  });
  it('sends the date picking reminder to a member who still has not saved', async () => {
    state.rows.set('queue-1', { ...state.rows.get('queue-1'), kind: 'date_picking_reminder', poll_id: 'date-picking-2027-01', recipient_user_id: 'member' });
    await processDueReminders();
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(state.rows.get('queue-1')?.status).toBe('sent');
  });
  it('honors a poll invitation opt-out after it was queued', async () => {
    state.optedIn = false;
    await processDueReminders();
    expect(sendEmail).not.toHaveBeenCalled();
    expect(state.rows.get('queue-1')?.status).toBe('cancelled');
  });
  it('delivers a registered member invitation without a subscription record', async () => {
    state.subscriberRows = [];
    await processDueReminders();
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(state.rows.get('queue-1')?.status).toBe('sent');
  });
  it('honors a normalized explicit opt-out even when another record is opted in', async () => {
    state.subscriberRows = [
      { email: 'member@example.com', email_opt_in: true },
      { email: ' MEMBER@example.com ', email_opt_in: false },
    ];
    await processDueReminders();
    expect(sendEmail).not.toHaveBeenCalled();
    expect(state.rows.get('queue-1')?.status).toBe('cancelled');
  });
  it('cancels an event reminder when the member withdrew or said they cannot make it', async () => {
    state.rows.set('queue-1', { ...state.rows.get('queue-1'), kind: 'event_reminder', event_id: 'ev-1', recipient_user_id: 'u-1' });
    state.rsvp = { exists: true, status: 'no' };
    await processDueReminders();
    expect(sendEmail).not.toHaveBeenCalled();
    expect(state.rows.get('queue-1')?.status).toBe('cancelled');

    state.rows.set('queue-1', { ...state.rows.get('queue-1'), status: 'pending' });
    state.rsvp = { exists: false, status: undefined };
    await processDueReminders();
    expect(sendEmail).not.toHaveBeenCalled();

    state.rows.set('queue-1', { ...state.rows.get('queue-1'), status: 'pending' });
    state.rsvp = { exists: true, status: 'maybe' };
    await processDueReminders();
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(state.rows.get('queue-1')?.status).toBe('sent');
  });
  it('cancels event reminders while the organizer switch is off, and leaves other mail alone', async () => {
    state.rows.set('queue-1', { ...state.rows.get('queue-1'), kind: 'event_reminder', event_id: 'ev-1', recipient_user_id: 'u-1' });
    state.rows.set('queue-2', { status: 'pending', kind: 'meeting_reminder', send_at: '2020-01-01T00:00:00Z', attempts: 0, recipient_email: 'member@example.com', subject: 'Reminder', body_html: '<p>Hi</p>' });
    state.remindersEnabled = false;
    await processDueReminders();
    expect(state.rows.get('queue-1')?.status).toBe('cancelled');
    expect(state.rows.get('queue-1')?.error).toContain('turned off');
    expect(state.rows.get('queue-2')?.status).toBe('sent');
    expect(sendEmail).toHaveBeenCalledTimes(1);

    // Switched back on (or no switch document at all): event reminders send again.
    state.rows.set('queue-1', { ...state.rows.get('queue-1'), status: 'pending' });
    state.remindersEnabled = true;
    await processDueReminders();
    expect(state.rows.get('queue-1')?.status).toBe('sent');
  });
  it('retains nonpoll delivery and stable provider keys across retries', async () => {
    state.optedIn = false;
    state.rows.set('queue-1', { ...state.rows.get('queue-1'), kind: 'rsvp_confirmation' });
    vi.mocked(sendEmail).mockResolvedValueOnce({ ok: false, error: 'Timeout' }).mockResolvedValueOnce({ ok: true, id: 'email-1', provider: 'resend' });
    await processDueReminders(); await processDueReminders();
    expect(sendEmail).toHaveBeenCalledTimes(2);
    const [first, second] = vi.mocked(sendEmail).mock.calls;
    expect(first[0].idempotencyKey).toBe('email-reminder/queue-1');
    expect(second[0].idempotencyKey).toBe(first[0].idempotencyKey);
    expect(state.rows.get('queue-1')?.attempts).toBe(2);
  });
});
