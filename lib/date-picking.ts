/**
 * Date picking, server side: opening a month's calendar, reading the answers
 * the organizer side will rank, and queueing the invitation.
 *
 * Server-only (Firebase Admin SDK). The ballot itself is saved by
 * `savePollBallot` in lib/poll-ballots.ts, the same transaction the ranked
 * polls use.
 *
 * Nothing in this file decides who is invited or when a cycle starts: the
 * organizer side (lib/date-picking-organizer.ts) does that.
 * `queueDatePickingInvites` only writes the rows it is handed.
 */
import { createHash } from 'node:crypto';
import type { Auth } from 'firebase-admin/auth';
import type { Firestore } from 'firebase-admin/firestore';
import { adminPayloadOf, adminRowOf } from './firebase/adminDb';
import { datePickingInviteEmail } from './emailTemplates';
import { listAccountEmails } from './meetingReminders';
import { PollActionError } from './poll-ballots';
import { isPollOpen, newYorkDate } from './poll-scheduling';
import { dateLabel, pollDateTimestamp } from './meeting-workflow-dates';
import {
  DATE_PICKING_KIND, ROOM_BOOKING_LEAD_DAYS, closesAtFor, datePickingOptionId, datePickingPollId,
  isMonth, monthLabel, offeredDays,
} from './date-picking-days';
import type { MeetingPoll, MeetingPollBallot, MeetingPollOption } from '@/types/supabase';

export const DATE_PICKING_INVITE_KIND = 'date_picking_invite';
/** Organizer controls per month (`held`), server-only: no Firestore rule matches it, so browsers are denied. */
export const DATE_PICKING_CONTROLS = 'date_picking_controls';

export type OpenDatePickingArgs = {
  /** `YYYY-MM`: the month members choose a day in. */
  month: string;
  /** When the invitation goes out; voting closes VOTING_DAYS later. */
  openedAt: Date;
  createdBy: string | null;
  /** What started it: the scheduler after a meeting ended, or an organizer's Send it now. */
  startedBy?: 'automatic' | 'send_now' | null;
  /** The meeting whose end started an automatic cycle. */
  sourceEventId?: string | null;
  /**
   * The automatic start passes true: a month Robert has held is not created.
   * The hold is read inside the same transaction that creates the cycle, so a
   * hold that commits first always wins, and one that commits after sees the
   * cycle and reports it as already started. Send it now leaves this off.
   */
  respectHold?: boolean;
};

/**
 * Create the month's calendar: one poll, one option per offered day.
 *
 * Fires once per month. The poll ID is the month and the write is a
 * transactional create, so a retry or two simultaneous starts end with one
 * cycle and the second caller is told it already existed.
 *
 * `auto_schedule` is false on purpose: the old results job
 * (`runPollOutcomes`) only picks up polls where it is true, so it never
 * scores a calendar cycle with the retired points system.
 */
export async function openDatePicking(db: Firestore, args: OpenDatePickingArgs): Promise<{ pollId: string; created: boolean; held: boolean; days: string[]; closesAt: string }> {
  if (!isMonth(args.month)) throw new PollActionError('Choose a month as YYYY-MM.');
  if (!Number.isFinite(args.openedAt.getTime())) throw new PollActionError('Invalid opening time.');
  const pollId = datePickingPollId(args.month);
  const closesAt = closesAtFor(args.openedAt);
  const days = offeredDays(args.month, closesAt);
  if (!days.length) throw new PollActionError(`No day of ${monthLabel(args.month)} is far enough after closing to request a room.`, 409);
  const pollRef = db.collection('meeting_polls').doc(pollId);
  const holdRef = db.collection(DATE_PICKING_CONTROLS).doc(args.month);
  const opened = args.openedAt.toISOString();
  return db.runTransaction(async tx => {
    const [existing, hold] = await Promise.all([tx.get(pollRef), args.respectHold ? tx.get(holdRef) : Promise.resolve(null)]);
    if (existing.exists) {
      const poll = adminRowOf<MeetingPoll>(existing);
      return { pollId, created: false, held: false, days: poll.closes_at ? offeredDays(args.month, poll.closes_at) : days, closesAt: poll.closes_at ?? closesAt };
    }
    if (hold?.exists && hold.data()?.held === true) return { pollId, created: false, held: true, days, closesAt };
    tx.create(pollRef, adminPayloadOf({
      kind: DATE_PICKING_KIND,
      title: `${monthLabel(args.month)} meeting dates`,
      description: 'Every day starts as available. Mark the days you prefer and the days you cannot make, then save.',
      status: 'open',
      event_id: null,
      date_only: true,
      target_month: args.month,
      auto_schedule: false,
      lead_days: ROOM_BOOKING_LEAD_DAYS,
      ballot_revision: 0,
      opened_at: opened,
      closes_at: closesAt,
      created_by: args.createdBy,
      started_by: args.startedBy ?? null,
      source_event_id: args.sourceEventId ?? null,
      created_at: opened,
      updated_at: opened,
    }));
    days.forEach((date, index) => tx.create(db.collection('meeting_poll_options').doc(datePickingOptionId(pollId, date)), adminPayloadOf({
      poll_id: pollId, option_datetime: pollDateTimestamp(date), label: dateLabel(date), date_only: true, sort_order: index,
    })));
    return { pollId, created: true, held: false, days, closesAt };
  });
}

