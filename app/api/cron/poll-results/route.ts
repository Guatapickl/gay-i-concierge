import { NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase/admin';
import { hasSecret } from '@/lib/scheduler-secret';
import { runDatePicking } from '@/lib/date-picking-organizer';

export const runtime = 'nodejs';

export async function POST(req: Request) {
  if (!hasSecret(req, process.env.CRON_SECRET)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const datePicking = await runDatePicking(adminDb(), adminAuth());
  return NextResponse.json({ datePicking }, { status: datePicking.errors.length ? 500 : 200 });
}
