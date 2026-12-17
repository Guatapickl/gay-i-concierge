import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Auth } from 'firebase-admin/auth';
import type { Firestore } from 'firebase-admin/firestore';
import { MemoryFirestore } from './_memoryFirestore';
import { FakeAdminAuth } from './_fakeAdminDb';

const mocks = vi.hoisted(() => ({ db: null as unknown }));
vi.mock('@/lib/firebase/admin', () => ({ adminDb: () => mocks.db }));
import { savePollBallot } from '@/lib/poll-ballots';
import {
  DATE_PICKING_INVITE_KIND, datePickingInviteQueueId, openDatePicking, queueDatePickingInvites, readDatePickingAnswers,
} from '@/lib/date-picking';
import { ROOM_BOOKING_LEAD_DAYS, datePickingOptionId, monthDays } from '@/lib/date-picking-days';
// A queued ranked invitation rendered by the released template at 49fed9adf892.
import archivedInvite from './fixtures/ranked-invitation.json';
import { datePickingInviteEmail } from '@/lib/emailTemplates';
import { adminToIso } from '@/lib/firebase/adminDb';

const MONTH = '2027-01';
const POLL = 'date-picking-2027-01';
const opened = new Date('2026-12-15T15:00:00Z');
const day = (n: number) => datePickingOptionId(POLL, `${MONTH}-${String(n).padStart(2, '0')}`);

let memory: MemoryFirestore;
let db: Firestore;
beforeEach(() => {
  memory = new MemoryFirestore({ 'events/opener': { event_datetime: '2026-11-01T23:30:00Z' }, 'events/meeting': { event_datetime: '2026-12-18T23:30:00Z' } });
  db = memory as unknown as Firestore;
  mocks.db = memory;
});

