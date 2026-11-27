import { NextResponse } from 'next/server';
import { adminAuth, adminDb, isAdminUid, userFromRequest } from '@/lib/firebase/admin';
import { PollActionError } from '@/lib/poll-ballots';
import { computeDatePickingResults } from '@/lib/date-picking-organizer';

export const runtime = 'nodejs';
const NO_STORE = { 'Cache-Control': 'private, no-store' };

/**
 * The results page's data (organizers only): every day ranked fewest
 * unavailable then most preferred (D2), the days dropped because Robert
 * marked them unavailable (D3), who cannot make each day, who did not answer,
 * and what was booked (D6). While voting is open it shows the standings so far.
 */
export async function GET(req: Request, ctx: { params: Promise<{ month: string }> }) {
  const user = await userFromRequest(req);
  if (!user) return NextResponse.json({ error: 'Sign in first.' }, { status: 401, headers: NO_STORE });
  if (!(await isAdminUid(user.uid))) return NextResponse.json({ error: 'Organizers only.' }, { status: 403, headers: NO_STORE });
  try {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- internal fields stay on the server
    const { organizerUid, bookingDay, notBookedReason, ballotRevision, ...results } = await computeDatePickingResults(adminDb(), adminAuth(), (await ctx.params).month);
    return NextResponse.json(results, { headers: NO_STORE });
  } catch (error) {
    if (error instanceof PollActionError) return NextResponse.json({ error: error.message }, { status: error.status, headers: NO_STORE });
    console.error('Date picking results failed', error);
    return NextResponse.json({ error: 'Could not load the results.' }, { status: 500, headers: NO_STORE });
  }
}
