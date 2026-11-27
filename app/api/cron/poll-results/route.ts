import { NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase/admin';
import { automationAuthorized } from '@/lib/meeting-automation';
import { runPollOutcomes } from '@/lib/poll-outcomes';
import { runDatePicking } from '@/lib/date-picking-organizer';
export const runtime = 'nodejs';
/**
 * The five-minute scheduler (`pollResultsTick` in functions/src/index.ts).
 * Closes the old ranked polls, then runs date picking: start a month after a
 * meeting ends, send the mid-week reminder, close, rank and book. Each half
 * runs even if the other fails.
 */
export async function POST(req: Request) {
  if (!automationAuthorized(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const now = new Date();
  let polls: Awaited<ReturnType<typeof runPollOutcomes>> | { error: string };
  try { polls = await runPollOutcomes(now); } catch (error) { polls = { error: error instanceof Error ? error.message : 'Poll finalization failed' }; }
  const datePicking = await runDatePicking(adminDb(), adminAuth(), now);
  const failed = 'error' in polls || polls.errors.length > 0 || datePicking.errors.length > 0;
  return NextResponse.json({ ...('error' in polls ? { pollError: polls.error } : polls), datePicking }, { status: failed ? 500 : 200 });
}
