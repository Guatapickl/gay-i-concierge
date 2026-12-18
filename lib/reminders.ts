/**
 * Server-only helpers for managing the email_reminders queue.
 * Never import from client components — uses the Firebase Admin SDK, which
 * only initialises with server credentials.
 */

import { Timestamp, type Firestore, type Transaction, type QuerySnapshot } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from './firebase/admin';
import { adminPayloadOf, adminRowOf, adminToIso } from './firebase/adminDb';
import { clubUnsubscribeUrl, datePickingInviteEmail, datePickingReminderEmail, eventReminderEmail, rsvpConfirmationEmail } from './emailTemplates';
import {
  DATE_PICKING_INVITE_KIND, DATE_PICKING_REMINDER_KIND, LEGACY_DATE_REMINDER_KIND, datePickingInviteQueueId, datePickingQueueId,
} from './date-picking';
import { DATE_PICKING_KIND, datePickingPollId, isMonth } from './date-picking-days';
import { readDatePickingDeadline } from './date-picking-deadline';
import { isPollOpen, newYorkDate } from './poll-scheduling';
import { sendEmail } from './email';
import { listUnsubscribedEmails } from './meetingReminders';
import { isAttending, rsvpStatusOf, type RsvpStatus } from './rsvpStatus';
import type { Event, EmailReminder, MeetingPoll } from '@/types/supabase';

const REMINDER_OFFSETS_HOURS = [24, 1] as const;

const RETIRED_POLL_MAIL = new Set(['poll_invite', 'admin_poll_invite', 'poll_result', 'poll_owner_report']);

type ClaimedMail = Omit<EmailReminder, 'kind'> & { kind: string };

async function stillEligible(uid: string, email: string) {
  try {
    const account = await adminAuth().getUser(uid);
    return !account.disabled && account.email?.trim().toLowerCase() === email;
  } catch (error) {
    if ((error as { code?: string }).code === 'auth/user-not-found') return false;
    throw error;
  }
}

/** Final delivery check. Only the owner of the current claim may render or
 * defer it. A schedule edit, new ballot or opt-out conflicts with these reads. */
async function prepareVotingMail(row: ClaimedMail) {
  const db = adminDb();
  const ref = db.collection('email_reminders').doc(row.id);
  const reminder = row.kind === DATE_PICKING_REMINDER_KIND;
  const email = row.recipient_email.trim().toLowerCase();
  const eligible = !reminder || (row.recipient_user_id && await stillEligible(row.recipient_user_id, email));
  return db.runTransaction(async tx => {
    const current = (await tx.get(ref)).data();
    if (current?.status !== 'sending' || current.attempts !== row.attempts || current.sent_at) return null;
    const cancel = (error: string) => {
      tx.update(ref, { status: 'cancelled', error });
      return null;
    };
    const unsubscribed = await listUnsubscribedEmails(db, [email], tx);
    if (unsubscribed.has(email)) return cancel('Recipient unsubscribed from club email.');
    const pollId = row.poll_id;
    if (!pollId) return cancel('Missing date picking cycle.');
    const poll = await tx.get(db.collection('meeting_polls').doc(pollId));
    // The dedicated test-inbox scripts use synthetic cycles with no member ID.
    if (!poll.exists && row.test_inbox === true && row.recipient_user_id === null && pollId.startsWith('test-inbox-date-picking-')) {
      return { subject: row.subject, html: row.body_html, text: row.body_text };
    }
    const cycle = adminRowOf<MeetingPoll>(poll);
    if (cycle.kind !== DATE_PICKING_KIND || cycle.status !== 'open' || poll.data()?.results_queued_at
      || !isMonth(cycle.target_month) || datePickingPollId(cycle.target_month) !== pollId
      || cycle.target_month < newYorkDate(new Date().toISOString()).slice(0, 7)) {
      return cancel('Date picking is no longer open.');
    }
    const { closesAt, reminderAt } = await readDatePickingDeadline(tx, db, cycle.target_month, cycle);
    if (!isPollOpen({ status: cycle.status, closes_at: closesAt })) return cancel('Date picking is no longer open.');
    if (reminder) {
      if (!eligible || row.id !== datePickingQueueId(pollId, row.kind, email)) return cancel('Ineligible meeting-end reminder.');
      if (!reminderAt || Date.parse(reminderAt) > Date.now()) {
        // No provider attempt. Reconcile even if the schedule changes back
        // before the scheduler next sees it.
        tx.update(ref, adminPayloadOf({
          status: reminderAt ? 'pending' : 'awaiting_meeting', send_at: reminderAt, attempts: row.attempts - 1,
        }));
        tx.update(poll.ref, { reminder_needs_sync: true });
        return null;
      }
      const [ballots, invitation] = await Promise.all([
        tx.get(db.collection('meeting_poll_ballots').where('poll_id', '==', pollId)),
        tx.get(db.collection('email_reminders').doc(datePickingInviteQueueId(pollId, email))),
      ]);
      if (ballots.docs.some(d => d.data().user_id === row.recipient_user_id)) {
        return cancel('Reminder cancelled: member saved their dates after it was queued.');
      }
      const invite = invitation.data();
      const invited = adminToIso(invite?.sent_at);
      if ((invite && ['awaiting_club_sender', 'pending', 'sending'].includes(invite.status))
        || (invited && Date.parse(invited) >= Date.parse(reminderAt))
        || (cycle.invites_queued_at && Date.parse(cycle.invites_queued_at) >= Date.parse(reminderAt))) {
        return cancel('The initial invitation covers this reminder.');
      }
    }
    // The ballot and invitation reads can span midnight.
    if (!isPollOpen({ status: cycle.status, closes_at: closesAt })) return cancel('Date picking is no longer open.');
    const render = reminder ? datePickingReminderEmail : datePickingInviteEmail;
    const prepared = render({ target_month: cycle.target_month, closes_at: closesAt });
    tx.update(ref, { subject: prepared.subject, body_html: prepared.html, body_text: prepared.text });
    return prepared;
  });
}

