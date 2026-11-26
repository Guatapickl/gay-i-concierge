/**
 * Browser side of date picking: load a month's calendar and the member's own
 * saved days, and save through the same authenticated endpoint the ranked
 * polls use (`/api/polls/[id]/ballot`, `savePollBallot`).
 */
import { where } from 'firebase/firestore';
import { authHeader } from './firebase/authClient';
import { listRows } from './firebase/db';
import { getPoll, type PollWithOptions } from './polls';
import { DATE_PICKING_KIND, datePickingPollId, type DateBallotInput } from './date-picking-days';
import type { MeetingPollBallot } from '@/types/supabase';

/** The month's calendar, or null when no date picking exists for that month. */
export async function getDatePicking(month: string): Promise<PollWithOptions | null> {
  const poll = await getPoll(datePickingPollId(month));
  return poll && poll.kind === DATE_PICKING_KIND ? poll : null;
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
