import { createHash } from 'node:crypto';
import { adminDb } from './firebase/admin';
import { adminPayloadOf, adminRowOf } from './firebase/adminDb';
import { isPollOpen } from './poll-scheduling';
import { currentCalendarOptions, readDatePickingDeadline } from './date-picking-deadline';
import { DATE_PICKING_KIND } from './date-picking-days';
import type { MeetingPoll, MeetingPollOption } from '@/types/supabase';

export class PollActionError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}
export function ballotDocId(pollId: string, userId: string) {
  return createHash('sha256').update(JSON.stringify([pollId, userId])).digest('hex');
}
/**
 * Date picking ballot: the member names the days they cannot make and the days
 * they prefer; every other offered day is available. Any number of days may be
 * preferred, including all of them or none. Both lists may be empty: pressing
 * Save without changing anything is a real answer ("every day works").
 */
export function validateDateBallot(optionIds: string[], input: unknown) {
  const invalid = () => new PollActionError('Mark each day as available, preferred or unavailable, then save again.');
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw invalid();
  const { unavailableOptionIds, preferredOptionIds } = input as Record<string, unknown>;
  if (!Array.isArray(unavailableOptionIds) || !Array.isArray(preferredOptionIds)) throw invalid();
  const marked = [...unavailableOptionIds, ...preferredOptionIds];
  // No duplicates within or across the lists: a day is unavailable or preferred, never both.
  if (!optionIds.length || new Set(marked).size !== marked.length || marked.some(id => typeof id !== 'string' || !optionIds.includes(id))) throw invalid();
  const unavailable = new Set(unavailableOptionIds as string[]);
  const preferred = new Set(preferredOptionIds as string[]);
  const ordered = [...optionIds].sort();
  return {
    availableOptionIds: ordered.filter(id => !unavailable.has(id)),
    unavailableOptionIds: ordered.filter(id => unavailable.has(id)),
    preferredOptionIds: ordered.filter(id => preferred.has(id)),
  };
}
export async function savePollBallot(pollId: string, userId: string, input: unknown, now = new Date()) {
  const db = adminDb();
  const pollRef = db.collection('meeting_polls').doc(pollId);
  const ballotRef = db.collection('meeting_poll_ballots').doc(ballotDocId(pollId, userId));
  await db.runTransaction(async tx => {
    const [pollSnap, options, existing] = await Promise.all([tx.get(pollRef), tx.get(db.collection('meeting_poll_options').where('poll_id', '==', pollId)), tx.get(ballotRef)]);
    if (!pollSnap.exists) throw new PollActionError('Poll not found.', 404);
    const poll = adminRowOf<MeetingPoll>(pollSnap);
    if (poll.kind !== DATE_PICKING_KIND) throw new PollActionError('Ranked date polls are archived.', 410);
    if (!poll.target_month) throw new PollActionError('Missing calendar month.', 409);
    const deadline = await readDatePickingDeadline(tx, db, poll.target_month, poll.source_event_id, poll.opened_at);
    if (!isPollOpen({ ...poll, closes_at: deadline.closesAt }, now.getTime())) throw new PollActionError('Voting has closed. Your previous response has been kept.', 409);
    const stored = options.docs.map(doc => adminRowOf<MeetingPollOption>(doc));
    const optionIds = currentCalendarOptions(poll, deadline.closesAt, stored).map(option => option.id);
    const ballot = validateDateBallot(optionIds, input);
    tx.set(ballotRef, adminPayloadOf({
      poll_id: pollId,
      user_id: userId,
      available_option_ids: ballot.availableOptionIds,
      unavailable_option_ids: ballot.unavailableOptionIds,
      preferred_option_ids: ballot.preferredOptionIds,
      created_at: existing.data()?.created_at ?? now.toISOString(),
      updated_at: now.toISOString(),
    }));
    // Serialize ballot submissions with close/booking transactions on the poll.
    tx.update(pollRef, { ballot_revision: Number(pollSnap.data()?.ballot_revision || 0) + 1 });
  });
  return { ok: true };
}
