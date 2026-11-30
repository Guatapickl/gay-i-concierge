/** Open a scheduled vote on the existing member site. Keep the invitation
 * and day-four reminder queued for the club-branded worker after rollout.
 * The default is a read-only plan. All user-facing dates come from the event.
 */
/* eslint-disable no-console -- write the operator's read-only plan and verification to stdout */
import { adminAuth, adminDb } from '@/lib/firebase/admin';
import { adminRowOf } from '@/lib/firebase/adminDb';
import { openDatePicking, scheduledMeetings, type ScheduledMeeting } from '@/lib/date-picking';
import { datePickingAudience } from '@/lib/date-picking-organizer';
import { closesAtFor, datePickingPollId, isMonth, offeredDays } from '@/lib/date-picking-days';

async function main() {
  const [month, expectedCutoff, action] = process.argv.slice(2);
  if (!isMonth(month) || !Number.isFinite(Date.parse(expectedCutoff)) || (action && action !== '--apply')) {
    throw new Error('Usage: open-dates-before-rollout YYYY-MM expected-cutoff-ISO [--apply]');
  }
  if (!process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID) throw new Error('Set the intended Firebase project.');
  const db = adminDb();
  const events = await db.collection('events').get();
  const source = scheduledMeetings(events.docs.map(doc => adminRowOf<ScheduledMeeting>(doc))).get(month);
  if (!source) throw new Error('No preceding meeting is scheduled.');
  const cutoff = closesAtFor(source.event_datetime);
  if (Date.parse(cutoff) !== Date.parse(expectedCutoff)) throw new Error('The scheduled meeting gives a different cutoff.');
  const audience = await datePickingAudience(db, adminAuth());
  const pollId = datePickingPollId(month);
  const state = async () => {
    const [poll, options, ballots, mail] = await Promise.all([
      db.collection('meeting_polls').doc(pollId).get(),
      ...['meeting_poll_options', 'meeting_poll_ballots', 'email_reminders'].map(name => db.collection(name).where('poll_id', '==', pollId).get()),
    ] as const);
    const cycle = adminRowOf<{ closes_at?: string; status?: string }>(poll);
    return { status: cycle.status ?? null, closesAt: cycle.closes_at ?? null, options: options.size,
      ballots: ballots.size, mail: mail.size, awaitingClubSender: mail.docs.filter(d => d.data().status === 'awaiting_club_sender').length };
  };
  console.log(JSON.stringify({ mode: action ?? 'read-only', project: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
    month, source: source.id, cutoff, days: offeredDays(month, cutoff).length, recipients: audience.recipients.length, before: await state() }));
  if (action) {
    const result = await openDatePicking(db, { month, openedAt: new Date(), createdBy: null, startedBy: 'automatic',
      sourceEventId: source.id, expectedCutoff: cutoff, respectHold: true, stagedAudience: audience.recipients });
    console.log(JSON.stringify({ checkedAt: new Date().toISOString(), created: result.created, held: result.held, after: await state() }));
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
