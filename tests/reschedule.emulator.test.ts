import { randomUUID } from 'node:crypto';
import { deleteApp, initializeApp, type App } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { FakeAdminAuth } from './_fakeAdminDb';
import { adminPayloadOf, adminRowOf, adminToIso } from '@/lib/firebase/adminDb';
import { buildICS, googleCalendarUrl } from '@/lib/calendar';
import { POST } from '@/app/api/events/reschedule/route';
import { POST as remind } from '@/app/api/events/remind/route';
import { openDatePicking } from '@/lib/date-picking';
import { GET } from '@/app/api/events/attendees/route';
import { POST as answer } from '@/app/api/events/rsvp/route';
import { sendMeetingReminder } from '@/lib/meetingReminders';
import { processDueReminders, scheduleEventReminders } from '@/lib/reminders';
import { sendEmail } from '@/lib/email';
import type { Event } from '@/types/supabase';

const state = vi.hoisted(() => ({ db: null as unknown as Firestore }));
const members = new FakeAdminAuth([
  { uid: 'one', email: 'one@example.test', displayName: 'One' },
  { uid: 'two', email: 'two@example.test', displayName: 'Two' },
]);
vi.mock('@/lib/firebase/admin', () => ({
  adminDb: () => state.db,
  adminAuth: () => ({
    listUsers: members.listUsers.bind(members),
    getUser: async (uid: string) => members.users.find(u => u.uid === uid),
  }),
  userFromRequest: async (req: Request) => req.headers.has('authorization') ? null : { uid: 'one' },
  isAdminUid: async (uid: string) => uid === 'one',
}));
vi.mock('@/lib/email', () => ({ sendEmail: vi.fn().mockResolvedValue({ ok: true }) }));

const original = '2099-01-12T23:30:00.000Z';
const target = '2099-01-19T00:00:00.000Z';
const proposed = { date: '2099-01-18', time: '19:00' };
const request = async (fields: object) => {
  const res = await POST(new Request('https://example.test/api/events/reschedule', {
    method: 'POST', headers: { Authorization: 'Bearer scheduler' }, body: JSON.stringify(fields),
  }));
  const data = await res.json();
  expect(JSON.stringify(data)).not.toContain('@');
  expect(res.status, JSON.stringify(data)).toBe(200);
  return data;
};
const preview = (fields = proposed) => request({ ...fields, dry_run: true });
const confirm = (confirmation: string, fields = proposed) => request({ ...fields, dry_run: false, confirmation });
const doc = (path: string) => state.db.doc(path);
const event = async () => adminRowOf<Event>(await doc('events/club').get());
const rows = async () => (await state.db.collection('email_reminders').get()).docs.map(d => d.data());