describe('opening a month', () => {
  it('creates one cycle with one option per offered day, closing at midnight after three more voting days', async () => {
    const result = await openDatePicking(db, { month: MONTH, openedAt: opened, createdBy: 'organizer' });
    expect(result).toEqual({ pollId: POLL, created: true, held: false, days: monthDays(MONTH), closesAt: '2026-12-22T05:00:00.000Z' });
    const poll = memory.get(`meeting_polls/${POLL}`)!;
    expect(poll).toMatchObject({ kind: 'date_picking', status: 'open', target_month: MONTH, date_only: true, lead_days: ROOM_BOOKING_LEAD_DAYS, ballot_revision: 0, event_id: null });
    expect(adminToIso(poll.closes_at)).toBe('2026-12-22T05:00:00.000Z');
    expect(memory.paths('meeting_poll_options')).toEqual(monthDays(MONTH).map(date => `meeting_poll_options/${datePickingOptionId(POLL, date)}`));
    expect(memory.get(`meeting_poll_options/${day(11)}`)).toMatchObject({ poll_id: POLL, date_only: true, sort_order: 10 });
  });

  it('stays out of the old results job, which only scores polls with auto_schedule on', async () => {
    await openDatePicking(db, { month: MONTH, openedAt: opened, createdBy: null });
    expect(memory.get(`meeting_polls/${POLL}`)!.auto_schedule).toBe(false);
  });

  it('does not offer days inside the lead time after closing', async () => {
    // December 31 meeting closes at the start of January 4. Seven days of room notice excludes January 1 through 10.
    memory.put('events/meeting', { event_datetime: '2026-12-31T23:30:00Z' });
    const result = await openDatePicking(db, { month: MONTH, openedAt: new Date('2026-12-28T17:00:00Z'), createdBy: null });
    expect(result.days[0]).toBe('2027-01-11');
    expect(memory.paths('meeting_poll_options')).toHaveLength(21);
    expect(memory.get(`meeting_poll_options/${day(10)}`)).toBeUndefined();
    expect(memory.get(`meeting_poll_options/${day(11)}`)).toBeDefined();
    // A hidden day cannot be saved either.
    await expect(savePollBallot(POLL, 'member', { unavailableOptionIds: [], preferredOptionIds: [day(10)] }, new Date('2026-12-29T12:00:00Z'))).rejects.toMatchObject({ status: 400 });
  });

  it('fires once: a second start changes nothing and reports the first cycle', async () => {
    await openDatePicking(db, { month: MONTH, openedAt: opened, createdBy: 'organizer' });
    const before = memory.get(`meeting_polls/${POLL}`);
    const again = await openDatePicking(db, { month: MONTH, openedAt: new Date('2026-12-28T17:00:00Z'), createdBy: 'someone-else' });
    expect(again).toEqual({ pollId: POLL, created: false, held: false, days: monthDays(MONTH), closesAt: '2026-12-22T05:00:00.000Z' });
    expect(memory.get(`meeting_polls/${POLL}`)).toEqual(before);
    expect(memory.paths('meeting_polls')).toHaveLength(1);
    expect(memory.paths('meeting_poll_options')).toHaveLength(31);
  });

  it('fires once when two starts arrive together', async () => {
    let waiting = 0;
    let release!: () => void;
    const both = new Promise<void>(resolve => { release = resolve; });
    memory.afterReads = async () => { waiting += 1; if (waiting >= 2) release(); await both; };
    const results = await Promise.all([
      openDatePicking(db, { month: MONTH, openedAt: opened, createdBy: 'a' }),
      openDatePicking(db, { month: MONTH, openedAt: opened, createdBy: 'b' }),
    ]);
    expect(results.map(r => r.created).sort()).toEqual([false, true]);
    expect(memory.paths('meeting_polls')).toHaveLength(1);
    expect(memory.paths('meeting_poll_options')).toHaveLength(31);
  });

  it('refuses a month with no day far enough out, and malformed input', async () => {
    await expect(openDatePicking(db, { month: MONTH, openedAt: new Date('2027-01-20T17:00:00Z'), createdBy: null })).rejects.toMatchObject({ status: 409 });
    await expect(openDatePicking(db, { month: '2027-1', openedAt: opened, createdBy: null })).rejects.toMatchObject({ status: 400 });
    await expect(openDatePicking(db, { month: MONTH, openedAt: new Date('nope'), createdBy: null })).rejects.toMatchObject({ status: 400 });
    expect(memory.paths('meeting_polls')).toEqual([]);
  });
});

