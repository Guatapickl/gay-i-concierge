/**
 * Date picking, organizer side: what starts a month's cycle, the one meeting-end
 * reminder, closing and ranking, the results email to Robert, and the
 * automatic booking (stage 2 of docs/plans/2026-11-25-streamlined-site-plan.md,
 * section 4 "What starts the cycle" and "How the result reaches you", with
 * Robert's answers D1, D2, D3 and D6).
 *
 * Server-only (Firebase Admin SDK). The five-minute scheduler
 * (`pollResultsTick` -> /api/cron/poll-results) calls `runDatePicking`.
 *
 * Every step fires once by identity, so a retry or two overlapping runs
 * cannot send twice:
 *   - one cycle per month: the poll ID is the month (`openDatePicking`);
 *   - one invitation, one reminder and one booking email per cycle and
 *     address: each queue row ID is derived from cycle, kind and address and
 *     created only if absent; a cycle-level marker (`invites_queued_at`,
 *     `meeting_end_queued_at`, `booking_emails_queued_at`) then stops that step
 *     for good, so a member who joins later is not sent a late copy;
 *   - one close: the results row, the booking and the cycle's
 *     `results_queued_at` marker are written in one transaction that first
 *     checks the marker; the meeting ID is derived from the cycle.
 *
 * This does not read `meeting_automation_config/default.enabled`. That switch
 * belongs to the old weekend-only automation, which Robert switched off (D5);
 * date picking replaces it and has its own control, Hold this month (D1).
 */
import { createHash } from 'node:crypto';
import type { Auth } from 'firebase-admin/auth';
import type { Firestore, Transaction } from 'firebase-admin/firestore';
import { adminPayloadOf, adminRowOf } from './firebase/adminDb';
import {
  datePickingBookedEmail, datePickingReminderEmail, datePickingResultsEmail, type DatePickingResultsForEmail,
} from './emailTemplates';
import { clubEmailFrom } from './email';
import { listUnsubscribedEmails } from './meetingReminders';
import { memberDisplayName } from './memberName';
import {
  DATE_PICKING_CONTROLS, DATE_PICKING_INVITE_KIND, DATE_PICKING_REMINDER_KIND, datePickingQueueId,
  openDatePicking, scheduledMeetings, queueDatePickingInvites, readDatePickingAnswers, type DatePickingInviteRecipient,
} from './date-picking';
import { DATE_PICKING_KIND, resolveDatePickingDeadline, isScheduledMeeting, datePickingPollId, dayLabel, isMonth, monthLabel } from './date-picking-days';
import { RESULTS_TOP_DAYS, chooseBooking, rankDatePickingDays, type RankedDay } from './date-picking-ranking';
import { readDatePickingDeadline } from './date-picking-deadline';
import { followingMonth } from './meeting-workflow-dates';
import { PollActionError } from './poll-ballots';
import { pollEventId } from './poll-outcomes';
import { formatPollDeadline, isPollOpen, newYorkDate, newYorkMeetingTime } from './poll-scheduling';
import type { Event, MeetingPoll } from '@/types/supabase';

export { DATE_PICKING_REMINDER_KIND, datePickingQueueId } from './date-picking';
export { reminderDueAt } from './date-picking-days';
export const DATE_PICKING_RESULTS_KIND = 'date_picking_results';
export const DATE_PICKING_BOOKED_KIND = 'date_picking_booked';

/** Same title the site's existing meetings carry (docs/launch/meeting-details-2026-11-25.md). */
export const BOOKED_MEETING_TITLE = 'Gay I Club Meeting';

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://gayiclub.com';
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const nonempty = (value: unknown): string | undefined => (typeof value === 'string' && value.trim() ? value.trim() : undefined);

export type DatePickingCycle = MeetingPoll & {
  ballot_revision?: number;
  started_by?: 'automatic' | 'send_now' | null;
  invites_count?: number;
  mail_awaiting_sender?: boolean;
  reminder_queued_at?: string | null;
  meeting_end_count?: number;
  results_queued_at?: string | null;
  booking_emails_queued_at?: string | null;
  booking_emails_count?: number;
};
type Config = { ownerUid?: string; defaultMeetingTime?: string; defaultMeetingLocation?: string };
type EventRow = { id: string; event_datetime: string; end_datetime?: string | null };

const controls = (db: Firestore) => db.collection(DATE_PICKING_CONTROLS);
const resultsCollection = (db: Firestore) => db.collection('date_picking_results');

export function datePickingResultsQueueId(pollId: string): string {
  return `date-picking-results-${hash(pollId).slice(0, 40)}`;
}

/** The New York calendar month of an instant, `YYYY-MM`. */
function newYorkMonth(instant: Date | string): string {
  return newYorkDate(typeof instant === 'string' ? instant : instant.toISOString()).slice(0, 7);
}

// ---------------------------------------------------------------------------
// Who is emailed
// ---------------------------------------------------------------------------

type Account = { uid: string; email: string | null; displayName: string | null; disabled: boolean };