describe.runIf(process.env.RUN_FIREBASE_RULES_TESTS === '1')('reschedule on the Firestore emulator', () => {
  let app: App;
  const databases: Firestore[] = [];
  beforeAll(() => {
    if (process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8080') throw new Error('Local emulator required');
    vi.stubEnv('CRON_SECRET', 'scheduler');
    app = initializeApp({ projectId: 'demo-gayiclub' }, randomUUID());
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    await Promise.all(databases.map(db => db.terminate()));
    if (app) await deleteApp(app);
  });
  beforeEach(async () => {
    vi.clearAllMocks();
    state.db = getFirestore(app, 'move-' + randomUUID());
    databases.push(state.db);
    await doc('events/club').set(adminPayloadOf({
      title: 'Club', event_datetime: original, end_datetime: '2099-01-13T01:30:00Z', location: 'Room A',
      agenda: [{ title: 'Demos' }], source_poll_id: 'date-picking-2099-01',
    }));
    await doc('alerts_subscribers/one').set({ email: 'one@example.test', email_opt_in: true });
    for (const uid of ['one', 'two']) {
      await doc('user_profiles/' + uid).set({ full_name: uid, email: uid + '@example.test' });
      await doc('rsvps/club_' + uid).set(adminPayloadOf({
        profile_id: uid, event_id: 'club', event_date: original, created_at: '2020-01-01T00:00:00Z',
        status: uid === 'one' ? 'yes' : 'maybe',
      }));
    }
  });

  it('serializes double clicks, replay after another change and a move back to a former date', async () => {
    const plan = await preview();
    expect(await rows()).toEqual([]);
    expect((await event()).event_datetime).toBe(original);
    const results = await Promise.all([confirm(plan.confirmation), confirm(plan.confirmation)]);
    expect(results.map(r => r.queued).sort()).toEqual([0, 2]);
    expect((await confirm(plan.confirmation)).queued).toBe(0);
    expect(await preview()).toMatchObject({ unchanged: true, queued: 0 });
    expect(sendEmail).toHaveBeenCalledTimes(2);
    const back = { date: '2099-01-12', time: '18:30' };
    expect((await confirm((await preview(back)).confirmation, back)).queued).toBe(2);
    expect((await confirm(plan.confirmation)).queued).toBe(0);
    expect((await event()).event_datetime).toBe(original);
    expect((await confirm((await preview()).confirmation)).queued).toBe(2);
    expect((await rows()).filter(r => r.kind === 'meeting_rescheduled')).toHaveLength(6);
    expect(new Set(vi.mocked(sendEmail).mock.calls.map(([m]) => m.idempotencyKey)).size).toBe(6);
  });

  it('moves the meeting, end, calendar exports, saved answers, results and queued mail together', async () => {
    const poll = 'date-picking-2099-01';
    await doc('date_picking_results/' + poll).set({
      target_month: '2099-01', top: [], answered: 0, members: 2, noAnswer: [], droppedByOrganizer: [],
      booking: { kind: 'booked', eventUrl: 'https://gayiclub.com/events/club', when: 'Old date', location: 'Room A' },
    });
    for (const kind of ['rsvp_confirmation', 'date_picking_booked', 'date_picking_results']) {
      await doc('email_reminders/' + kind).set(adminPayloadOf({
        event_id: 'club', poll_id: poll, kind, status: 'pending', subject: 'Old date',
        recipient_email: 'one@example.test', send_at: new Date(), attempts: 0,
      }));
    }
    await scheduleEventReminders('club');
    expect((await rows()).filter(r => r.kind === 'event_reminder')).toHaveLength(2);
    const first = await sendMeetingReminder();
    expect(first.queued).toBe(2);
    await processDueReminders(first.queued, first.batch_id!);
    expect((await sendMeetingReminder()).queued).toBe(0);
    vi.clearAllMocks();
    const p = await preview();
    expect((await confirm(p.confirmation)).queued).toBe(2);
    expect(sendEmail).toHaveBeenCalledTimes(2);
    const updated = await event();
    expect(updated).toMatchObject({ id: 'club', event_datetime: target, end_datetime: '2099-01-19T02:00:00.000Z',
      location: 'Room A', agenda: [{ title: 'Demos' }] });
    expect(buildICS(updated)).toContain('DTSTART:20990119T000000Z');
    expect(buildICS(updated)).toContain('DTEND:20990119T020000Z');
    expect(new URL(googleCalendarUrl(updated)).searchParams.get('dates')).toBe('20990119T000000Z/20990119T020000Z');
    const attendees = async () => (await GET(new NextRequest('https://example.test/api/events/attendees'))).json();
    const current = await attendees();
    expect(current.event.event_datetime).toBe(target);
    expect(current.counts).toEqual({ yes: 1, maybe: 1, no: 0 });
    expect(current.attendees.every((a: { before_move: boolean }) => a.before_move)).toBe(true);
    expect(adminToIso((await doc('rsvps/club_one').get()).get('event_date'))).toBe(target);
    expect((await doc('date_picking_results/' + poll).get()).get('booking.when')).toContain('Jan 18');
    expect((await doc('email_reminders/date_picking_results').get()).get('body_text')).toContain('Jan 18');
    for (const kind of ['date_picking_booked', 'rsvp_confirmation']) {
      expect((await doc('email_reminders/' + kind).get()).get('status')).toBe('cancelled');
    }
    await scheduleEventReminders('club');
    const timed = (await rows()).filter(r => r.kind === 'event_reminder' && r.status === 'pending');
    expect(timed.map(r => adminToIso(r.send_at)).sort()).toEqual(['2099-01-18T00:00:00.000Z', '2099-01-18T23:00:00.000Z']);
    expect(timed.every(r => r.body_text.includes('January 18') && r.body_html.includes('7:00 PM EST'))).toBe(true);
    expect((await sendMeetingReminder()).queued).toBe(2);
    expect((await sendMeetingReminder()).queued).toBe(0);
    expect((await rows()).filter(r => r.kind === 'meeting_reminder' && r.status === 'pending').every(r => r.body_text.includes('January 18'))).toBe(true);
    await answer(new NextRequest('https://example.test/api/events/rsvp', { method: 'POST', body: JSON.stringify({ event_id: 'club', status: 'maybe' }) }));
    expect((await attendees()).attendees.find((a: { profile_id: string }) => a.profile_id === 'one').before_move).toBeFalsy();
    expect((await rows()).find(r => r.kind === 'rsvp_confirmation' && r.status === 'pending')?.body_text).toContain('January 18');
  });

  it('refuses a stale reminder draft in another tab, even after moving back to the same date', async () => {
    const draft = (await sendMeetingReminder({ dryRun: true, composer: true })).draft;
    const send = (schedule: string | null) => remind(new NextRequest('https://example.test/api/events/remind', {
      method: 'POST', body: JSON.stringify({ event_id: 'club', expected_schedule: schedule, draft }),
    }));
    await confirm((await preview()).confirmation);
    expect((await send(null)).status).toBe(409);
    const back = { date: '2099-01-12', time: '18:30' };
    await confirm((await preview(back)).confirmation, back);
    expect((await send(null)).status).toBe(409);
    expect((await rows()).some(r => r.kind === 'meeting_reminder')).toBe(false);
    const fresh = (await GET(new NextRequest('https://example.test/api/events/attendees'))).json();
    const schedule = (await fresh).event.schedule_id;
    expect(schedule).toBe((await event()).schedule_id);
    expect((await send(schedule)).status).toBe(200);
  });

  it('lets the normal date vote tick move its queued reminder to the revised meeting end', async () => {
    const reconcile = () => openDatePicking(state.db, { month: '2099-02', openedAt: new Date(), createdBy: null });
    const poll = await reconcile();
    const reminder = doc('email_reminders/next_vote');
    await reminder.set(adminPayloadOf({
      poll_id: poll.pollId, event_id: null, kind: 'date_picking_meeting_end', status: 'pending',
      send_at: '2099-01-13T01:30:00Z', recipient_email: 'one@example.test', attempts: 0,
    }));
    await confirm((await preview()).confirmation);
    const revised = await reconcile();
    expect(revised.closesAt).not.toBe(poll.closesAt);
    expect(adminToIso((await reminder.get()).get('send_at'))).toBe('2099-01-19T02:00:00.000Z');
  });

  it('respects the automatic reminder switch and cancels a pending manual reminder', async () => {
    await scheduleEventReminders('club');
    await sendMeetingReminder();
    await doc('app_settings/reminders').set({ event_reminders_enabled: false });
    await confirm((await preview()).confirmation);
    await processDueReminders();
    expect(sendEmail).toHaveBeenCalledTimes(2);
    expect((await rows()).filter(r => r.status === 'cancelled')).toHaveLength(4);
  });
});
