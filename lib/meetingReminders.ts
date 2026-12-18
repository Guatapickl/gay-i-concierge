/**
 * Organizer-sent meeting reminders: one email to every member who has signed
 * up at gayiclub.com (every Firebase Auth account with an email address),
 * about one upcoming meeting.
 *
 * Server-only. Uses the Firebase Admin SDK; never import from client code.
 *
 * Delivery goes through the existing `email_reminders` queue, so the Resend
 * transport, retries and audit trail are shared with the automatic reminders.
 * Members who explicitly unsubscribed from club email (an
 * `alerts_subscribers` row with `email_opt_in: false`) are left out; members
 * who never visited /alerts have no row and are included, because signing up
 * for the club is the relationship this email rests on.
 */

import { createHash, randomUUID } from 'node:crypto';
import { Timestamp, type Firestore, type Transaction } from 'firebase-admin/firestore';
import type { Auth } from 'firebase-admin/auth';
import { adminAuth, adminDb } from './firebase/admin';
import { adminPayloadOf, adminRowOf } from './firebase/adminDb';
import { parseReminderDraft, type MeetingReminderDraft } from './meetingReminderDraft';
import { defaultMeetingDraft, editedMeetingReminderEmail, meetingReminderEmail } from './emailTemplates';
import { rsvpStatusOf, type RsvpStatus } from './rsvpStatus';
import type { Event } from '@/types/supabase';

export const MEETING_REMINDER_KIND = 'meeting_reminder';

export type MeetingReminderRecipient = {
  email: string;
  user_id: string | null;
  /** The member's current answer for this meeting, or null when they have not answered. */
  rsvp_status: RsvpStatus | null;
};

export type MeetingReminderSummary = {
  id: string;
  title: string;
  event_datetime: string;
  location: string | null;
};

export type MeetingReminderPlan = {
  event: MeetingReminderSummary;
  /** Members who will receive (or, in a dry run, would receive) this reminder. */
  recipients: MeetingReminderRecipient[];
  /** Accounts left out because they unsubscribed from club email. */
  unsubscribed: number;
  /** Accounts left out because they already received a reminder for this meeting. */
  already_reminded: number;
  /** Accounts with no usable email address or disabled sign-in. */
  unreachable: number;
  /** Total accounts considered. */
  accounts: number;
};

export type MeetingReminderResult = MeetingReminderPlan & {
  dry_run: boolean;
  draft?: MeetingReminderDraft;
  batch_id: string | null;
  queued: number;
  subject: string;
};

export class MeetingReminderError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message);
    this.name = 'MeetingReminderError';
  }
}

/** Firestore `in` accepts at most 30 values. */
function chunk<T>(arr: T[], size = 30): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

const normalizeEmail = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  const email = value.trim().toLowerCase();
  return email.includes('@') ? email : null;
};

function summarize(event: Event): MeetingReminderSummary {
  return {
    id: event.id,
    title: event.title,
    event_datetime: event.event_datetime,
    location: event.location ?? null,
  };
}

/** The meeting to remind about: `eventId` when given, otherwise the next upcoming one. */
export async function resolveMeetingForReminder(db: Firestore, eventId?: string | null): Promise<Event> {
  if (eventId) {
    const snap = await db.collection('events').doc(eventId).get();
    if (!snap.exists) throw new MeetingReminderError('event not found', 404);
    return adminRowOf<Event>(snap);
  }
  const snap = await db
    .collection('events')
    .where('event_datetime', '>=', Timestamp.now())
    .orderBy('event_datetime', 'asc')
    .limit(1)
    .get();
  if (snap.empty) throw new MeetingReminderError('no upcoming meeting to remind about', 404);
  return adminRowOf<Event>(snap.docs[0]);
}