async function listAccounts(auth: Auth): Promise<Account[]> {
  const out: Account[] = [];
  let pageToken: string | undefined;
  do {
    const page = await auth.listUsers(1000, pageToken);
    for (const user of page.users) {
      const email = typeof user.email === 'string' && user.email.includes('@') ? user.email.trim().toLowerCase() : null;
      out.push({ uid: user.uid, email, displayName: nonempty(user.displayName) ?? null, disabled: !!user.disabled });
    }
    pageToken = page.pageToken;
  } while (pageToken);
  return out;
}

/**
 * Everyone date picking emails: every enabled account with an email address,
 * minus members who unsubscribed from club email. Robert is included (D3).
 * Source: the plan's section 4, "'Everyone' is every account with an email
 * address, minus members who unsubscribed from club email. You are included."
 */
export async function datePickingAudience(db: Firestore, auth: Auth): Promise<{ recipients: DatePickingInviteRecipient[]; unsubscribed: number }> {
  const byEmail = new Map<string, string>();
  for (const account of await listAccounts(auth)) {
    if (account.email && !account.disabled && !byEmail.has(account.email)) byEmail.set(account.email, account.uid);
  }
  const unsubscribed = await listUnsubscribedEmails(db, [...byEmail.keys()]);
  const recipients = [...byEmail].filter(([email]) => !unsubscribed.has(email)).map(([email, user_id]) => ({ email, user_id })).sort((a, b) => a.email.localeCompare(b.email));
  return { recipients, unsubscribed: unsubscribed.size };
}

/** Queue one row per address, each created only if absent. */
async function queueRows(db: Firestore, pollId: string, kind: string, recipients: DatePickingInviteRecipient[], mail: { subject: string; html: string; text: string }, now: Date, eventId: string | null = null): Promise<number> {
  let queued = 0;
  for (const recipient of recipients) {
    const email = recipient.email.trim().toLowerCase();
    const ref = db.collection('email_reminders').doc(datePickingQueueId(pollId, kind, email));
    const created = await db.runTransaction(async tx => {
      if ((await tx.get(ref)).exists) return false;
      // A move supersedes the original booking email, including an interrupted batch.
      if (eventId && (await tx.get(db.collection('events').doc(eventId))).data()?.schedule_id) return false;
      tx.create(ref, adminPayloadOf({
        poll_id: pollId, event_id: eventId, recipient_email: email, recipient_user_id: recipient.user_id,
        kind, subject: mail.subject, body_html: mail.html, body_text: mail.text,
        send_at: now.toISOString(), sent_at: null, status: 'pending', error: null, attempts: 0, created_at: now.toISOString(),
      }));
      return true;
    });
    if (created) queued += 1;
  }
  return queued;
}

async function readCycle(db: Firestore, pollId: string): Promise<DatePickingCycle | null> {
  const snap = await db.collection('meeting_polls').doc(pollId).get();
  if (!snap.exists) return null;
  const cycle = adminRowOf<DatePickingCycle>(snap);
  return cycle.kind === DATE_PICKING_KIND ? cycle : null;
}

// A contending worker can commit while our transaction is being aborted,
// or the acknowledgement can be lost. Each marker is atomic with the whole
// batch. Count a confirmed commit as a replay and surface every other failure.
async function commitCycleBatch<T>(
  db: Firestore, pollId: string, marker: 'meeting_end_queued_at' | 'results_queued_at',
  apply: (tx: Transaction) => Promise<T>,
): Promise<T | null> {
  try {
    return await db.runTransaction(apply);
  } catch (error) {
    if ((await readCycle(db, pollId))?.[marker]) return null;
    throw error;
  }
}

async function listCycles(db: Firestore): Promise<DatePickingCycle[]> {
  const snap = await db.collection('meeting_polls').where('kind', '==', DATE_PICKING_KIND).get();
  return snap.docs.map(d => adminRowOf<DatePickingCycle>(d)).sort((a, b) => String(a.target_month).localeCompare(String(b.target_month)));
}

// ---------------------------------------------------------------------------
// Starting a cycle (D1)
// ---------------------------------------------------------------------------

/**
 * Queue the invitation to everyone, once per cycle. After the marker is set
 * this never queues again, even for a member who joined since.
 */
async function queueCycleInvites(db: Firestore, auth: Auth, pollId: string, now: Date): Promise<number> {
  const cycle = await readCycle(db, pollId);
  if (!cycle || cycle.status !== 'open' || cycle.results_queued_at || cycle.invites_queued_at) return 0;
  cycle.closes_at = resolveDatePickingDeadline(await readEvents(db), cycle.target_month!, cycle).closesAt;
  const pollRef = db.collection('meeting_polls').doc(pollId);
  if (!isPollOpen(cycle, now.getTime())) {
    await pollRef.update({ invites_queued_at: now.toISOString(), invites_count: 0, invites_skipped: 'closed_before_invitations' });
    return 0;
  }
  const { recipients } = await datePickingAudience(db, auth);
  const { queued } = await queueDatePickingInvites(db, { id: pollId, target_month: cycle.target_month!, closes_at: cycle.closes_at }, recipients, now);
  await pollRef.update({ invites_queued_at: now.toISOString(), invites_count: recipients.length });
  return queued;
}

