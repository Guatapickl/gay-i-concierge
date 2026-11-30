import type { Firestore, Transaction } from 'firebase-admin/firestore';
import { adminRowOf } from './firebase/adminDb';
import { resolveDatePickingDeadline, offeredDays, datePickingOptionId, type CalendarMeeting } from './date-picking-days';
import { dateLabel, pollDateTimestamp } from './meeting-workflow-dates';
import type { MeetingPoll, MeetingPollOption } from '@/types/supabase';

/** When the schedule has changed since the last tick, expose the newly
 * eligible calendar days immediately, including previously hidden dates. */
export function currentCalendarOptions(poll: MeetingPoll, closesAt: string | null, stored: MeetingPollOption[]) {
  if (closesAt === poll.closes_at) return stored;
  return offeredDays(poll.target_month!, closesAt).map((day, sort_order) => ({
    id: datePickingOptionId(poll.id, day), poll_id: poll.id, label: dateLabel(day),
    option_datetime: pollDateTimestamp(day), date_only: true, sort_order,
  }));
}

/** Read the actual schedule in the transaction that will accept a ballot,
 * claim a notice or finalize the results. An overlapping schedule edit retries it. */
export async function readDatePickingDeadline(tx: Transaction, db: Firestore, month: string, sourceEventId?: string | null, openedAt?: string | null) {
  const events = await tx.get(db.collection('events'));
  return resolveDatePickingDeadline(events.docs.map(doc => adminRowOf<CalendarMeeting>(doc)), month, sourceEventId, openedAt);
}