/**
 * Organizer switch for the automatic 24h/1h event reminders, stored in
 * Firestore at `app_settings/reminders` (`event_reminders_enabled`). A
 * missing document means enabled. Set it to false to stop scheduling new
 * reminders and to cancel queued ones as they come due; set it back to
 * true to resume. Organizer-sent meeting reminders are not affected.
 */
export async function eventRemindersEnabled(): Promise<boolean> {
  try {
    const snap = await adminDb().collection('app_settings').doc('reminders').get();
    return snap.exists ? snap.data()?.event_reminders_enabled !== false : true;
  } catch (err) {
    console.error('Failed to read the reminders switch, assuming enabled:', (err as Error).message);
    return true;
  }
}

/** Firestore `in` accepts ≤30 values. Local copy so this module never imports the client SDK. */
function chunk<T>(arr: T[], size = 30): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

async function getEvent(eventId: string): Promise<Event | null> {
  const snap = await adminDb().collection('events').doc(eventId).get();
  return snap.exists ? adminRowOf<Event>(snap) : null;
}

/** Plan automatic reminders in the same transaction as the meeting read.
 * During a move the old schedule is retired by the caller. A fresh row also
 * means a fresh provider key, even if the same date is booked again later. */
export async function queueTimedReminders(
  db: Firestore, tx: Transaction, event: Event, rsvps: QuerySnapshot, existing: QuerySnapshot,
) {
  const settings = await tx.get(db.collection('app_settings').doc('reminders'));
  if (settings.data()?.event_reminders_enabled === false) return { scheduled: 0, skipped: 0 };

  const ids = new Set(rsvps.docs.filter(d => isAttending(rsvpStatusOf(d.data())))
    .map(d => d.data().profile_id as string).filter(Boolean));
  if (!ids.size) return { scheduled: 0, skipped: 0 };
  const profiles = await tx.getAll(...Array.from(ids, id => db.collection('user_profiles').doc(id)));
  const byEmail = new Map<string, string>();
  for (const profile of profiles) {
    const email = profile.data()?.email;
    if (typeof email === 'string' && email) byEmail.set(email, profile.id);
  }
  const optedIn = new Set<string>();
  for (const part of chunk([...byEmail.keys()])) {
    const subs = await tx.get(db.collection('alerts_subscribers').where('email', 'in', part));
    for (const sub of subs.docs) if (sub.data().email_opt_in) optedIn.add(sub.data().email);
  }
  const unsubscribed = await listUnsubscribedEmails(db, [...byEmail.keys()], tx);
  const recorded = new Set<string>();
  for (const row of existing.docs) {
    const data = row.data();
    if (data.kind === 'event_reminder' && data.schedule_id === event.schedule_id && data.status !== 'cancelled') {
      recorded.add(JSON.stringify([data.recipient_email, adminToIso(data.send_at)]));
    }
  }
  let scheduled = 0;
  let skipped = 0;
  const now = new Date();
  for (const [email, uid] of byEmail) {
    if (!optedIn.has(email) || unsubscribed.has(email.trim().toLowerCase())) {
      skipped++;
      continue;
    }
    for (const hours of REMINDER_OFFSETS_HOURS) {
      const sendAt = new Date(Date.parse(event.event_datetime) - hours * 3_600_000); // milliseconds per hour
      if (sendAt < now) continue;
      if (recorded.has(JSON.stringify([email, sendAt.toISOString()]))) {
        skipped++;
        continue;
      }
      const { subject, html, text } = eventReminderEmail(event, hours);
      tx.create(db.collection('email_reminders').doc(), adminPayloadOf({
        event_id: event.id, schedule_id: event.schedule_id, recipient_email: email, recipient_user_id: uid,
        kind: 'event_reminder', subject, body_html: html, body_text: text, send_at: sendAt,
        sent_at: null, status: 'pending', error: null, attempts: 0, created_at: now,
      }));
      scheduled++;
    }
  }
  return { scheduled, skipped };
}

