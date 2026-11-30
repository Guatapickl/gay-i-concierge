/** Open or correct a scheduled vote on the existing member site. Keep mail
 * staged for the club-branded worker. By default only display the plan.
 */
/* eslint-disable no-console -- write the operator's read-only plan and verification to stdout */
import { adminAuth, adminDb } from '@/lib/firebase/admin';
import { adminRowOf } from '@/lib/firebase/adminDb';
import { openDatePicking, scheduledMeetings, type ScheduledMeeting } from '@/lib/date-picking';
import { datePickingAudience } from '@/lib/date-picking-organizer';
import { datePickingPollId, isMonth, offeredDays, resolveDatePickingDeadline } from '@/lib/date-picking-days';

async function main() {
  const [month, action, ...extra] = process.argv.slice(2);
  if (!isMonth(month) || (action && action !== '--apply') || extra.length) {
    throw new Error('Usage: open-dates-before-rollout YYYY-MM [--apply]');
  }
  if (!process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID) throw new Error('Set the intended Firebase project.');
  const db = adminDb();
  const pollId = datePickingPollId(month);
  const state = async () => {
    const [poll, options, ballots, mail] = await Promise.all([
      db.collection('meeting_polls').doc(pollId).get(),
      ...['meeting_poll_options', 'meeting_poll_ballots', 'email_reminders'].map(name => db.collection(name).where('poll_id', '==', pollId).get()),
    ] as const);
    const cycle = adminRowOf<{ opened_at?: string | null; closes_at?: string | null; status?: string; source_event_id?: string | null; deadline_event_id?: string | null; deadline_from_opening_meeting?: boolean; results_queued_at?: string }>(poll);
    return { status: cycle.status ?? null, openedAt: cycle.opened_at ?? null, sourceEventId: cycle.source_event_id, deadlineFromOpeningMeeting: cycle.deadline_from_opening_meeting === true, resultsQueued: !!cycle.results_queued_at,
      closesAt: cycle.closes_at ?? null, deadlineEventId: cycle.deadline_event_id ?? null,
      options: options.size, ballots: ballots.size, mail: mail.size,
      awaitingClubSender: mail.docs.filter(d => d.get('status') === 'awaiting_club_sender').length,
      sent: mail.docs.filter(d => d.get('sent_at') || d.get('status') === 'sent').length };
  };
  const [snapshot, before, audience] = await Promise.all([db.collection('events').get(), state(), datePickingAudience(db, adminAuth())]);
  const events = snapshot.docs.map(doc => adminRowOf<ScheduledMeeting>(doc));
  const source = before.sourceEventId === undefined ? scheduledMeetings(events).get(month)?.id ?? null : before.sourceEventId;
  if (!before.status && !source) throw new Error('No preceding meeting is scheduled.');
  const deadline = before.status === 'closed' || before.resultsQueued
    ? { eventId: before.deadlineEventId, closesAt: before.closesAt }
    : resolveDatePickingDeadline(events, month, { source_event_id: source, opened_at: before.openedAt, deadline_from_opening_meeting: before.deadlineFromOpeningMeeting });
  console.log(JSON.stringify({ mode: action ?? 'read-only', project: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
    month, source, deadline, days: offeredDays(month, deadline.closesAt).length, recipients: audience.recipients.length, before }));
  if (action) {
    const result = await openDatePicking(db, { month, openedAt: new Date(), createdBy: null, startedBy: 'automatic',
      sourceEventId: source, respectHold: true, stagedAudience: audience.recipients });
    console.log(JSON.stringify({ checkedAt: new Date().toISOString(), created: result.created, held: result.held, after: await state() }));
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
