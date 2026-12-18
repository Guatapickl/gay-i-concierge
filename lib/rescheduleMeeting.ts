/** Server only. All changes to the meeting and its mail commit together. */
import { createHash, randomUUID } from 'node:crypto';
import { Timestamp, type Firestore, type Transaction, type QuerySnapshot } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from './firebase/admin';
import { adminPayloadOf, adminRowOf } from './firebase/adminDb';
import { listAccountEmails, listUnsubscribedEmails } from './meetingReminders';
import { queueTimedReminders } from './reminders';
import { datePickingResultsEmail, rescheduledMeetingEmail, type DatePickingResultsForEmail } from './emailTemplates';
import { formatPollDeadline, newYorkMeetingTime } from './poll-scheduling';
import { NOTE_MAX } from './meetingReminderDraft';
import { rsvpStatusOf } from './rsvpStatus';
import { isScheduledMeeting } from './date-picking-days';
import type { Event } from '@/types/supabase';

export class RescheduleError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

function hash(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function parseRequest(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new RescheduleError('Expected a JSON object.');
  const fields = ['event_id', 'date', 'time', 'location', 'note', 'dry_run', 'confirmation'];
  const { event_id, date, time, location, note, dry_run, confirmation } = value as Record<string, unknown>;
  if (Object.keys(value).some(k => !fields.includes(k)) || typeof dry_run !== 'boolean'
    || typeof date !== 'string' || typeof time !== 'string'
    || (event_id !== undefined && (typeof event_id !== 'string' || !event_id.trim()))
    || (location !== undefined && (typeof location !== 'string' || !location.trim()))
    || (note !== undefined && (typeof note !== 'string' || note.length > NOTE_MAX))) {
    throw new RescheduleError('Check the meeting date, time, place and note.');
  }
  // A SHA-256 digest is 64 hexadecimal characters. Never accept arbitrary document paths.
  if (dry_run ? confirmation !== undefined : typeof confirmation !== 'string' || !/^[0-9a-f]{64}$/.test(confirmation)) {
    throw new RescheduleError('Preview the notice before confirming.');
  }
  let start: string;
  try {
    start = newYorkMeetingTime(date, time);
  } catch {
    throw new RescheduleError('Choose a valid New York date and time outside the skipped or repeated hour at daylight saving changes.');
  }
  return {
    eventId: event_id, start, location: location?.trim(), note: note?.trim() ?? '',
    confirmation: typeof confirmation === 'string' ? confirmation : null,
  };
}

const datedMail = new Set(['event_reminder', 'meeting_reminder', 'rsvp_confirmation', 'date_picking_booked', 'date_picking_results', 'meeting_rescheduled']);

async function prepareMove(db: Firestore, tx: Transaction, event: Event, rsvps: QuerySnapshot) {
  const queue = db.collection('email_reminders');
  const [mail, results] = await Promise.all([
    tx.get(queue.where('event_id', '==', event.id)),
    event.source_poll_id ? tx.get(db.collection('date_picking_results').doc(event.source_poll_id)) : null,
  ]);
  const dated = mail.docs.filter(row => datedMail.has(row.data().kind) && !row.data().sent_at);
  // A claimed copy may already be at the provider. Let that claim finish first.
  if (dated.some(row => row.data().status === 'sending')) {
    throw new RescheduleError('Meeting mail is being sent. Nothing changed. Try again after delivery finishes.', 409);
  }
  // This helper finishes the transaction's reads before scheduling any writes.
  await queueTimedReminders(db, tx, event, rsvps, mail);
  const saved = results?.data() as DatePickingResultsForEmail | undefined;
  let report;
  if (results && saved?.booking?.kind === 'booked') {
    const booking = { ...saved.booking, when: formatPollDeadline(event.event_datetime), location: event.location!, rescheduled: true };
    tx.update(results.ref, { booking });
    report = datePickingResultsEmail({ ...saved, booking });
  }
  for (const row of dated) {
    const { kind, status } = row.data();
    if (status !== 'pending' && status !== 'awaiting_club_sender') continue;
    const ref = queue.doc(row.id);
    if (kind === 'date_picking_results' && report) {
      tx.update(ref, { subject: report.subject, body_html: report.html, body_text: report.text });
    } else {
      tx.update(ref, { status: 'cancelled', error: 'Superseded by a meeting reschedule.' });
    }
  }
  for (const rsvp of rsvps.docs) {
    tx.update(db.collection('rsvps').doc(rsvp.id), adminPayloadOf({ event_date: event.event_datetime }));
  }
}

function replay(count: number) {
  return { replayed: true, previously_queued: count, dry_run: false, moved: false, queued: 0 } as const;
}

export async function rescheduleMeeting(body: unknown) {
  const { eventId, start, location, note, confirmation } = parseRequest(body);
  const db = adminDb();
  const receipt = confirmation ? db.collection('meeting_reschedules').doc(confirmation) : null;
  const requestId = hash([eventId, start, location, note]);
  const batchId = randomUUID();
  try {
    const { byEmail, disabledEmails, unreachable } = await listAccountEmails(adminAuth());
    return await db.runTransaction(async tx => {
      if (receipt) {
        const prior = (await tx.get(receipt)).data();
        if (prior?.request_id === requestId) return replay(prior.queued);
      }
      const now = new Date();
      const next = await tx.get(db.collection('events').where('event_datetime', '>=', Timestamp.fromDate(now))
        .orderBy('event_datetime', 'asc').limit(1)); // Only the next meeting can move.
      if (next.empty) throw new RescheduleError('There is no upcoming meeting.', 404);
      const old = { ...adminRowOf<Event>(next.docs[0]), id: next.docs[0].id };
      if ((eventId && eventId !== old.id) || !isScheduledMeeting(old)) {
        throw new RescheduleError('The next meeting changed. Refresh the page and try again.', 409);
      }
      if (Date.parse(start) <= now.getTime()) throw new RescheduleError('Choose a time in the future.');
      // Both the form and the notice show minutes. Preserve any imported seconds on a no-op.
      const displayedStart = new Date(old.event_datetime).setUTCSeconds(0, 0);
      if (Date.parse(start) === displayedStart) {
        return { unchanged: true, dry_run: !confirmation, moved: false, queued: 0 } as const;
      }
      const place = location ?? old.location?.trim();
      if (!place) throw new RescheduleError('Add a meeting place to the notice.');
      const duration = old.end_datetime ? Date.parse(old.end_datetime) - Date.parse(old.event_datetime) : 0;
      const patch = {
        event_datetime: start, location: place, updated_at: now.toISOString(), rescheduled_at: now.toISOString(),
        schedule_id: batchId, ...(old.end_datetime ? { end_datetime: duration > 0 ? new Date(Date.parse(start) + duration).toISOString() : null } : {}),
      };
      const event = { ...old, ...patch };
      const message = rescheduledMeetingEmail(event, old.event_datetime, note);
      if (/[^\s@]+@[^\s@]+/.test(message.text) || /[\r\n]/.test(message.subject)) {
        throw new RescheduleError('Remove email addresses and keep the meeting title on one line.');
      }
      const [unsubscribed, rsvps] = await Promise.all([
        listUnsubscribedEmails(db, [...byEmail.keys()], tx),
        tx.get(db.collection('rsvps').where('event_id', '==', event.id)),
      ]);
      const recipients = [...byEmail].filter(([email]) => !disabledEmails.has(email) && !unsubscribed.has(email))
        .sort(([a], [b]) => a.localeCompare(b));
      const included = new Set(recipients.map(([, uid]) => uid));
      const excludedYes = rsvps.docs.filter(r => rsvpStatusOf(r.data()) === 'yes' && !included.has(r.data().profile_id)).length;
      // Include the old schedule identity to reject stale approvals even after a move back.
      const token = hash([requestId, event.id, old.schedule_id, old.event_datetime, message, recipients, excludedYes]);
      const counts = { recipient_count: recipients.length, excluded_yes: excludedYes, unsubscribed: unsubscribed.size, unreachable };
      if (!confirmation || !receipt) {
        return { ...counts, dry_run: true, moved: false, queued: 0, subject: message.subject, text: message.text, confirmation: token } as const;
      }
      if (token !== confirmation) throw new RescheduleError('The meeting, notice or recipients changed. Preview again.', 409);
      if (!recipients.length) throw new RescheduleError('Nobody is eligible for email. The meeting has not moved.', 409);
      await prepareMove(db, tx, event, rsvps);
      tx.update(db.collection('events').doc(event.id), adminPayloadOf(patch));
      for (const [email, uid] of recipients) {
        tx.create(db.collection('email_reminders').doc(hash([batchId, email])), adminPayloadOf({
          event_id: event.id, batch_id: batchId, kind: 'meeting_rescheduled',
          recipient_email: email, recipient_user_id: uid,
          subject: message.subject, body_text: message.text, body_html: message.html,
          send_at: now, created_at: now, sent_at: null, status: 'pending', error: null, attempts: 0,
        }));
      }
      tx.create(receipt, { request_id: requestId, batch_id: batchId, queued: recipients.length, created_at: Timestamp.fromDate(now) });
      return { ...counts, dry_run: false, moved: true, queued: recipients.length, batch_id: batchId } as const;
    });
  } catch (error) {
    if (error instanceof RescheduleError || !receipt) throw error;
    // The commit may have succeeded even if its acknowledgement was lost.
    const saved = await receipt.get();
    if (saved.data()?.request_id === requestId) return replay(saved.data()!.queued);
    throw new RescheduleError('Could not queue the notices. The meeting and mail queue were left unchanged.', 500);
  }
}
