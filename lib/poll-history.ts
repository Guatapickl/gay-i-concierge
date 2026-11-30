import type { Firestore } from 'firebase-admin/firestore';
import { adminRowOf } from './firebase/adminDb';
import { DATE_PICKING_KIND } from './date-picking-days';
import type { PollReportInput } from './poll-report';
import type { MeetingPoll, MeetingPollOption, MeetingPollVote, MeetingPollBallot } from '@/types/supabase';

/** Organizer archive. Preserve the two ballot formats and any saved outcome exactly as recorded. */
export async function readPollHistory(db: Firestore, id: string) {
  const poll = await db.collection('meeting_polls').doc(id).get();
  if (!poll.exists || poll.data()?.kind === DATE_PICKING_KIND) return null;
  const records = (collection: string) => db.collection(collection).where('poll_id', '==', id).get();
  const [options, votes, ballots, outcome, decision] = await Promise.all([
    records('meeting_poll_options'),
    records('meeting_poll_votes'),
    records('meeting_poll_ballots'),
    db.collection('poll_outcomes').doc(id).get(),
    db.collection('poll_owner_decisions').doc(`tie-${id}`).get(),
  ]);
  return {
    poll: adminRowOf<MeetingPoll>(poll),
    options: options.docs.map((d) => adminRowOf<MeetingPollOption>(d)).sort((a, b) => a.sort_order - b.sort_order),
    votes: votes.docs.map((d) => adminRowOf<MeetingPollVote>(d)),
    ballots: ballots.docs.map((d) => adminRowOf<MeetingPollBallot>(d)),
    outcome: outcome.exists ? adminRowOf<PollReportInput>(outcome) : null,
    decision: decision.exists ? decision.data() : null,
  };
}
