import { renderToString } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import AppLayout from '@/components/AppLayout';
import NewsFeedPage from '@/app/news/page';
import PrivacyPolicy from '@/app/privacy-policy/page';

const state = vi.hoisted(() => ({
  path: '/',
  loading: true,
  user: null as { uid: string } | null,
}));

vi.mock('next/navigation', () => ({ usePathname: () => state.path }));
vi.mock('@/hooks/useCurrentUser', () => ({ useCurrentUser: () => state }));
vi.mock('@/lib/firebase/client', () => ({ db: {} }));

function render(path: string, children: React.ReactNode, loading = true, user: typeof state.user = null) {
  Object.assign(state, { path, loading, user });
  return renderToString(<AppLayout>{children}</AppLayout>);
}

it.each(['/', '/agenda', '/auth/sign-in', '/alerts/unsubscribe', '/accessibility', '/terms-of-use'])(
  'keeps the public shell and content on %s during auth restoration', path => {
    const html = render(path, <p>Public content</p>);
    expect(html).toContain('site-header');
    expect(html).toContain('Public content');
    expect(html).not.toContain('Signing you in');
  },
);

it('renders the public news heading before auth and for signed-out readers', () => {
  for (const loading of [true, false]) {
    const html = render('/news', <NewsFeedPage />, loading);
    expect(html).toContain('site-header');
    expect(html).toContain('News feed');
    expect(html).not.toContain('animate-spin');
  }
});

it('keeps the updated privacy policy available without a name check', () => {
  const html = render('/privacy-policy', <PrivacyPolicy />, false, { uid: 'member' });
  expect(html).toContain('Effective 2026-12-17');
  expect(html).toContain('whether you have been asked for a display name');
});

it.each(['/community', '/events/meeting', '/profile', '/show-and-tell/post'])(
  'keeps the shell but withholds %s until auth and the name check finish', path => {
    const pending = render(path, <p>Member content</p>);
    expect(pending).toContain('site-header');
    expect(pending).toContain('main-content');
    expect(pending).not.toContain('Member content');
    expect(pending).not.toContain('animate-spin');

    const confirmed = render(path, <p>Member content</p>, false, { uid: 'member' });
    expect(confirmed).toContain('Loading your profile');
    expect(confirmed).not.toContain('Member content');
  },
);