export async function scheduleEventReminders(eventId: string) {
  const db = adminDb();
  if (!(await eventRemindersEnabled())) return { scheduled: 0, skipped: 0 };
  return db.runTransaction(async tx => {
    const event = await tx.get(db.collection('events').doc(eventId));
    if (!event.exists) return { scheduled: 0, skipped: 0 };
    const [rsvps, existing] = await Promise.all([
      tx.get(db.collection('rsvps').where('event_id', '==', eventId)),
      tx.get(db.collection('email_reminders').where('event_id', '==', eventId)),
    ]);
    return queueTimedReminders(db, tx, adminRowOf<Event>(event), rsvps, existing);
  });
}

/**
 * Send an immediate RSVP confirmation. Inserts a row with send_at=now() and
 * lets the cron processor pick it up — keeps a single send path for retries.
 */
export async function enqueueRsvpConfirmation(args: {
  eventId: string;
  userId: string;
  status?: RsvpStatus;
}): Promise<boolean> {
  const db = adminDb();
  const [event, profileSnap] = await Promise.all([
    getEvent(args.eventId),
    db.collection('user_profiles').doc(args.userId).get(),
  ]);
  const email = profileSnap.exists ? (profileSnap.data()?.email as string | undefined) : undefined;
  if (!event || !email) return false;

  // Only send if user has opted into email
  const subs = await db.collection('alerts_subscribers').where('email', '==', email).limit(1).get();
  if (subs.empty || !subs.docs[0].data().email_opt_in) return false;

  const { subject, html, text } = rsvpConfirmationEmail(event, args.status ?? 'yes');
  try {
    await db.collection('email_reminders').add(adminPayloadOf({
      event_id: args.eventId,
      recipient_email: email,
      recipient_user_id: args.userId,
      kind: 'rsvp_confirmation',
      schedule_id: event.schedule_id,
      subject,
      body_html: html,
      body_text: text,
      send_at: new Date().toISOString(),
      sent_at: null,
      status: 'pending',
      error: null,
      attempts: 0,
      created_at: new Date().toISOString(),
    }));
    return true;
  } catch (err) {
    console.error('Failed to enqueue RSVP confirmation:', (err as Error).message);
    return false;
  }
}

/**
 * Process the reminder queue: pick up to `limit` due rows, send them,
 * mark sent or failed. Designed to be called by a cron job.
 */
