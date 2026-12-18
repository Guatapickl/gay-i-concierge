/** Editable plain text shared by the organizer form and the reminder route. */
export type MeetingReminderDraft = { to: string[]; subject: string; body: string };

// Same organizer note contract as 6c2c31256499:app/api/events/remind/route.ts:33.
export const NOTE_MAX = 2000;
export const CURRENT_RSVP = '{{current_rsvp}}';

// Accept bare mailboxes only. Each array entry becomes exactly one envelope destination.
const MAILBOX = /^[A-Z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Z0-9!#$%&'*+/=?^_`{|}~-]+)*@(?:[A-Z0-9](?:[A-Z0-9-]{0,61}[A-Z0-9])?\.)+[A-Z0-9](?:[A-Z0-9-]{0,61}[A-Z0-9])?$/i;

// Club email confirmations and Firebase action codes are issued to one inbox.
const PERSONAL_ACTION = /\/alerts\/(?:unsubscribe\/)?confirm\/?\?[^\s<>"']*\btoken=|[?&]oobCode=/i;

export function parseReminderDraft(value: unknown): { draft: MeetingReminderDraft } | { error: string } {
  if (!value || typeof value !== 'object') return { error: 'A complete reminder draft is required.' };
  const { to, subject, body } = value as Partial<Record<keyof MeetingReminderDraft, unknown>>;
  if (!Array.isArray(to) || !to.length) return { error: 'Enter at least one email address in To.' };
  const emails = new Set<string>();
  for (const item of to) {
    const email = typeof item === 'string' ? item.trim().toLowerCase() : '';
    if (email.length > 254 || !MAILBOX.test(email)) return { error: 'Enter a valid email address for each recipient.' };
    emails.add(email);
  }
  if (typeof subject !== 'string' || !subject.trim() || /[\r\n]/.test(subject)) {
    return { error: 'Enter a subject on a single line.' };
  }
  if (typeof body !== 'string' || !body.trim()) return { error: 'Enter a message.' };
  if (PERSONAL_ACTION.test(subject) || PERSONAL_ACTION.test(body)) {
    return { error: 'Remove the personal confirmation or sign-in link. Use the event or unsubscribe page instead.' };
  }
  return { draft: { to: [...emails], subject, body } };
}