/** Every enabled account with an email address, keyed by lower-cased email. */
export async function listAccountEmails(auth: Auth): Promise<{ byEmail: Map<string, string>; disabledEmails: Set<string>; accounts: number; unreachable: number }> {
  const byEmail = new Map<string, string>();
  const disabledEmails = new Set<string>();
  let accounts = 0;
  let unreachable = 0;
  let pageToken: string | undefined;
  do {
    const page = await auth.listUsers(1000, pageToken);
    for (const user of page.users) {
      accounts += 1;
      const email = normalizeEmail(user.email);
      if (email && user.disabled) disabledEmails.add(email);
      if (!email || user.disabled) {
        unreachable += 1;
        continue;
      }
      if (!byEmail.has(email)) byEmail.set(email, user.uid);
    }
    pageToken = page.pageToken;
  } while (pageToken);
  return { byEmail, disabledEmails, accounts, unreachable };
}

/** Emails with an explicit club-email unsubscribe on file. */
export async function listUnsubscribedEmails(db: Firestore, emails: string[], tx?: Transaction): Promise<Set<string>> {
  const out = new Set<string>();
  if (emails.length === 0) return out;
  const candidates = new Set(emails.map(email => email.trim().toLowerCase()));
  // Match legacy mixed-case addresses as well as normalized subscriptions.
  const query = db.collection('alerts_subscribers').where('email_opt_in', '==', false);
  const snap = await (tx ? tx.get(query) : query.get());
  for (const doc of snap.docs) {
    const data = doc.data();
    const email = normalizeEmail(data.email);
    if (email && data.email_opt_in === false && candidates.has(email)) out.add(email);
  }
  return out;
}

/** Emails already queued or sent a meeting reminder for this event. */
async function listAlreadyReminded(db: Firestore, eventId: string, scheduleId?: string): Promise<Set<string>> {
  const snap = await db
    .collection('email_reminders')
    .where('kind', '==', MEETING_REMINDER_KIND)
    .where('event_id', '==', eventId)
    .get();
  const out = new Set<string>();
  for (const doc of snap.docs) {
    const data = doc.data();
    if (data.status === 'cancelled' || data.schedule_id !== scheduleId) continue;
    const email = normalizeEmail(data.recipient_email);
    if (email) out.add(email);
  }
  return out;
}

async function listRsvpAnswers(db: Firestore, eventId: string): Promise<Map<string, RsvpStatus>> {
  const snap = await db.collection('rsvps').where('event_id', '==', eventId).get();
  const out = new Map<string, RsvpStatus>();
  for (const doc of snap.docs) {
    const data = doc.data();
    if (typeof data.profile_id === 'string') out.set(data.profile_id, rsvpStatusOf(data) ?? 'yes');
  }
  return out;
}

export type PlanMeetingReminderArgs = {
  expectedSchedule?: string | null;
  eventId?: string | null;
  /** Queue another reminder for members who already received one for this meeting. */
  resend?: boolean;
  db?: Firestore;
  auth?: Auth;
};

/** Work out who gets the reminder without writing anything. */
export async function planMeetingReminder(args: PlanMeetingReminderArgs = {}, selectedEmails?: string[]): Promise<{ plan: MeetingReminderPlan; event: Event }> {
  const db = args.db ?? adminDb();
  const auth = args.auth ?? adminAuth();
  const event = await resolveMeetingForReminder(db, args.eventId);
  if (args.expectedSchedule !== undefined && args.expectedSchedule !== (event.schedule_id ?? null)) {
    throw new MeetingReminderError('This meeting was rescheduled. Refresh the page to load the new reminder.', 409);
  }

  const { byEmail, disabledEmails, accounts, unreachable } = await listAccountEmails(auth);
  const emails = selectedEmails ?? Array.from(byEmail.keys());
  const [unsubscribed, reminded, answers] = await Promise.all([
    listUnsubscribedEmails(db, emails),
    args.resend ? Promise.resolve(new Set<string>()) : listAlreadyReminded(db, event.id, event.schedule_id),
    listRsvpAnswers(db, event.id),
  ]);

  const recipients: MeetingReminderRecipient[] = [];
  let alreadyReminded = 0;
  for (const email of emails) {
    if (disabledEmails.has(email) || unsubscribed.has(email)) {
      if (selectedEmails) throw new MeetingReminderError(`Remove ${email} from To. This address is ineligible for club email.`, 409);
      continue;
    }
    if (reminded.has(email)) {
      if (selectedEmails) throw new MeetingReminderError(`${email} was already reminded. Remove it or enable resending.`, 409);
      alreadyReminded += 1;
      continue;
    }
    const uid = byEmail.get(email) ?? null;
    recipients.push({ email, user_id: uid, rsvp_status: uid ? answers.get(uid) ?? null : null });
  }
  recipients.sort((a, b) => a.email.localeCompare(b.email));

  return {
    event,
    plan: {
      event: summarize(event),
      recipients,
      unsubscribed: emails.filter(e => unsubscribed.has(e)).length,
      already_reminded: alreadyReminded,
      unreachable,
      accounts,
    },
  };
}

