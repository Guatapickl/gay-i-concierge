/**
 * GET /api/link-preview?url=<address>: the preview card for a link in a
 * Show and tell post or in the composer.
 *
 * Signed-in members only, by ID token (Authorization: Bearer). The session
 * cookie is not accepted here, so another site cannot make a member's browser
 * trigger a fetch. Addresses the guard refuses (private, local and
 * cloud-internal, directly or through a redirect) get 422 and are never
 * contacted. A page that gives nothing, refuses or cannot be reached gets
 * { preview: null }; the post still shows a plain link. There is no time
 * limit of its own yet: a slow page holds the request until the member's
 * browser leaves (req.signal) or the host's request timeout ends it.
 */
import { NextResponse } from 'next/server';
import { userFromRequest } from '@/lib/firebase/admin';
import { getLinkPreview } from '@/lib/link-preview';
import { LinkRefused } from '@/lib/link-safety';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'private, no-store' };

export async function GET(req: Request) {
  const user = await userFromRequest(req);
  if (!user) return NextResponse.json({ error: 'Sign in to see link previews.' }, { status: 401, headers });
  const address = new URL(req.url).searchParams.get('url')?.trim();
  if (!address) return NextResponse.json({ error: 'Add a web address.' }, { status: 400, headers });
  try {
    const preview = await getLinkPreview(address, { signal: req.signal });
    return NextResponse.json({ preview }, { headers });
  } catch (err) {
    if (err instanceof LinkRefused) {
      return NextResponse.json({ error: err.message, reason: err.reason }, { status: err.reason === 'invalid_url' ? 400 : 422, headers });
    }
    if (!req.signal.aborted) console.error('link preview failed:', (err as Error).message);
    return NextResponse.json({ preview: null }, { headers });
  }
}