export type StartResult = { month: string; pollId: string; created: boolean; held: boolean; invitesQueued: number; closesAt: string | null; days: number };

/**
 * Open the month's calendar and email everyone. Safe to call again: it starts nothing twice.
 * The automatic start re-checks Robert's hold inside the creating transaction
 * (`respectHold`), so a hold saved after the scheduler planned its run still
 * stops it. Send it now is an explicit organizer action and ignores the hold.
 */
export async function startDatePicking(db: Firestore, auth: Auth, args: { month: string; now: Date; actorUid: string | null; trigger: 'automatic' | 'send_now'; sourceEventId?: string | null }): Promise<StartResult> {
  const opened = await openDatePicking(db, { month: args.month, openedAt: args.now, createdBy: args.actorUid, startedBy: args.trigger, sourceEventId: args.sourceEventId ?? null, respectHold: args.trigger === 'automatic' });
  const invitesQueued = opened.held ? 0 : await queueCycleInvites(db, auth, opened.pollId, args.now);
  return { month: args.month, pollId: opened.pollId, created: opened.created, held: opened.held, invitesQueued, closesAt: opened.closesAt, days: opened.days.length };
}

export type StartSkip = { month: string; eventId: string; reason: 'past_month' | 'too_late' | 'meeting_already_booked' | 'already_started' | 'held' };
export type StartPlan = { start: { month: string; sourceEventId: string }[]; skipped: StartSkip[] };

/** The next eligible scheduler run opens the calendar as soon as its meeting date is known. */
export function planAutomaticStarts(input: { events: EventRow[]; cycleMonths: Set<string>; heldMonths: Set<string>; now: Date }): StartPlan {
  const today = newYorkDate(input.now.toISOString());
  const current = today.slice(0, 7);
  const scheduled = scheduledMeetings(input.events);
  const booked = new Set([...scheduled.values()].map(event => newYorkMonth(event.event_datetime)));
  const start: StartPlan['start'] = [];
  const skipped: StartSkip[] = [];
  for (const [month, event] of scheduled) {
    const reason: StartSkip['reason'] | null = month < current ? 'past_month'
      : booked.has(month) ? 'meeting_already_booked'
      : input.cycleMonths.has(month) ? 'already_started'
      // Discovery is for scheduled meetings. A historical import or the old
      // meeting-end trigger must not launch a missed invitation campaign.
      // Existing open votes are reconciled separately and keep accepting ballots.
      : newYorkDate(event.event_datetime) < today ? 'too_late'
      : input.heldMonths.has(month) ? 'held' : null;
    if (reason) skipped.push({ month, eventId: event.id, reason });
    else start.push({ month, sourceEventId: event.id });
  }
  return { start, skipped };
}

async function readHeldMonths(db: Firestore): Promise<Set<string>> {
  const snap = await controls(db).where('held', '==', true).get();
  return new Set(snap.docs.map(d => d.id).filter(isMonth));
}

async function readEvents(db: Firestore): Promise<EventRow[]> {
  const snap = await db.collection('events').get();
  return snap.docs.map(d => adminRowOf<EventRow>(d));
}

async function reconcileCycleDeadline(db: Firestore, cycle: DatePickingCycle, events: EventRow[], now: Date) {
  if (cycle.status !== 'open' || cycle.results_queued_at) return cycle;
  const deadline = resolveDatePickingDeadline(events, cycle.target_month!, cycle);
  if (deadline.closesAt === cycle.closes_at && deadline.eventId === cycle.deadline_event_id && cycle.source_event_id !== undefined
    && deadline.reminderAt === cycle.reminder_due_at && !cycle.reminder_needs_sync) return cycle;
  const updated = await openDatePicking(db, { month: cycle.target_month!, openedAt: now, createdBy: null });
  return { ...cycle, closes_at: updated.closesAt };
}

export async function runAutomaticStarts(db: Firestore, auth: Auth, now: Date) {
  const [events, cycles, held] = await Promise.all([readEvents(db), listCycles(db), readHeldMonths(db)]);
  const plan = planAutomaticStarts({ events, cycleMonths: new Set(cycles.map(c => c.target_month!).filter(Boolean)), heldMonths: held, now });
  const started: StartResult[] = [];
  const skipped = [...plan.skipped];
  for (const item of plan.start) {
    const result = await startDatePicking(db, auth, { month: item.month, now, actorUid: null, trigger: 'automatic', sourceEventId: item.sourceEventId });
    // Held between the plan and the creating transaction: nothing was created or sent.
    if (result.held) skipped.push({ month: item.month, eventId: item.sourceEventId, reason: 'held' });
    else started.push(result);
  }
  let resumed = 0;
  for (const cycle of cycles) {
    if (cycle.status !== 'open' || cycle.results_queued_at || !isMonth(cycle.target_month) || cycle.target_month < newYorkMonth(now)) continue;
    await reconcileCycleDeadline(db, cycle, events, now);
    if (cycle.mail_awaiting_sender) await releaseStagedMail(db, cycle.id);
    if (!cycle.invites_queued_at) resumed += await queueCycleInvites(db, auth, cycle.id, now);
  }
  return { started, skipped, resumedInvites: resumed };
}

