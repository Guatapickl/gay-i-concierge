// @vitest-environment jsdom
/** Every Show and tell post appears on its author's profile, newest first. */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Timestamp } from 'firebase/firestore';
import MemberProfilePage from '@/app/community/[id]/page';
import { resetStandIn, store } from './_clientFirestore';

const route = vi.hoisted(() => ({ id: 'author' }));
// One router object for the whole render, as Next.js gives: the page's effect depends on it.
const router = vi.hoisted(() => ({ replace: () => {}, push: () => {} }));
vi.mock('@/lib/firebase/authClient', () => ({
  currentUser: async () => ({ uid: 'reader' }),
  authHeader: async () => ({ Authorization: 'Bearer reader-token' }),
}));
vi.mock('@/lib/directory', () => ({
  getMemberProfile: async (id: string) => ({ id, full_name: id === 'author' ? 'Alex Kim' : 'Sam Rivera', experience_level: 'beginner', interests: [], created_at: '2026-01-01T00:00:00.000Z' }),
}));
vi.mock('@/lib/firebase/client', () => ({ db: {}, clientStorage: () => ({}) }));
vi.mock('next/navigation', () => ({ useParams: () => route, useRouter: () => router }));
vi.mock('firebase/firestore', async importOriginal => (await import('./_clientFirestore')).firestoreStandIn(await importOriginal()));

const at = (iso: string) => Timestamp.fromDate(new Date(iso));
function seed(id: string, row: Record<string, unknown>) {
  store.table('posts').set(id, {
    author_user_id: 'author', title: null, body: '', channel: null, event_id: null,
    is_announcement: false, is_pinned: false, created_at: at('2026-12-01T12:00:00Z'), updated_at: at('2026-12-01T12:00:00Z'),
    ...row,
  });
}

let root: Root;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ preview: null })));
  document.body.innerHTML = '<main></main>';
  root = createRoot(document.querySelector('main')!);
  resetStandIn();
  route.id = 'author';
});
afterEach(async () => {
  await act(() => root.unmount());
  vi.unstubAllGlobals();
});

async function open() {
  await act(async () => root.render(<MemberProfilePage />));
  while (!document.querySelector('#member-posts')) await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
}
const section = () => document.querySelector('section[aria-labelledby="member-posts"]')!;

it("lists the member's link and written posts, with their tools and flags, and no one else's", async () => {
  seed('link', {
    title: 'Agent kit', kind: 'link', link_url: 'https://tools.example.com/agent', tools: ['Claude'], wants_advice: true,
    channel: 'general', created_at: at('2026-12-03T12:00:00Z'),
  });
  seed('write', { title: 'How I built it', kind: 'write', body: 'Steps here.', tools: ['Cursor'], can_demo: true, created_at: at('2026-12-04T12:00:00Z') });
  seed('legacy', { body: 'An old Hub message', channel: 'general', created_at: at('2026-11-01T12:00:00Z') });
  seed('theirs', { title: 'Someone else', author_user_id: 'other', created_at: at('2026-12-05T12:00:00Z') });
  await open();
  expect(section().querySelector('h2')?.textContent).toBe('Show and tell');
  const posts = [...section().querySelectorAll('article')];
  expect(posts.map(p => p.dataset.postId)).toEqual(['write', 'link', 'legacy']);
  expect(posts.map(p => p.querySelector('h3')?.textContent ?? null)).toEqual(['How I built it', 'Agent kit', null]);
  expect(posts[0].querySelector('a[href="/show-and-tell?tool=Cursor"]')?.textContent).toBe('#Cursor');
  expect(posts[0].textContent).toContain('Could demo');
  expect(posts[1].querySelector('a[href="/show-and-tell?tool=Claude"]')?.textContent).toBe('#Claude');
  expect(posts[1].textContent).toContain('Asking for advice');
  expect(posts[1].querySelector<HTMLAnchorElement>('[data-link-preview]')?.href).toBe('https://tools.example.com/agent');
  expect(posts[2].textContent).toContain('An old Hub message');
});

it('says when a member has not shared anything', async () => {
  seed('theirs', { title: 'Someone else', author_user_id: 'other' });
  await open();
  expect(section().querySelectorAll('article')).toHaveLength(0);
  expect(section().textContent).toContain('Nothing shared yet.');
});
