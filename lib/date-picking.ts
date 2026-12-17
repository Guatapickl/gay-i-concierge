/**
 * Date picking, server side: opening a month's calendar, reading the answers
 * the organizer side will rank, and queueing the invitation.
 *
 * Server-only (Firebase Admin SDK). The ballot itself is saved by
 * `savePollBallot` in lib/poll-ballots.ts.
 *
 * Nothing in this file decides who is invited or when a cycle starts: the
 * organizer side (lib/date-picking-organizer.ts) does that.
 * `queueDatePickingInvites` only writes the rows it is handed.
 */
import { createHash } from 'node:crypto';
import type { Auth } from 'firebase-admin/auth';
import type { Firestore } from 'firebase-admin/firestore';
import { adminPayloadOf, adminRowOf } from './firebase/adminDb';
import { datePickingInviteEmail, datePickingReminderEmail } from './emailTemplates';
import { currentCalendarOptions } from './date-picking-deadline';
import { listAccountEmails } from './meetingReminders';
import { PollActionError } from './poll-ballots';
import { isPollOpen, newYorkDate } from './poll-scheduling';
import { dateLabel, pollDateTimestamp } from './meeting-workflow-dates';
import {
  DATE_PICKING_KIND, ROOM_BOOKING_LEAD_DAYS, isScheduledMeeting, resolveDatePickingDeadline, scheduledMeetings, type ScheduledMeeting, datePickingOptionId, datePickingPollId,
  isMonth, monthLabel, offeredDays,
} from './date-picking-days';
import type { MeetingPoll, MeetingPollBallot, MeetingPollOption } from '@/types/supabase';

export const DATE_PICKING_INVITE_KIND = 'date_picking_invite';
/** Organizer controls per month (`held`), server-only: no Firestore rule matches it, so browsers are denied. */
export const DATE_PICKING_CONTROLS = 'date_picking_controls';

// A new purpose gets its own queue and provider identities. Old receipts stay intact.
export const LEGACY_DATE_REMINDER_KIND = 'date_picking_reminder';
export const DATE_PICKING_REMINDER_KIND = 'date_picking_meeting_end';
/** One queue row per cycle, kind and address, ever. */
export function datePickingQueueId(pollId: string, kind: string, email: string): string {
  return createHash('sha256').update(`${pollId}:${kind}:${email.trim().toLowerCase()}`).digest('hex');
}
export type OpenDatePickingArgs = {
  /** `YYYY-MM`: the month members choose a day in. */
  month: string;
  /** Time the organizer or scheduler requests the cycle. */
  openedAt: Date;
  createdBy: string | null;
  /** What started it: the scheduler after a meeting is scheduled, or an organizer's Send it now. */
  startedBy?: 'automatic' | 'send_now' | null;
  /** The meeting selected by the scheduler. Rechecked transactionally. */
  sourceEventId?: string | null;
  /**
   * The automatic start passes true: a month Robert has held is not created.
   * The hold is read inside the same transaction that creates the cycle, so a
   * hold that commits first always wins, and one that commits after sees the
   * cycle and reports it as already started. Send it now leaves this off.
   */
  respectHold?: boolean;
  /** Prepare real, unsendable queue rows when opening on a site still running the preceding sender. */
  stagedAudience?: DatePickingInviteRecipient[];
};

export { scheduledMeetings, type ScheduledMeeting } from './date-picking-days';