/** During rollout the old worker can already serve the calendar. Only this
 * scheduler releases its prepared mail to the worker with the club sender. */
async function releaseStagedMail(db: Firestore, pollId: string) {
  if (!/^(?:Gay I Club|"Gay I Club")\s*</.test(clubEmailFrom())) return;
  const ref = db.collection('meeting_polls').doc(pollId);
  await db.runTransaction(async tx => {
    const poll = await tx.get(ref);
    if (!poll.data()?.mail_awaiting_sender || poll.data()?.status !== 'open' || poll.data()?.results_queued_at) return;
    const rows = await tx.get(db.collection('email_reminders').where('poll_id', '==', pollId));
    for (const row of rows.docs) {
      if (row.data().status === 'awaiting_club_sender' && row.data().kind === DATE_PICKING_INVITE_KIND && !row.data().sent_at) {
        tx.update(row.ref, { status: 'pending' });
      }
    }
    tx.update(ref, { mail_awaiting_sender: false });
  });
}

// ---------------------------------------------------------------------------
// Organizer controls (D1): Send it now, Hold this month
// ---------------------------------------------------------------------------

/** Start a month's cycle early. An explicit organizer action, so it starts even when the month is held. */
export async function sendDatePickingNow(db: Firestore, auth: Auth, month: string, actorUid: string, now = new Date()): Promise<StartResult> {
  if (!isMonth(month)) throw new PollActionError('Choose a month as YYYY-MM.');
  if (month < newYorkMonth(now)) throw new PollActionError(`${monthLabel(month)} has already passed.`, 409);
  return startDatePicking(db, auth, { month, now, actorUid, trigger: 'send_now' });
}

/** Hold or release a month. A hold stops the automatic start; it does not undo a cycle that already started. */
export async function setDatePickingHold(db: Firestore, month: string, held: boolean, actorUid: string, now = new Date()): Promise<{ month: string; held: boolean; alreadyStarted: boolean }> {
  if (!isMonth(month)) throw new PollActionError('Choose a month as YYYY-MM.');
  // One transaction that reads the cycle and writes the hold, serialized with the
  // automatic start (which reads the hold when it creates the cycle): either the
  // hold lands first and no cycle is created, or the cycle exists and this says so.
  const holdRef = controls(db).doc(month);
  const pollRef = db.collection('meeting_polls').doc(datePickingPollId(month));
  const alreadyStarted = await db.runTransaction(async tx => {
    const [cycle] = await Promise.all([tx.get(pollRef), tx.get(holdRef)]);
    tx.set(holdRef, { month, held, updated_by: actorUid, updated_at: now.toISOString(), ...(held ? { held_at: now.toISOString() } : { released_at: now.toISOString() }) }, { merge: true });
    return cycle.exists && cycle.data()?.kind === DATE_PICKING_KIND;
  });
  return { month, held, alreadyStarted };
}

export type OrganizerOverview = {
  /** The month the next automatic start would open: the month after the latest meeting. */
  nextMonth: string;
  nextMonthLabel: string;
  nextMonthHeld: boolean;
  nextMonthCycle: CycleSummary | null;
  /** Cutoff from the meeting in the preceding month. */
  scheduledCutoff: string | null;
  cycles: CycleSummary[];
};
export type CycleSummary = {
  month: string; label: string; pollId: string; status: 'open' | 'closed'; startedBy: string | null;
  openedAt: string | null; closesAt: string | null; invitesCount: number | null;
  reminderDueAt: string | null; reminderQueuedAt: string | null; remindersCount: number | null;
  resultsQueuedAt: string | null; resultStatus: string | null; eventId: string | null;
};

function summarizeCycle(cycle: DatePickingCycle, now: Date): CycleSummary {
  return {
    month: cycle.target_month!, label: monthLabel(cycle.target_month!), pollId: cycle.id,
    status: isPollOpen(cycle, now.getTime()) ? 'open' : 'closed', startedBy: cycle.started_by ?? null,
    openedAt: cycle.opened_at ?? null, closesAt: cycle.closes_at, invitesCount: cycle.invites_count ?? null,
    reminderDueAt: cycle.reminder_due_at ?? null,
    reminderQueuedAt: cycle.meeting_end_queued_at ?? (cycle.status === 'closed' ? cycle.reminder_queued_at ?? null : null),
    remindersCount: cycle.meeting_end_count ?? null,
    resultsQueuedAt: cycle.results_queued_at ?? null,
    resultStatus: cycle.result_status ?? null, eventId: cycle.event_id ?? null,
  };
}