export type DatePickingMemberAnswer = {
  userId: string;
  /** `no_answer`: the member never pressed Save my dates. They are not counted on any day. */
  answer: 'saved' | 'no_answer';
  savedAt: string | null;
  preferredDates: string[];
  unavailableDates: string[];
};
export type DatePickingDayCount = {
  date: string;
  optionId: string;
  /** Members who saved and marked this day "I prefer this day". */
  preferred: number;
  /** Members who saved and marked this day unavailable. */
  unavailable: number;
  /** Members who saved and did not mark this day unavailable (preferred days included). */
  available: number;
};
export type DatePickingAnswers = {
  pollId: string;
  month: string;
  closesAt: string | null;
  open: boolean;
  answered: number;
  noAnswer: number;
  members: DatePickingMemberAnswer[];
  days: DatePickingDayCount[];
};

/**
 * What the organizer side reads: every member with their saved days, and for
 * each offered day how many members prefer it or cannot make it.
 *
 * A member counts as answered only when a ballot document exists, which
 * happens only when they press Save my dates. Everyone else on the roster is
 * listed as `no_answer` and adds nothing to any day's counts, so silence
 * never looks like turnout.
 *
 * The roster is the invitation audience before unsubscribes: every enabled
 * account with an email address (`listAccountEmails`). Unsubscribed members
 * can still vote, so they stay on the roster. No email address is returned.
 */
export async function readDatePickingAnswers(db: Firestore, auth: Auth, pollId: string, now = new Date()): Promise<DatePickingAnswers> {
  const [pollSnap, optionsSnap, ballotsSnap, accounts] = await Promise.all([
    db.collection('meeting_polls').doc(pollId).get(),
    db.collection('meeting_poll_options').where('poll_id', '==', pollId).get(),
    db.collection('meeting_poll_ballots').where('poll_id', '==', pollId).get(),
    listAccountEmails(auth),
  ]);
  if (!pollSnap.exists) throw new PollActionError('Date picking not found.', 404);
  const poll = adminRowOf<MeetingPoll>(pollSnap);
  if (poll.kind !== DATE_PICKING_KIND || !poll.target_month) throw new PollActionError('This poll is not a date picking calendar.', 409);
  const options = optionsSnap.docs.map(d => adminRowOf<MeetingPollOption>(d)).sort((a, b) => a.sort_order - b.sort_order);
  const dateOf = new Map(options.map(o => [o.id, newYorkDate(o.option_datetime)]));
  const dates = (ids: unknown) => (Array.isArray(ids) ? ids : []).map(id => dateOf.get(id)).filter((d): d is string => !!d).sort();

  // One ballot per member (the document ID is derived from poll and member); keep the newest if a legacy duplicate exists.
  const ballots = new Map<string, MeetingPollBallot>();
  for (const doc of ballotsSnap.docs) {
    const ballot = adminRowOf<MeetingPollBallot>(doc);
    const prior = ballots.get(ballot.user_id);
    if (!prior || ballot.updated_at > prior.updated_at) ballots.set(ballot.user_id, ballot);
  }
  const roster = new Set<string>([...accounts.byEmail.values(), ...ballots.keys()]);
  const members: DatePickingMemberAnswer[] = [...roster].sort().map(userId => {
    const ballot = ballots.get(userId);
    if (!ballot) return { userId, answer: 'no_answer', savedAt: null, preferredDates: [], unavailableDates: [] };
    return { userId, answer: 'saved', savedAt: ballot.updated_at, preferredDates: dates(ballot.preferred_option_ids), unavailableDates: dates(ballot.unavailable_option_ids) };
  });
  const saved = members.filter(m => m.answer === 'saved');
  const days = options.map(option => {
    const date = dateOf.get(option.id)!;
    const unavailable = saved.filter(m => m.unavailableDates.includes(date)).length;
    return { date, optionId: option.id, preferred: saved.filter(m => m.preferredDates.includes(date)).length, unavailable, available: saved.length - unavailable };
  });
  return { pollId, month: poll.target_month, closesAt: poll.closes_at, open: isPollOpen(poll, now.getTime()), answered: saved.length, noAnswer: members.length - saved.length, members, days };
}

export type DatePickingInviteRecipient = { email: string; user_id: string | null };

/** One invitation per cycle and address, ever: the queue document ID is derived from both. */
export function datePickingInviteQueueId(pollId: string, email: string): string {
  return createHash('sha256').update(`${pollId}:${DATE_PICKING_INVITE_KIND}:${email.trim().toLowerCase()}`).digest('hex');
}

/**
 * Put the invitation in the `email_reminders` queue for exactly the
 * recipients given; the ten-minute sender delivers it.
 *
 * It does not look up members. The organizer side passes the member list
 * when it starts a cycle; the test-inbox script passes test addresses.
 *
 * Each row is created only if absent, so a retry or a second caller queues
 * nothing new for an address that already has this cycle's invitation.
 */
export async function queueDatePickingInvites(
  db: Firestore,
  cycle: { id: string; target_month: string; closes_at: string | null },
  recipients: DatePickingInviteRecipient[],
  now = new Date(),
): Promise<{ queued: number; skipped: number }> {
  const { subject, html, text } = datePickingInviteEmail(cycle);
  const emails = [...new Set(recipients.map(r => r.email.trim().toLowerCase()).filter(Boolean))];
  let queued = 0;
  for (const email of emails) {
    const recipient = recipients.find(r => r.email.trim().toLowerCase() === email)!;
    const ref = db.collection('email_reminders').doc(datePickingInviteQueueId(cycle.id, email));
    const created = await db.runTransaction(async tx => {
      if ((await tx.get(ref)).exists) return false;
      tx.create(ref, adminPayloadOf({
        poll_id: cycle.id, event_id: null, recipient_email: email, recipient_user_id: recipient.user_id,
        kind: DATE_PICKING_INVITE_KIND, subject, body_html: html, body_text: text,
        send_at: now.toISOString(), sent_at: null, status: 'pending', error: null, attempts: 0, created_at: now.toISOString(),
      }));
      return true;
    });
    if (created) queued += 1;
  }
  return { queued, skipped: emails.length - queued };
}
