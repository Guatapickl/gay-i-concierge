import { NextResponse } from 'next/server';
import { adminAuth, adminDb, isAdminUid, userFromRequest } from '@/lib/firebase/admin';
import { PollActionError } from '@/lib/poll-ballots';
import { datePickingOverview, sendDatePickingNow, setDatePickingHold } from '@/lib/date-picking-organizer';

export const runtime = 'nodejs';
const NO_STORE = { 'Cache-Control': 'private, no-store' };

/**
 * Organizer controls for date picking (D1): GET the next month and every
 * cycle; POST `{ action: 'send_now' | 'hold' | 'release', month: 'YYYY-MM' }`.
 * Signed in (401) and listed in `app_admins` (403), checked before anything
 * is read or written.
 */
async function organizer(req: Request): Promise<{ uid: string } | NextResponse> {
  const user = await userFromRequest(req);
  if (!user) return NextResponse.json({ error: 'Sign in first.' }, { status: 401, headers: NO_STORE });
  if (!(await isAdminUid(user.uid))) return NextResponse.json({ error: 'Organizers only.' }, { status: 403, headers: NO_STORE });
  return { uid: user.uid };
}

function failure(error: unknown) {
  if (error instanceof PollActionError) return NextResponse.json({ error: error.message }, { status: error.status, headers: NO_STORE });
  console.error('Date picking organizer action failed', error);
  return NextResponse.json({ error: 'Something went wrong. Nothing was sent.' }, { status: 500, headers: NO_STORE });
}

export async function GET(req: Request) {
  const who = await organizer(req);
  if (who instanceof NextResponse) return who;
  try {
    return NextResponse.json(await datePickingOverview(adminDb()), { headers: NO_STORE });
  } catch (error) { return failure(error); }
}

export async function POST(req: Request) {
  const who = await organizer(req);
  if (who instanceof NextResponse) return who;
  let body: { action?: unknown; month?: unknown };
  try {
    const raw = await req.text();
    if (raw.length > 2000) return NextResponse.json({ error: 'Request too large.' }, { status: 413, headers: NO_STORE });
    body = JSON.parse(raw);
  } catch { return NextResponse.json({ error: 'Invalid request.' }, { status: 400, headers: NO_STORE }); }
  const month = typeof body?.month === 'string' ? body.month : '';
  try {
    if (body?.action === 'send_now') return NextResponse.json(await sendDatePickingNow(adminDb(), adminAuth(), month, who.uid), { headers: NO_STORE });
    if (body?.action === 'hold' || body?.action === 'release') return NextResponse.json(await setDatePickingHold(adminDb(), month, body.action === 'hold', who.uid), { headers: NO_STORE });
    return NextResponse.json({ error: 'Unknown action.' }, { status: 400, headers: NO_STORE });
  } catch (error) { return failure(error); }
}