export async function datePickingOverview(db: Firestore, now = new Date()): Promise<OrganizerOverview> {
  const [events, cycles, held] = await Promise.all([readEvents(db), listCycles(db), readHeldMonths(db)]);
  const dated = events.filter(isScheduledMeeting).sort((a, b) => Date.parse(a.event_datetime) - Date.parse(b.event_datetime));
  const latest = dated[dated.length - 1];
  const nextMonth = latest ? followingMonth(newYorkDate(latest.event_datetime)) : followingMonth(newYorkDate(now.toISOString()));
  const cycle = cycles.find(c => c.target_month === nextMonth) ?? null;
  const summary = (c: DatePickingCycle) => {
    if (c.status === 'closed') return summarizeCycle(c, now);
    const deadline = resolveDatePickingDeadline(events, c.target_month!, c);
    return summarizeCycle({ ...c, closes_at: deadline.closesAt, reminder_due_at: deadline.reminderAt }, now);
  };
  const nextMonthCycle = cycle ? summary(cycle) : null;
  const scheduledCutoff = nextMonthCycle ? nextMonthCycle.closesAt : resolveDatePickingDeadline(events, nextMonth, {}).closesAt;
  return {
    nextMonth, nextMonthLabel: monthLabel(nextMonth), nextMonthHeld: held.has(nextMonth),
    nextMonthCycle,
    scheduledCutoff,
    cycles: cycles.map(summary).reverse(),
  };
}

// ---------------------------------------------------------------------------
// The meeting-end reminder
// ---------------------------------------------------------------------------

function reminderDue(cycle: DatePickingCycle, deadline: ReturnType<typeof resolveDatePickingDeadline>, now: Date) {
  if (cycle.status !== 'open' || cycle.results_queued_at || cycle.meeting_end_queued_at || cycle.mail_awaiting_sender
    || !cycle.invites_queued_at || !deadline.reminderAt || !deadline.closesAt) return false;
  const end = Date.parse(deadline.reminderAt);
  // A late opening or recovered invitation batch must not also trigger a reminder.
  return Date.parse(cycle.invites_queued_at) < end && end <= now.getTime() && now.getTime() < Date.parse(deadline.closesAt);
}

/** Commit the audience and its marker together. A competing tick, ballot,
 * unsubscribe or schedule edit conflicts with these reads and forces a retry. */
async function queueMeetingEnd(db: Firestore, auth: Auth, pollId: string, now: Date) {
  const poll = db.collection('meeting_polls').doc(pollId);
  const { recipients } = await datePickingAudience(db, auth);
  return commitCycleBatch(db, pollId, 'meeting_end_queued_at', async tx => {
    const snapshot = await tx.get(poll);
    if (!snapshot.exists) return null;
    const cycle = adminRowOf<DatePickingCycle>(snapshot);
    if (cycle.kind !== DATE_PICKING_KIND || !isMonth(cycle.target_month) || cycle.meeting_end_queued_at) return null;
    const deadline = await readDatePickingDeadline(tx, db, cycle.target_month, cycle);
    if (!reminderDue(cycle, deadline, now)) return null;
    // Keep one query in flight. If contention aborts the transaction, the SDK
    // needs the original lock error to retry, without any later reads on it.
    const ballots = await tx.get(db.collection('meeting_poll_ballots').where('poll_id', '==', pollId));
    const unsubscribed = await listUnsubscribedEmails(db, recipients.map(r => r.email), tx);
    const rows = await tx.get(db.collection('email_reminders').where('poll_id', '==', pollId));
    const saved = new Set(ballots.docs.map(d => d.data().user_id));
    const existing = new Set(rows.docs.map(d => d.id));
    const mail = datePickingReminderEmail({ target_month: cycle.target_month, closes_at: deadline.closesAt });
    let queued = 0;
    for (const { email, user_id } of recipients) {
      if (!user_id || saved.has(user_id) || unsubscribed.has(email)) continue;
      const id = datePickingQueueId(pollId, DATE_PICKING_REMINDER_KIND, email);
      if (existing.has(id)) continue;
      tx.create(db.collection('email_reminders').doc(id), adminPayloadOf({
        poll_id: pollId, event_id: null, recipient_email: email, recipient_user_id: user_id,
        kind: DATE_PICKING_REMINDER_KIND, subject: mail.subject, body_html: mail.html, body_text: mail.text,
        send_at: deadline.reminderAt, sent_at: null, status: 'pending', error: null, attempts: 0, created_at: now,
      }));
      queued++;
    }
    tx.update(poll, { meeting_end_queued_at: now.toISOString(), meeting_end_count: queued });
    return queued;
  });
}

type CycleFailure = { pollId: string; error: string };
async function perCycle(failures: CycleFailure[], pollId: string, fn: () => Promise<void>) {
  try { await fn(); } catch (error) { failures.push({ pollId, error: error instanceof Error ? error.message : String(error) }); }
}

