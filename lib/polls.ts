import { orderBy, where } from 'firebase/firestore';
import { getRow, listRows } from './firebase/db';
import { DATE_PICKING_KIND, isMonth } from './date-picking-days';
import { isPollOpen } from './poll-scheduling';
import type { MeetingPoll, MeetingPollOption } from '@/types/supabase';

export type PollWithOptions = MeetingPoll & { options: MeetingPollOption[] };

export async function getOpenCalendar(): Promise<MeetingPoll | null> {
  try {
    const cycles = await listRows<MeetingPoll>('meeting_polls', where('kind', '==', DATE_PICKING_KIND));
    return cycles.filter(p => isMonth(p.target_month) && isPollOpen(p))
      .sort((a, b) => b.created_at.localeCompare(a.created_at))[0] ?? null;
  } catch (error) {
    console.error('Could not load the current date-picking calendar:', error);
    return null;
  }
}

export async function getPoll(id: string): Promise<PollWithOptions | null> {
  try {
    const [poll, options] = await Promise.all([
      getRow<MeetingPoll>('meeting_polls', id),
      listRows<MeetingPollOption>('meeting_poll_options', where('poll_id', '==', id), orderBy('sort_order', 'asc')),
    ]);
    if (!poll) return null;
    return { ...poll, options };
  } catch (err) {
    console.error('Error fetching poll:', (err as Error).message);
    return null;
  }
}