export async function processDueReminders(limit = 50, batchId?: string): Promise<{
  attempted: number;
  sent: number;
  failed: number;
}> {
  const db = adminDb();

  // The query only finds candidates. Each row is rechecked and claimed atomically.
  let due: EmailReminder[];
  try {
    const queue = db.collection('email_reminders');
    // A confirmed draft drains only its own new rows. The cron still drains the global queue.
    const query = batchId ? queue.where('batch_id', '==', batchId) : queue
      .where('status', '==', 'pending')
      .where('send_at', '<=', Timestamp.now())
      .orderBy('send_at', 'asc');
    const snap = await query.limit(limit).get();
    due = snap.docs.map(d => adminRowOf<EmailReminder>(d));
  } catch {
    console.error('Failed to read reminder queue.');
    return { attempted: 0, sent: 0, failed: 0 };
  }
  if (due.length === 0) return { attempted: 0, sent: 0, failed: 0 };
  const eventRemindersOn = due.some(r => r.kind === 'event_reminder') ? await eventRemindersEnabled() : true;

  let attempted = 0;
  let sent = 0;
  let failed = 0;
  for (const candidate of due) {
    const docRef = db.collection('email_reminders').doc(candidate.id);
    const row = await db.runTransaction(async tx => {
      const snap = await tx.get(docRef);
      if (!snap.exists) return null;
      const current = adminRowOf<ClaimedMail>(snap);
      if (batchId && current.batch_id !== batchId) return null;
      const sendAt = current.send_at ? Date.parse(current.send_at) : NaN;
      if (current.status !== 'pending' || !Number.isFinite(sendAt) || sendAt > Date.now()) return null;
      if (current.kind === LEGACY_DATE_REMINDER_KIND) {
        if (!current.sent_at) tx.update(docRef, { status: 'cancelled', error: 'Retired day-four reminder.' });
        return null;
      }
      if (current.kind === DATE_PICKING_REMINDER_KIND && current.sent_at) return null;
      if (RETIRED_POLL_MAIL.has(current.kind)) {
        tx.update(docRef, { status: 'cancelled', error: 'Ranked date polls have been retired.' });
        return null;
      }
      // A concurrent RSVP may have read the previous date just before a move.
      if (current.kind === 'rsvp_confirmation' && current.event_id) {
        const event = await tx.get(db.collection('events').doc(current.event_id));
        if (!event.exists || event.data()?.schedule_id !== snap.data()?.schedule_id) {
          tx.update(docRef, { status: 'cancelled', error: 'Meeting schedule changed.' });
          return null;
        }
      }
      const attempts = (current.attempts ?? 0) + 1;
      tx.update(docRef, { status: 'sending', attempts });
      return { ...current, attempts };
    });
    if (!row) continue;
    attempted += 1;

    try {
      if (row.kind === 'date_picking_booked') {
        const unsubscribed = await listUnsubscribedEmails(db, [row.recipient_email]);
        if (unsubscribed.has(row.recipient_email.trim().toLowerCase())) {
          await docRef.update({ status: 'cancelled', error: 'Invitation cancelled: recipient unsubscribed from club email.' });
          continue;
        }
      }
      // The organizer can switch automatic event reminders off entirely.
      if (row.kind === 'event_reminder' && !eventRemindersOn) {
        await docRef.update({ status: 'cancelled', error: 'Event reminder cancelled: automatic reminders are turned off.' });
        continue;
      }
      // Event reminders follow the member's current answer: a withdrawn
      // RSVP or a "can't make it" given after queueing stops the reminder.
      if (row.kind === 'event_reminder' && row.event_id && row.recipient_user_id) {
        const rsvp = await db.collection('rsvps').doc(`${row.event_id}_${row.recipient_user_id}`).get();
        if (!rsvp.exists || !isAttending(rsvpStatusOf(rsvp.data() ?? {}))) {
          await docRef.update({ status: 'cancelled', error: 'Event reminder cancelled: member is no longer going.' });
          continue;
        }
      }
      // Organizer meeting reminders go to every account holder, but an
      // explicit unsubscribe made after queueing still wins.
      if (row.kind === 'meeting_rescheduled' && (!row.recipient_user_id || !await stillEligible(row.recipient_user_id, row.recipient_email))) {
        await docRef.update({ status: 'cancelled', error: 'Account no longer eligible.' });
        continue;
      }
      if (row.kind === 'meeting_reminder' || row.kind === 'meeting_rescheduled') {
        const unsubscribed = await listUnsubscribedEmails(db, [row.recipient_email]);
        if (unsubscribed.has(row.recipient_email.trim().toLowerCase())) {
          await docRef.update({ status: 'cancelled', error: 'Meeting reminder cancelled: recipient unsubscribed from club email.' });
          continue;
        }
      }
      let votingMail;
      if (row.kind === DATE_PICKING_INVITE_KIND || row.kind === DATE_PICKING_REMINDER_KIND) {
        votingMail = await prepareVotingMail(row);
        if (!votingMail) continue;
      }
      const result = await sendEmail({
        to: row.recipient_email,
        subject: votingMail?.subject ?? row.subject,
        html: votingMail?.html ?? row.body_html,
        text: votingMail?.text ?? (row.body_text || undefined),
        idempotencyKey: `email-reminder/${row.id}`,
        ...(row.kind === 'meeting_reminder' || row.kind === 'meeting_rescheduled' ? { headers: { 'List-Unsubscribe': `<${clubUnsubscribeUrl}>` } } : {}),
      });
      if (!result.ok) throw new Error(result.error);
      await docRef.update({ status: 'sent', sent_at: Timestamp.now(), error: null });
      sent += 1;
    } catch (error) {
      await docRef.update({
        status: row.attempts >= 3 ? 'failed' : 'pending',
        error: row.kind === 'meeting_rescheduled' ? 'Delivery unconfirmed.' : error instanceof Error ? error.message : String(error),
      });
      failed += 1;
    }
  }
  return { attempted, sent, failed };
}