export async function runDatePickingReminders(db: Firestore, auth: Auth, now: Date) {
  const out = { cycles: 0, queued: 0, failures: [] as CycleFailure[] };
  const [cycles, events] = await Promise.all([listCycles(db), readEvents(db)]);
  for (const cycle of cycles) {
    if (cycle.status !== 'open' || !isMonth(cycle.target_month)) continue;
    if (!reminderDue(cycle, resolveDatePickingDeadline(events, cycle.target_month, cycle), now)) continue;
    await perCycle(out.failures, cycle.id, async () => {
      const queued = await queueMeetingEnd(db, auth, cycle.id, now);
      if (queued === null) return;
      out.queued += queued;
      out.cycles++;
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Closing, results and the automatic booking (D2, D3, D6)
// ---------------------------------------------------------------------------

export type ResultsDay = RankedDay & { label: string; cannotMake: string[] };
export type DatePickingResults = {
  month: string;
  label: string;
  pollId: string;
  open: boolean;
  closesAt: string | null;
  answered: number;
  members: number;
  noAnswer: string[];
  /** Every day still in the running, best first. */
  ranked: ResultsDay[];
  top: ResultsDay[];
  droppedByOrganizer: ResultsDay[];
  booking: { kind: 'booked'; eventId: string; when: string; location: string; rescheduled?: boolean } | { kind: 'not_booked'; reason: string } | { kind: 'pending' };
};

/** Names for the organizer: profile name, then sign-in display name, then the address, so Robert can tell who it is. */
async function organizerNames(db: Firestore, accounts: Account[], uids: string[]): Promise<Map<string, string>> {
  const byUid = new Map(accounts.map(a => [a.uid, a]));
  const names = new Map<string, string>();
  for (const uid of new Set(uids)) {
    const profile = await db.collection('user_profiles').doc(uid).get();
    const fullName = profile.exists ? nonempty(profile.data()?.full_name) : undefined;
    const account = byUid.get(uid);
    names.set(uid, fullName ?? account?.displayName ?? account?.email ?? memberDisplayName(null));
  }
  return names;
}

const NOT_BOOKED_REASON = {
  no_answers: 'No member saved an answer, so there is no result to book.',
  no_day_left: 'Every offered day was one you marked unavailable.',
  nobody_available: 'Not one member who answered can make any remaining day.',
  needs_defaults: 'The saved meeting time or place is missing or invalid, so the meeting could not be created. Set them, then create the meeting for the top day by hand.',
} as const;

/** Rank a cycle's answers with names. Read-only. */
export async function computeDatePickingResults(db: Firestore, auth: Auth, month: string, now = new Date()): Promise<DatePickingResults & { organizerUid: string | null; bookingDay: ResultsDay | null; notBookedReason: keyof typeof NOT_BOOKED_REASON | null; ballotRevision: number }> {
  if (!isMonth(month)) throw new PollActionError('Choose a month as YYYY-MM.');
  const pollId = datePickingPollId(month);
  const [cycle, configSnap, accounts] = await Promise.all([
    readCycle(db, pollId), db.collection('meeting_automation_config').doc('default').get(), listAccounts(auth),
  ]);
  if (!cycle) throw new PollActionError(`No date picking for ${monthLabel(month)}.`, 404);
  const config = (configSnap.data() || {}) as Config;
  const organizerUid = nonempty(config.ownerUid) ?? null;
  const answers = await readDatePickingAnswers(db, auth, pollId, now);
  const ranking = rankDatePickingDays(answers.days, answers.members, organizerUid);
  const noAnswerIds = answers.members.filter(m => m.answer === 'no_answer').map(m => m.userId);
  const names = await organizerNames(db, accounts, [...noAnswerIds, ...ranking.ranked.concat(ranking.droppedByOrganizer).flatMap(d => d.unavailableUserIds)]);
  const withNames = (day: RankedDay): ResultsDay => ({ ...day, label: dayLabel(day.date), cannotMake: day.unavailableUserIds.map(uid => names.get(uid)!).sort((a, b) => a.localeCompare(b)) });
  const ranked = ranking.ranked.map(withNames);
  const choice = chooseBooking(ranking, answers.answered);
  const bookingDay = choice.kind === 'book' ? ranked[0] : null;
  const notBookedReason = choice.kind === 'book' ? null : choice.kind;
  let booking: DatePickingResults['booking'] = { kind: 'pending' };
  if (cycle.event_id) {
    const event = await db.collection('events').doc(cycle.event_id).get();
    const row = event.exists ? adminRowOf<Event>(event) : null;
    booking = row ? { kind: 'booked', eventId: row.id, when: formatPollDeadline(row.event_datetime), location: row.location ?? '', ...(row.schedule_id ? { rescheduled: true } : {}) } : { kind: 'not_booked', reason: 'The booked meeting could not be found.' };
  } else if (cycle.results_queued_at) {
    booking = { kind: 'not_booked', reason: NOT_BOOKED_REASON[(cycle.result_status as keyof typeof NOT_BOOKED_REASON)] ?? 'Nothing was booked.' };
  }
  return {
    month, label: monthLabel(month), pollId, open: answers.open, closesAt: answers.closesAt,
    answered: answers.answered, members: answers.members.length,
    noAnswer: noAnswerIds.map(uid => names.get(uid)!).sort((a, b) => a.localeCompare(b)),
    ranked, top: ranked.slice(0, RESULTS_TOP_DAYS), droppedByOrganizer: ranking.droppedByOrganizer.map(withNames),
    booking, organizerUid, bookingDay, notBookedReason,
    // Read with the cycle, before the ballots: every ballot save bumps it, so a
    // close that finds a different value knows a ballot landed after this ranking.
    ballotRevision: Number(cycle.ballot_revision || 0),
  };
}

/**
 * How many times closing re-ranks when ballots keep landing during the close.
 * Source: the provider's own default for a transaction, Firestore
 * `DEFAULT_MAX_TRANSACTION_ATTEMPTS` = 5 ("maxAttempts ... Defaults to 5",
 * @google-cloud/firestore types). If it is still changing after that, the
 * cycle stays open and the next scheduler run closes it.
 */
const CLOSE_ATTEMPTS = 5;

/**
 * Close one cycle: rank, book the top day from the saved defaults, queue
 * Robert's results email, all in one transaction guarded by
 * `results_queued_at`.
 *
 * The ranking is read before the transaction, so the transaction checks that
 * the cycle's `ballot_revision` is still the one the ranking was read at. A
 * ballot save started just before the deadline can commit after the ranking
 * read (its open check uses its own request time); it bumps the revision, and
 * the close then re-ranks with it included. Once the close commits, the cycle
 * is `closed` and every later save is refused, so the stored ranking, the
 * results email and the booking always include every accepted ballot.
 */
async function closeCycle(db: Firestore, auth: Auth, cycle: DatePickingCycle, now: Date) {
  for (let attempt = 0; attempt < CLOSE_ATTEMPTS; attempt++) {
    const result = await closeCycleOnce(db, auth, cycle, now);
    if (result !== 'ballots_changed') return result;
  }
  throw new PollActionError('Answers were still being saved while voting closed; the next scheduler run will close it.', 409);
}

async function closeCycleOnce(db: Firestore, auth: Auth, cycle: DatePickingCycle, now: Date) {
  const results = await computeDatePickingResults(db, auth, cycle.target_month!, now);
  const config = ((await db.collection('meeting_automation_config').doc('default').get()).data() || {}) as Config;
  if (!results.organizerUid) throw new PollActionError('Configure meeting_automation_config/default.ownerUid so the results can reach the organizer.', 409);
  const accounts = await listAccounts(auth);
  const organizerEmail = accounts.find(a => a.uid === results.organizerUid)?.email;
  if (!organizerEmail) throw new PollActionError('The configured organizer needs an email address.', 409);

  const time = nonempty(config.defaultMeetingTime);
  const location = nonempty(config.defaultMeetingLocation);
  let instant: string | null = null;
  let outcome: string = results.notBookedReason ?? 'scheduled';
  if (results.bookingDay) {
    try { instant = time ? newYorkMeetingTime(results.bookingDay.date, time) : null; } catch { instant = null; }
    if (!instant || !location || Date.parse(instant) <= now.getTime()) { instant = null; outcome = 'needs_defaults'; }
  }
  const eventRef = db.collection('events').doc(pollEventId(cycle.id));
  const event: Event | null = instant && location ? {
    id: eventRef.id, title: BOOKED_MEETING_TITLE, description: null, event_datetime: instant, location, created_at: now.toISOString(), updated_at: now.toISOString(),
  } : null;
  const emailInput: DatePickingResultsForEmail = {
    target_month: results.month,
    top: results.top.map(d => ({ label: d.label, available: d.available, preferred: d.preferred, unavailable: d.unavailable, cannotMake: d.cannotMake })),
    answered: results.answered, members: results.members, noAnswer: results.noAnswer,
    droppedByOrganizer: results.droppedByOrganizer.map(d => d.label),
    booking: event ? { kind: 'booked', when: formatPollDeadline(event.event_datetime), location: event.location!, eventUrl: `${SITE_URL}/events/${encodeURIComponent(event.id)}` }
      : { kind: 'not_booked', reason: NOT_BOOKED_REASON[outcome as keyof typeof NOT_BOOKED_REASON] ?? 'Nothing was booked.' },
  };
  const mail = datePickingResultsEmail(emailInput);
  const pollRef = db.collection('meeting_polls').doc(cycle.id);
  const queueRef = db.collection('email_reminders').doc(datePickingResultsQueueId(cycle.id));
  const resultRef = resultsCollection(db).doc(cycle.id);
  return commitCycleBatch(db, cycle.id, 'results_queued_at', async tx => {
    const [pollSnap, eventSnap, queueSnap, resultSnap] = await Promise.all([tx.get(pollRef), tx.get(eventRef), tx.get(queueRef), tx.get(resultRef)]);
    const current = adminRowOf<DatePickingCycle>(pollSnap);
    if (!pollSnap.exists || current.status !== 'open' || current.results_queued_at) return null;
    const deadline = await readDatePickingDeadline(tx, db, cycle.target_month!, current);
    if (!deadline.closesAt || Date.parse(deadline.closesAt) > now.getTime()) return null;
    // A different cutoff changes room notice and the ranked days. Reconcile
    // before a later tick retries; never finalize from outdated eligibility.
    if (current.closes_at !== deadline.closesAt || results.closesAt !== deadline.closesAt) return null;
    // A ballot committed after the ranking was read: rank again with it included.
    if (Number(current.ballot_revision || 0) !== results.ballotRevision) return 'ballots_changed' as const;
    // A meeting with this cycle's ID that the cycle does not point to is an orphan: never reassign it silently.
    if (event && eventSnap.exists) throw new PollActionError('A meeting already exists for this date picking; review it before closing.', 409);
    if (event) tx.create(eventRef, adminPayloadOf({ ...event, source_poll_id: cycle.id }));
    if (!resultSnap.exists) tx.create(resultRef, { ...emailInput, pollId: cycle.id, outcome, ranked: results.ranked.map(d => ({ date: d.date, available: d.available, preferred: d.preferred, unavailable: d.unavailable, cannotMake: d.cannotMake })), createdAt: now.toISOString() });
    if (!queueSnap.exists) tx.create(queueRef, adminPayloadOf({
      poll_id: cycle.id, event_id: event?.id ?? null, recipient_email: organizerEmail, recipient_user_id: results.organizerUid,
      kind: DATE_PICKING_RESULTS_KIND, subject: mail.subject, body_html: mail.html, body_text: mail.text,
      send_at: now.toISOString(), sent_at: null, status: 'pending', error: null, attempts: 0, created_at: now.toISOString(),
    }));
    tx.update(pollRef, adminPayloadOf({
      status: 'closed', deadline_event_id: deadline.eventId, reminder_due_at: deadline.reminderAt, result_status: outcome, results_queued_at: now.toISOString(), updated_at: now.toISOString(),
      selected_option_id: event ? results.bookingDay!.optionId : null, event_id: event?.id ?? null,
      ballot_revision: Number(current.ballot_revision || 0) + 1,
    }));
    return { booked: !!event, eventId: event?.id ?? null, outcome };
  });
}

/** Email members the booked date, once per cycle. */
async function queueBookingEmails(db: Firestore, auth: Auth, pollId: string, now: Date): Promise<number> {
  const cycle = await readCycle(db, pollId);
  if (!cycle || !cycle.event_id || cycle.booking_emails_queued_at) return 0;
  const eventSnap = await db.collection('events').doc(cycle.event_id).get();
  if (!eventSnap.exists) return 0;
  const event = adminRowOf<Event>(eventSnap);
  if (!isScheduledMeeting(event) || Date.parse(event.event_datetime) <= now.getTime()) return 0;
  const { recipients } = await datePickingAudience(db, auth);
  const queued = await queueRows(db, pollId, DATE_PICKING_BOOKED_KIND, recipients, datePickingBookedEmail(event), now, event.id);
  await db.collection('meeting_polls').doc(pollId).update({ booking_emails_queued_at: now.toISOString(), booking_emails_count: recipients.length });
  return queued;
}

export async function runDatePickingCloses(db: Firestore, auth: Auth, now: Date) {
  const out = { closed: 0, booked: 0, bookingEmailsQueued: 0, failures: [] as CycleFailure[] };
  const [cycles, events] = await Promise.all([listCycles(db), readEvents(db)]);
  for (const saved of cycles) {
    // Never replay a past month's results or recover a historical booking email.
    if (!isMonth(saved.target_month) || saved.target_month < newYorkMonth(now)) continue;
    // One cycle's failure (a missing organizer, a stray meeting) is reported and does not stop later months closing.
    await perCycle(out.failures, saved.id, async () => {
      const cycle = await reconcileCycleDeadline(db, saved, events, now);
      const due = cycle.status === 'open' && !cycle.results_queued_at && !!cycle.closes_at && Date.parse(cycle.closes_at) <= now.getTime();
      if (due) {
        const result = await closeCycle(db, auth, cycle, now);
        if (result) { out.closed += 1; out.booked += Number(result.booked); }
      }
      // Also finishes a booking email run that an earlier tick did not complete.
      out.bookingEmailsQueued += await queueBookingEmails(db, auth, cycle.id, now);
    });
  }
  return out;
}

/** One scheduler tick: start, remind, close. Each step's failure is reported without stopping the others. */
export async function runDatePicking(db: Firestore, auth: Auth, now = new Date()) {
  const errors: { step: string; error: string }[] = [];
  const step = async <T>(name: string, fn: () => Promise<T>): Promise<T | null> => {
    try { return await fn(); } catch (error) { errors.push({ step: name, error: error instanceof Error ? error.message : String(error) }); return null; }
  };
  const starts = await step('start', () => runAutomaticStarts(db, auth, now));
  const reminders = await step('remind', () => runDatePickingReminders(db, auth, now));
  const closes = await step('close', () => runDatePickingCloses(db, auth, now));
  // A booking just established another meeting date. Open its next vote in
  // this tick. This pass only starts votes; it cannot close or book recursively.
  const afterBooking = closes?.booked ? await step('start after booking', () => runAutomaticStarts(db, auth, now)) : null;
  const started = [...(starts?.started ?? []), ...(afterBooking?.started ?? [])];
  for (const [name, result] of [['remind', reminders], ['close', closes]] as const) {
    for (const failure of result?.failures ?? []) errors.push({ step: `${name} ${failure.pollId}`, error: failure.error });
  }
  return {
    started: started.map(s => ({ month: s.month, created: s.created, invitesQueued: s.invitesQueued })),
    skipped: starts?.skipped ?? [],
    resumedInvites: (starts?.resumedInvites ?? 0) + (afterBooking?.resumedInvites ?? 0),
    reminders, closes, errors,
  };
}