export type SendMeetingReminderArgs = PlanMeetingReminderArgs & {
  draft?: unknown;
  composer?: boolean;
  /** Organizer's note included in the email body. */
  note?: string | null;
  /** Plan only; queue nothing. */
  dryRun?: boolean;
  /** Who triggered the send, recorded on each queued row. */
  requestedBy?: string | null;
};

/**
 * Queue the reminder for every planned recipient. Rows land in
 * `email_reminders` with `send_at: now`, where the reminder cron (or an
 * immediate `processDueReminders` call) delivers them.
 */
export async function sendMeetingReminder(args: SendMeetingReminderArgs = {}): Promise<MeetingReminderResult> {
  const db = args.db ?? adminDb();
  const parsed = 'draft' in args ? parseReminderDraft(args.draft) : null;
  if (parsed && 'error' in parsed) throw new MeetingReminderError(parsed.error, 400);
  if (args.composer && !args.dryRun && !parsed) {
    throw new MeetingReminderError('Sending from the composer requires an explicit draft.', 400);
  }
  const { plan, event } = await planMeetingReminder({ ...args, db }, parsed?.draft.to);
  const note = (args.note ?? '').trim() || null;
  const draft = parsed?.draft ?? (args.composer ? defaultMeetingDraft(event, plan.recipients.map(r => r.email)) : undefined);
  const subject = draft?.subject ?? meetingReminderEmail(event, { note }).subject;

  if (args.dryRun || plan.recipients.length === 0) {
    return { ...plan, ...(args.dryRun && draft ? { draft } : {}), dry_run: !!args.dryRun, batch_id: null, queued: 0, subject };
  }

  const batchId = randomUUID();
  const now = new Date().toISOString();
  const col = db.collection('email_reminders');
  for (const part of chunk(plan.recipients, 400)) {
    const rows = part.map(recipient => {
      // A stable first-send row serializes concurrent requests. Explicit resends get a new row.
      const identity = [event.id, recipient.email];
      if (event.schedule_id) identity.push(event.schedule_id);
      const id = createHash('sha256').update(JSON.stringify(identity)).digest('hex');
      const ref = args.resend ? col.doc() : col.doc(id);
      const { html, text } = draft
        ? editedMeetingReminderEmail(draft, recipient.rsvp_status)
        : meetingReminderEmail(event, { note, rsvpStatus: recipient.rsvp_status });
      return {
        ref,
        data: adminPayloadOf({
          event_id: event.id,
          recipient_email: recipient.email,
          recipient_user_id: recipient.user_id,
          kind: MEETING_REMINDER_KIND,
          schedule_id: event.schedule_id,
          subject,
          body_html: html,
          body_text: text,
          send_at: now,
          sent_at: null,
          status: 'pending',
          error: null,
          attempts: 0,
          created_at: now,
          batch_id: batchId,
          requested_by: args.requestedBy ?? null,
          note,
        }),
      };
    });
    await db.runTransaction(async tx => {
      const current = await tx.get(db.collection('events').doc(event.id));
      if (!current.exists || current.data()?.schedule_id !== event.schedule_id) {
        throw new MeetingReminderError('This meeting changed. Refresh the draft before sending.', 409);
      }
      if (!args.resend) {
        const previous = await tx.getAll(...rows.map(row => row.ref));
        if (previous.some(snap => snap.exists && snap.get('status') !== 'cancelled')) {
          throw new MeetingReminderError('A recipient was just reminded. Review the To line before sending again.', 409);
        }
      }
      for (const row of rows) tx.set(row.ref, row.data);
    });
  }

  return { ...plan, dry_run: false, batch_id: batchId, queued: plan.recipients.length, subject };
}