describe('the stored answers the organizer side reads', () => {
  const auth = new FakeAdminAuth([
    { uid: 'ana', email: 'ana@gmail.com' },
    { uid: 'ben', email: 'ben@gmail.com' },
    { uid: 'cy', email: 'cy@gmail.com' },
    { uid: 'gone', email: 'gone@gmail.com', disabled: true },
  ]) as unknown as Auth;

  beforeEach(async () => {
    await openDatePicking(db, { month: MONTH, openedAt: opened, createdBy: 'organizer' });
  });

  it('reports a member with no saved ballot as no answer, not as available', async () => {
    await savePollBallot(POLL, 'ana', { unavailableOptionIds: [day(3)], preferredOptionIds: [day(16), day(23)] }, new Date('2026-12-16T12:00:00Z'));
    const answers = await readDatePickingAnswers(db, auth, POLL, new Date('2026-12-17T00:00:00Z'));
    expect(answers).toMatchObject({ pollId: POLL, month: MONTH, open: true, answered: 1, noAnswer: 2, closesAt: '2026-12-22T05:00:00.000Z' });
    expect(answers.members).toEqual([
      { userId: 'ana', answer: 'saved', savedAt: '2026-12-16T12:00:00.000Z', preferredDates: ['2027-01-16', '2027-01-23'], unavailableDates: ['2027-01-03'] },
      { userId: 'ben', answer: 'no_answer', savedAt: null, preferredDates: [], unavailableDates: [] },
      { userId: 'cy', answer: 'no_answer', savedAt: null, preferredDates: [], unavailableDates: [] },
    ]);
    // Silence adds nothing to any day: only the one saved ballot is counted.
    expect(answers.days).toHaveLength(31);
    expect(answers.days.find(d => d.date === '2027-01-16')).toEqual({ date: '2027-01-16', optionId: day(16), preferred: 1, unavailable: 0, available: 1 });
    expect(answers.days.find(d => d.date === '2027-01-03')).toEqual({ date: '2027-01-03', optionId: day(3), preferred: 0, unavailable: 1, available: 0 });
    expect(answers.days.find(d => d.date === '2027-01-09')).toEqual({ date: '2027-01-09', optionId: day(9), preferred: 0, unavailable: 0, available: 1 });
    expect(Math.max(...answers.days.map(d => d.available))).toBe(1);
  });

  it('reports everyone as no answer when nobody saved', async () => {
    const answers = await readDatePickingAnswers(db, auth, POLL, new Date('2026-12-23T00:00:00Z'));
    expect(answers).toMatchObject({ open: false, answered: 0, noAnswer: 3 });
    expect(answers.members.every(m => m.answer === 'no_answer')).toBe(true);
    expect(answers.days.every(d => d.available === 0 && d.preferred === 0 && d.unavailable === 0)).toBe(true);
  });

  it('counts a save with nothing marked as an answer that is available every day', async () => {
    await savePollBallot(POLL, 'ben', { unavailableOptionIds: [], preferredOptionIds: [] }, new Date('2026-12-16T12:00:00Z'));
    const answers = await readDatePickingAnswers(db, auth, POLL);
    expect(answers.members.find(m => m.userId === 'ben')).toMatchObject({ answer: 'saved', preferredDates: [], unavailableDates: [] });
    expect(answers.answered).toBe(1);
    expect(answers.days.every(d => d.available === 1)).toBe(true);
  });

  it('returns no email address', async () => {
    const answers = await readDatePickingAnswers(db, auth, POLL);
    expect(JSON.stringify(answers)).not.toContain('@');
  });

  it('refuses a missing cycle and a ranked poll', async () => {
    await expect(readDatePickingAnswers(db, auth, 'date-picking-2030-01')).rejects.toMatchObject({ status: 404 });
    memory.put('meeting_polls/ranked', { status: 'open', closes_at: null });
    await expect(readDatePickingAnswers(db, auth, 'ranked')).rejects.toMatchObject({ status: 409 });
  });
});

