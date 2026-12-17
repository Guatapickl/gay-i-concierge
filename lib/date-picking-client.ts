/**
 * Browser side of date picking: load a month's calendar and the member's own
 * saved days, and save through the authenticated calendar ballot endpoint.
 */
import { onSnapshot, orderBy, query, where } from 'firebase/firestore';
import { authHeader } from './firebase/authClient';
import { col, listRows, rowOf } from './firebase/db';
import { DATE_PICKING_KIND, datePickingOptionId, isMonth, offeredDays, resolveDatePickingDeadline, type DateBallotInput } from './date-picking-days';
import type { Event, MeetingPoll, MeetingPollBallot, MeetingPollOption } from '@/types/supabase';

export type DatePickingSchedule = { meetings: Event[]; cycles: MeetingPoll[] };

/** Resolve every active cycle against the same meeting snapshot. Final results keep their recorded deadline. */
export function calendarSchedule(meetings: Event[], polls: MeetingPoll[]): DatePickingSchedule {
  const cycles = polls.map(poll => {
    if (!isMonth(poll.target_month) || poll.status === 'closed') return poll;
    const deadline = resolveDatePickingDeadline(meetings, poll.target_month, poll);
    return { ...poll, closes_at: deadline.closesAt, deadline_event_id: deadline.eventId, reminder_due_at: deadline.reminderAt };
  });
  return { meetings, cycles };
}

export function watchCalendarSchedule(changed: (schedule: DatePickingSchedule | null) => void, failed: (error: Error) => void) {
  let meetings: Event[] | null = null;
  let cycles: MeetingPoll[] | null = null;
  let stopped = false;
  const publish = () => { if (!stopped) changed(meetings && cycles ? calendarSchedule(meetings, cycles) : null); };
  const onError = (error: Error) => { stopped = true; failed(error); };
  const stopMeetings = onSnapshot(col('events'), { includeMetadataChanges: true }, snapshot => {
    meetings = snapshot.metadata.fromCache ? null : snapshot.docs.map(doc => rowOf<Event>(doc));
    publish();
  }, onError);
  const stopCycles = onSnapshot(query(col('meeting_polls'), where('kind', '==', DATE_PICKING_KIND)), { includeMetadataChanges: true }, snapshot => {
    cycles = snapshot.metadata.fromCache ? null : snapshot.docs.map(doc => rowOf<MeetingPoll>(doc));
    publish();
  }, onError);
  return () => { stopped = true; stopMeetings(); stopCycles(); };
}

export function calendarOptions(month: string, pollId: string, closesAt: string | null) {
  return Object.fromEntries(offeredDays(month, closesAt).map(day => [day, datePickingOptionId(pollId, day)]));
}

export const PENDING_DEADLINE = 'Deadline pending until the preceding month’s meeting is scheduled.';

/** Closed cycles display the exact options retained when the results were finalized. */
export function getFinalCalendarOptions(pollId: string) {
  return listRows<MeetingPollOption>('meeting_poll_options', where('poll_id', '==', pollId), orderBy('sort_order', 'asc'));
}

/** The member's saved days, or null when they have never pressed Save my dates. */
export async function getMyDates(pollId: string, userId: string): Promise<DateBallotInput | null> {
  const ballots = await listRows<MeetingPollBallot>('meeting_poll_ballots', where('poll_id', '==', pollId), where('user_id', '==', userId));
  const ballot = ballots.sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0];
  return ballot ? { unavailableOptionIds: ballot.unavailable_option_ids ?? [], preferredOptionIds: ballot.preferred_option_ids ?? [] } : null;
}

/** The server replaces the whole ballot in one transaction; a failed save leaves the previous one in place. */
export async function saveMyDates(pollId: string, ballot: DateBallotInput): Promise<void> {
  const response = await fetch(`/api/polls/${encodeURIComponent(pollId)}/ballot`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(await authHeader()) },
    body: JSON.stringify(ballot),
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error || 'Could not save your dates. Please try again.');
  }
}
