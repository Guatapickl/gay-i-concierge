import { timingSafeEqual } from 'node:crypto';

export function hasSecret(req: Request, expected: string | undefined): boolean {
  if (!expected) return false;
  const header = req.headers.get('authorization') || '';
  const token = /^Bearer /i.test(header) ? header.slice(7) : '';
  const a = Buffer.from(token), b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
