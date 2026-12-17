import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

// The real userFromRequest runs; only Firebase's token check is replaced.
const { verifyIdToken } = vi.hoisted(() => ({ verifyIdToken: vi.fn() }));
vi.mock('firebase-admin/app', () => ({ getApps: () => [{}], initializeApp: vi.fn(), applicationDefault: vi.fn(), cert: vi.fn() }));
vi.mock('firebase-admin/auth', () => ({ getAuth: () => ({ verifyIdToken }) }));
vi.mock('firebase-admin/firestore', async importOriginal => ({
  ...await importOriginal<typeof import('firebase-admin/firestore')>(),
  getFirestore: () => ({ collection: () => ({ doc: () => ({ get: async () => { throw new Error('no Firestore in this test'); } }) }) }),
}));

const safety = vi.hoisted(() => ({ fetches: 0 }));
vi.mock('@/lib/link-safety', async importOriginal => {
  const real = await importOriginal<typeof import('@/lib/link-safety')>();
  return { ...real, safeFetch: (...args: Parameters<typeof real.safeFetch>) => { safety.fetches += 1; return real.safeFetch(...args); } };
});

import { GET } from '@/app/api/link-preview/route';
import nextConfig from '@/next.config';
import { middleware } from '@/middleware';
import robots from '@/app/robots';

beforeEach(() => {
  safety.fetches = 0;
  verifyIdToken.mockReset().mockImplementation(async (token: string) => {
    if (token === 'member-token') return { uid: 'member', email: null };
    throw new Error('invalid token');
  });
});

const ask = (url: string, headers: Record<string, string> = { Authorization: 'Bearer member-token' }) =>
  GET(new Request(`https://gayiclub.com/api/link-preview?url=${encodeURIComponent(url)}`, { headers }));

describe('GET /api/link-preview', () => {
  it.each([
    ['no sign-in at all', {}],
    ['the session cookie alone', { Cookie: '__session=valid-looking-cookie' }],
    ['a bad token', { Authorization: 'Bearer forged' }],
  ])('refuses %s before opening anything', async (_name, headers) => {
    const res = await ask('https://example.com/', headers);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'Sign in to see link previews.' });
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(safety.fetches).toBe(0);
  });

  it('asks for an address when none is given', async () => {
    const res = await GET(new Request('https://gayiclub.com/api/link-preview', { headers: { Authorization: 'Bearer member-token' } }));
    expect(res.status).toBe(400);
  });

  it.each([
    ['http://localhost/', 'blocked_name'],
    ['http://localhost:3000/', 'port'],
    ['http://127.0.0.1/', 'blocked_address'],
    ['http://169.254.169.254/latest/meta-data/', 'blocked_address'],
    ['http://metadata.google.internal/computeMetadata/v1/', 'blocked_name'],
    ['http://[::1]/', 'blocked_address'],
    ['http://[fd12::1]/', 'blocked_address'],
    ['http://192.168.1.1/', 'blocked_address'],
    ['https://example.com:8443/', 'port'],
    ['file:///etc/passwd', 'unsupported_scheme'],
  ])('refuses %s with 422 and opens nothing', async (address, reason) => {
    const res = await ask(address);
    expect(res.status).toBe(422);
    expect((await res.json()).reason).toBe(reason);
    expect(safety.fetches).toBe(0);
  });

  it('answers 400 for something that is not a web address', async () => {
    const res = await ask('http://');
    expect(res.status).toBe(400);
    expect((await res.json()).reason).toBe('invalid_url');
  });
});

describe('old addresses', () => {
  it('send the Hub, the Community Feed and Announcements to Show and tell', async () => {
    const rules = await nextConfig.redirects!();
    const find = (source: string) => rules.find(r => r.source === source);
    expect(find('/chat/:path*')).toMatchObject({ destination: '/show-and-tell', permanent: false });
    expect(find('/feed/:path*')).toMatchObject({ destination: '/show-and-tell', permanent: false });
    expect(find('/announcements/:path*')).toMatchObject({ destination: '/show-and-tell?filter=announcements', permanent: false });
  });

  it('keep Show and tell behind sign-in and out of search engines', () => {
    for (const path of ['/show-and-tell', '/show-and-tell/post-1']) {
      expect(middleware(new NextRequest(`https://gayiclub.com${path}`)).headers.get('location')).toBe(`https://gayiclub.com/auth/sign-in?next=${encodeURIComponent(path)}`);
    }
    const disallowed = robots().rules;
    expect(Array.isArray(disallowed) ? null : disallowed.disallow).toEqual(expect.arrayContaining(['/show-and-tell', '/chat', '/feed', '/announcements']));
  });
});
