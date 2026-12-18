import { NextResponse } from 'next/server';
import { authorizeMeetingAction } from '@/lib/meetingAuthorization';
import { processDueReminders } from '@/lib/reminders';
import { rescheduleMeeting, RescheduleError } from '@/lib/rescheduleMeeting';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const respond = (body: object, status = 200) =>
  NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });

export async function POST(req: Request) {
  try {
    const auth = await authorizeMeetingAction(req);
    if (!auth.ok) return respond({ error: auth.error }, auth.status);
    const result = await rescheduleMeeting(await req.json().catch(() => null));
    // Delivery runs after commit. A transport failure cannot undo a confirmed move.
    const delivery = result.moved
      ? await processDueReminders(result.queued, result.batch_id).catch(() => null)
      : null;
    return respond({ ok: true, ...result, delivery });
  } catch (error) {
    if (error instanceof RescheduleError) return respond({ error: error.message, moved: false, queued: 0 }, error.status);
    return respond({ error: 'Could not verify the meeting and mail queue. Refresh or retry the same request.' }, 500);
  }
}
