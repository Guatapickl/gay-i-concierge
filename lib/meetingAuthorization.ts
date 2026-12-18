import { timingSafeEqual } from 'node:crypto';
import { isAdminUid, userFromRequest } from './firebase/admin';

function bearer(req: Request): string | null {
  const header = req.headers.get('authorization') || '';
  return header.toLowerCase().startsWith('bearer ') ? header.slice('bearer '.length) : null;
}

function isCronCaller(req: Request): boolean {
  const expected = process.env.CRON_SECRET;
  const token = bearer(req);
  if (!expected || !token) return false;
  const a = Buffer.from(token);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function authorizeMeetingAction(req: Request): Promise<{ ok: true; by: string } | { ok: false; status: number; error: string }> {
  const user = await userFromRequest(req);
  if (user) {
    if (await isAdminUid(user.uid)) return { ok: true, by: user.email ?? user.uid };
    return { ok: false, status: 403, error: 'forbidden: organizers only' };
  }
  if (isCronCaller(req)) return { ok: true, by: 'automation' };
  return { ok: false, status: 401, error: 'unauthorized' };
}