describe('the invitation email', () => {
  const cycle = { id: POLL, target_month: MONTH, closes_at: '2026-12-22T05:00:00.000Z' };

  it('has one button, which opens the month calendar', () => {
    const email = datePickingInviteEmail(cycle);
    expect(email.subject).toBe('Pick your January dates');
    expect(email.calendarUrl).toBe('https://gayiclub.com/dates/2027-01');
    // The button helper is the only source of this style; the shell adds a plain site link and an unsubscribe link.
    expect(email.html.match(/<a [^>]*display:inline-block/g)).toHaveLength(1);
    expect(email.html).toContain('<a href="https://gayiclub.com/dates/2027-01"');
    expect(email.html).toContain('>Pick your dates</a>');
    expect(email.html.match(/href="([^"]+)"/g)!.sort()).toEqual([
      'href="https://gayiclub.com"', 'href="https://gayiclub.com/alerts/unsubscribe"', 'href="https://gayiclub.com/dates/2027-01"',
    ]);
    expect(email.html).toContain('Tuesday, December 22');
    expect(email.text).toContain('Pick your dates: https://gayiclub.com/dates/2027-01');
    expect(email.text).toContain('Unsubscribe from club email: https://gayiclub.com/alerts/unsubscribe');
  });

  it('is built from the poll invitation: same shell, account footer and unsubscribe link, no ranking', () => {
    const calendar = datePickingInviteEmail(cycle).html;
    const ranked = archivedInvite.html;
    const footer = "You're receiving this because you have a Gay I Club account at gayiclub.com.";
    for (const html of [calendar, ranked]) {
      expect(html).toContain(footer);
      expect(html).toContain('href="https://gayiclub.com/alerts/unsubscribe"');
    }
    expect(calendar.split('<body')[0].replace(/<title>.*?<\/title>/, '')).toBe(ranked.split('<body')[0].replace(/<title>.*?<\/title>/, ''));
    expect(calendar).not.toMatch(/rank/i);
  });

  it('leaves the old poll invitation as it was', async () => {
    const path = 'email_reminders/archived-invite';
    memory.put(path, { ...archivedInvite, kind: 'poll_invite', status: 'sent' });
    await queueDatePickingInvites(db, cycle, [{ email: 'member@example.test', user_id: 'member' }], opened);
    const ranked = memory.get(path)!;
    expect(ranked).toEqual({ ...archivedInvite, kind: 'poll_invite', status: 'sent' });
    expect(ranked.subject).toBe('Vote: Next meeting');
    expect(ranked.html).toContain('>Rank the dates</a>');
    expect(ranked.html).toContain('/vote/p');
  });

  it('queues only the recipients it is handed, once each', async () => {
    const now = new Date('2026-12-15T15:00:00Z');
    const first = await queueDatePickingInvites(db, cycle, [
      { email: ' Inbox@Example.com ', user_id: null },
      { email: 'inbox@example.com', user_id: null },
      { email: 'second@example.com', user_id: 'u2' },
      { email: ' ', user_id: null },
    ], now);
    expect(first).toEqual({ queued: 2, skipped: 0 });
    expect(memory.paths('email_reminders')).toEqual([
      `email_reminders/${datePickingInviteQueueId(POLL, 'inbox@example.com')}`,
      `email_reminders/${datePickingInviteQueueId(POLL, 'second@example.com')}`,
    ].sort());
    const row = memory.get(`email_reminders/${datePickingInviteQueueId(POLL, 'second@example.com')}`)!;
    expect(row).toMatchObject({
      kind: DATE_PICKING_INVITE_KIND, poll_id: POLL, event_id: null, recipient_email: 'second@example.com', recipient_user_id: 'u2',
      subject: 'Pick your January dates', status: 'pending', attempts: 0, sent_at: null, error: null,
    });
    expect(adminToIso(row.send_at)).toBe(now.toISOString());
    expect(row.body_html).toContain('https://gayiclub.com/dates/2027-01');
  });

  it('queues nothing new on a retry, even after the first row was sent', async () => {
    await queueDatePickingInvites(db, cycle, [{ email: 'inbox@example.com', user_id: null }]);
    const path = `email_reminders/${datePickingInviteQueueId(POLL, 'inbox@example.com')}`;
    memory.put(path, { ...memory.get(path), status: 'sent' });
    expect(await queueDatePickingInvites(db, cycle, [{ email: 'INBOX@example.com', user_id: null }, { email: 'new@example.com', user_id: null }])).toEqual({ queued: 1, skipped: 1 });
    expect(memory.get(path)!.status).toBe('sent');
    expect(memory.paths('email_reminders')).toHaveLength(2);
  });

  it('queues one row when two callers invite the same address together', async () => {
    let waiting = 0;
    let release!: () => void;
    const both = new Promise<void>(resolve => { release = resolve; });
    memory.afterReads = async () => { waiting += 1; if (waiting >= 2) release(); await both; };
    const results = await Promise.all([
      queueDatePickingInvites(db, cycle, [{ email: 'inbox@example.com', user_id: null }]),
      queueDatePickingInvites(db, cycle, [{ email: 'inbox@example.com', user_id: null }]),
    ]);
    expect(results.map(r => r.queued).sort()).toEqual([0, 1]);
    expect(memory.paths('email_reminders')).toHaveLength(1);
  });

  it('gives each cycle and address its own queue row', () => {
    expect(datePickingInviteQueueId(POLL, 'A@example.com')).toBe(datePickingInviteQueueId(POLL, ' a@example.com'));
    expect(datePickingInviteQueueId(POLL, 'a@example.com')).not.toBe(datePickingInviteQueueId('date-picking-2027-02', 'a@example.com'));
  });
});