/** Create or reconcile the calendar atomically with the source meeting and organizer hold. */
export async function openDatePicking(db: Firestore, args: OpenDatePickingArgs): Promise<{ pollId: string; created: boolean; held: boolean; days: string[]; closesAt: string | null }> {
  if (!isMonth(args.month)) throw new PollActionError('Choose a month as YYYY-MM.');
  if (!Number.isFinite(args.openedAt.getTime())) throw new PollActionError('Invalid opening time.');
  const pollId = datePickingPollId(args.month);
  const pollRef = db.collection('meeting_polls').doc(pollId);
  const holdRef = db.collection(DATE_PICKING_CONTROLS).doc(args.month);
  const options = db.collection('meeting_poll_options');
  const opened = args.openedAt.toISOString();
  return db.runTransaction(async tx => {
    const [existing, events, hold] = await Promise.all([
      tx.get(pollRef), tx.get(db.collection('events')), args.respectHold ? tx.get(holdRef) : null,
    ]);
    const poll = existing.exists ? adminRowOf<MeetingPoll>(existing) : null;
    if (poll && poll.kind !== DATE_PICKING_KIND) throw new PollActionError('This cycle has an unexpected format.', 409);
    if (poll && (poll.status !== 'open' || existing.data()?.results_queued_at)) {
      return { pollId, created: false, held: false, days: offeredDays(args.month, poll.closes_at), closesAt: poll.closes_at };
    }
    const meetings = events.docs.map(d => adminRowOf<ScheduledMeeting>(d));
    const selected = scheduledMeetings(meetings).get(args.month);
    if (!poll && args.startedBy === 'automatic' && (!selected || newYorkDate(selected.event_datetime) < newYorkDate(opened))) {
      throw new PollActionError('The preceding meeting is no longer scheduled for today or later.', 409);
    }
    if (!poll && args.sourceEventId && selected?.id !== args.sourceEventId) throw new PollActionError('The meeting changed. Refresh the schedule.', 409);
    // Preserve the opening identity on reschedule or removal. Legacy cycles may lack an explicit anchor.
    const { closesAt, eventId, reminderAt } = resolveDatePickingDeadline(meetings, args.month, poll ?? { source_event_id: selected?.id });
    const sourceId = poll && 'source_event_id' in poll ? poll.source_event_id ?? null : eventId;
    const days = offeredDays(args.month, closesAt);
    const result = { pollId, days, closesAt, created: !poll, held: false };
    if (poll) {
      if (poll.closes_at === closesAt && poll.source_event_id === sourceId && poll.deadline_event_id === eventId
        && poll.reminder_due_at === reminderAt && !poll.reminder_needs_sync) return result;
      // A reschedule or an open Build 2 cycle. Keep every saved ballot, invitation
      // marker and result identity. Only the eligible options and deadline change.
      const [oldOptions, mail] = await Promise.all([
        tx.get(options.where('poll_id', '==', pollId)),
        tx.get(db.collection('email_reminders').where('poll_id', '==', pollId)),
      ]);
      for (const row of mail.docs) {
        const { status, kind, sent_at } = row.data();
        if (sent_at || !['pending', 'awaiting_club_sender', 'awaiting_meeting'].includes(status)) continue;
        if (kind === LEGACY_DATE_REMINDER_KIND) {
          tx.update(row.ref, { status: 'cancelled', error: 'Retired day-four reminder.' });
          continue;
        }
        const cycle = { target_month: args.month, closes_at: closesAt };
        const reminder = kind === DATE_PICKING_REMINDER_KIND;
        const message = kind === DATE_PICKING_INVITE_KIND ? datePickingInviteEmail(cycle)
          : reminder ? datePickingReminderEmail(cycle) : null;
        if (!message) continue;
        tx.update(row.ref, adminPayloadOf({
          subject: message.subject, body_html: message.html, body_text: message.text,
          ...(reminder ? { status: reminderAt ? 'pending' : 'awaiting_meeting', send_at: reminderAt } : {}),
        }));
      }
      const wanted = new Set(days.map(date => datePickingOptionId(pollId, date)));
      for (const option of oldOptions.docs) if (!wanted.has(option.id)) tx.delete(option.ref);
      tx.update(pollRef, adminPayloadOf({ closes_at: closesAt, reminder_due_at: reminderAt, reminder_needs_sync: false, source_event_id: sourceId, deadline_event_id: eventId, updated_at: opened,
        ballot_revision: Number(existing.data()?.ballot_revision || 0) + 1 }));
    } else {
      // A newly opened month needs at least one day that could still satisfy D4,
      // even if voting were to end today. This never sets or expires a deadline.
      if (!offeredDays(args.month, opened).length) throw new PollActionError('This month has no remaining days with enough room notice.', 409);
      if (closesAt && Date.parse(closesAt) <= args.openedAt.getTime()) throw new PollActionError('Voting has closed for this meeting.', 409);
      if (meetings.some(m => isScheduledMeeting(m) && newYorkDate(m.event_datetime).startsWith(args.month))) {
        throw new PollActionError('A meeting is already booked for this month.', 409);
      }
      if (hold?.data()?.held === true) return { ...result, created: false, held: true };
      // Only invitations are staged. Resolve the reminder audience at meeting end.
      const batch = args.stagedAudience;
      if (batch) {
        const mail = datePickingInviteEmail({ target_month: args.month, closes_at: closesAt });
        for (const recipient of batch) {
          const ref = db.collection('email_reminders').doc(datePickingInviteQueueId(pollId, recipient.email));
          tx.create(ref, adminPayloadOf({
            poll_id: pollId, event_id: null, recipient_email: recipient.email, recipient_user_id: recipient.user_id,
            kind: DATE_PICKING_INVITE_KIND, subject: mail.subject, body_html: mail.html, body_text: mail.text,
            send_at: opened, sent_at: null, status: 'awaiting_club_sender', error: null, attempts: 0, created_at: opened,
          }));
        }
      }
      tx.create(pollRef, adminPayloadOf({
        ...(batch ? { invites_queued_at: opened, invites_count: batch.length, mail_awaiting_sender: true } : {}),
        reminder_due_at: reminderAt,
        kind: DATE_PICKING_KIND, title: `${monthLabel(args.month)} meeting dates`,
        description: 'Every day starts as available. Mark the days you prefer and the days you cannot make, then save.',
        status: 'open', event_id: null, date_only: true, target_month: args.month, auto_schedule: false,
        lead_days: ROOM_BOOKING_LEAD_DAYS, ballot_revision: 0, opened_at: opened, closes_at: closesAt,
        created_by: args.createdBy, started_by: args.startedBy ?? null, source_event_id: sourceId, deadline_event_id: eventId,
        created_at: opened, updated_at: opened,
      }));
    }
    days.forEach((date, index) => tx.set(options.doc(datePickingOptionId(pollId, date)), adminPayloadOf({
      poll_id: pollId, option_datetime: pollDateTimestamp(date), label: dateLabel(date), date_only: true, sort_order: index,
    }), { merge: true }));
    return result;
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
  const [pollSnap, optionsSnap, ballotsSnap, accounts, events] = await Promise.all([
    db.collection('meeting_polls').doc(pollId).get(),
    db.collection('meeting_poll_options').where('poll_id', '==', pollId).get(),
    db.collection('meeting_poll_ballots').where('poll_id', '==', pollId).get(),
    listAccountEmails(auth), db.collection('events').get(),
  ]);
  if (!pollSnap.exists) throw new PollActionError('Date picking not found.', 404);
  const poll = adminRowOf<MeetingPoll>(pollSnap);
  if (poll.kind !== DATE_PICKING_KIND || !poll.target_month) throw new PollActionError('This poll is not a date picking calendar.', 409);
  const closesAt = poll.status === 'open'
    ? resolveDatePickingDeadline(events.docs.map(d => adminRowOf<ScheduledMeeting>(d)), poll.target_month, poll).closesAt
    : poll.closes_at;
  const options = currentCalendarOptions(poll, closesAt, optionsSnap.docs.map(d => adminRowOf<MeetingPollOption>(d)))
    .sort((a, b) => a.sort_order - b.sort_order);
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
  return { pollId, month: poll.target_month, closesAt, open: isPollOpen({ ...poll, closes_at: closesAt }, now.getTime()), answered: saved.length, noAnswer: members.length - saved.length, members, days };
}

export type DatePickingInviteRecipient = { email: string; user_id: string | null };

/** One invitation per cycle and address, ever: the queue document ID is derived from both. */
export function datePickingInviteQueueId(pollId: string, email: string): string {
  return datePickingQueueId(pollId, DATE_PICKING_INVITE_KIND, email);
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
  options: { testInbox?: boolean } = {},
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
        ...(options.testInbox ? { test_inbox: true } : {}),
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
