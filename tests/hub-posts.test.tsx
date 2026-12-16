// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import Hub from '@/app/chat/page';
import Feed from '@/app/feed/page';

vi.mock('@/lib/firebase/authClient', () => ({ currentUser: async () => ({ uid: 'reader' }) }));
vi.mock('@/lib/directory', () => ({ getMemberProfile: async () => ({ full_name: 'Sam Rivera' }) }));
vi.mock('@/lib/events', () => ({ getUpcomingEvents: async () => [] }));
vi.mock('@/lib/firebase/client', () => ({ db: {} }));

// Keep the real createPost, getFeed and Firestore row conversions on both pages.
const posts = vi.hoisted(() => new Map<string, Record<string, unknown>>());
const write = vi.hoisted(() => vi.fn());
vi.mock('firebase/firestore', async importOriginal => ({
  ...await importOriginal<typeof import('firebase/firestore')>(),
  collection: (_db: unknown, name: string) => name,
  doc: vi.fn(),
  getDoc: async () => ({ exists: () => false }),
  addDoc: write,
  query: (name: string) => name,
  getDocs: async (name: string) => ({
    docs: name === 'posts' ? [...posts].map(([id, row]) => ({ id, data: () => row })) : [],
  }),
}));

let root: Root;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  document.body.innerHTML = '<main></main>';
  root = createRoot(document.querySelector('main')!);
  posts.clear();
  write.mockReset().mockImplementation(async (_collection, row) => {
    const id = String(posts.size);
    posts.set(id, row);
    return { id };
  });
});
afterEach(async () => {
  await act(() => root.unmount());
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function button(text: string) {
  const el = [...document.querySelectorAll('button')].find(b => b.textContent === text);
  if (!el) throw new Error('Missing button ' + text);
  return el;
}
async function fill(field: HTMLInputElement | HTMLTextAreaElement, value: string) {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')!.set!.call(field, value);
  await act(() => { field.dispatchEvent(new Event('input', { bubbles: true })); });
}
async function shortcut(field: HTMLElement, key: 'ctrlKey' | 'metaKey') {
  await act(() => {
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', [key]: true, bubbles: true }));
  });
}
async function compose() {
  await act(async () => root.render(<Hub />));
  await act(async () => button('# events').click());
  const title = document.querySelector<HTMLInputElement>('input[aria-label="Post title"]');
  expect(title?.required).toBe(true);
  const body = document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Channel message"]')!;
  await fill(body, '  Bring a demo.  ');
  return { title: title!, body, post: button('Post') };
}

it.each(['button', 'ctrlKey', 'metaKey'] as const)('saves a channel topic via %s and reloads it on the feed', async method => {
  const { title, body, post } = await compose();
  await fill(title, '  Show and tell  ');
  if (method === 'button') await act(async () => post.click());
  else await shortcut(body, method);
  expect(write).toHaveBeenCalledOnce();
  expect(write).toHaveBeenCalledWith('posts', expect.objectContaining({
    title: 'Show and tell', body: 'Bring a demo.', author_user_id: 'reader', channel: 'events',
  }));
  expect([title.value, body.value]).toEqual(['', '']);
  expect(document.querySelector('article h2')?.textContent).toBe('Show and tell');
  await act(async () => root.render(<Feed />));
  const card = document.querySelector('article')!;
  expect(card.querySelector('h2')?.textContent).toBe('Show and tell');
  expect(card.textContent?.match(/Show and tell/g)).toHaveLength(1);
  const time = card.querySelector('time')!;
  expect(card.textContent).toContain('Show and tell');
  expect(card.textContent!.indexOf('Show and tell')).toBeLessThan(card.textContent!.indexOf('Sam Rivera'));
  expect(card.textContent!.indexOf('Sam Rivera')).toBeLessThan(card.textContent!.indexOf(time.textContent!));
  expect(card.textContent!.indexOf(time.textContent!)).toBeLessThan(card.textContent!.indexOf('Bring a demo.'));
});

it('blocks empty and whitespace-only titles and an empty body through both submission paths', async () => {
  const { title, body, post } = await compose();
  for (const value of ['', '   ']) {
    await fill(title, value);
    expect(post.disabled).toBe(true);
    await act(async () => post.click());
    await shortcut(body, 'ctrlKey');
    await shortcut(body, 'metaKey');
  }
  await fill(title, 'Topic');
  await fill(body, '  ');
  expect(post.disabled).toBe(true);
  await shortcut(body, 'ctrlKey');
  expect(write).not.toHaveBeenCalled();
});

it('retains the original draft on a failed write and allows retry', async () => {
  const { title, body, post } = await compose();
  await fill(title, '  Show and tell  ');
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  write.mockRejectedValueOnce(new Error('offline'));
  await act(async () => post.click());
  expect(log).toHaveBeenCalledWith('Failed to create post:', 'offline');
  expect(document.querySelector('[role=alert]')?.textContent).toContain('Failed to post');
  expect([title.value, body.value]).toEqual(['  Show and tell  ', '  Bring a demo.  ']);
  expect(post.disabled).toBe(false);
  await shortcut(body, 'metaKey');
  expect(posts.size).toBe(1);
  expect(document.querySelector('[role=alert]')).toBeNull();
});

it.each([null, undefined, '   '])('leads with the original content once for title %j', async title => {
  posts.set('old', { title, body: 'Legacy message', author_user_id: 'other', created_at: '2026-01-02T12:00:00Z' });
  await act(async () => root.render(<Feed />));
  const card = document.querySelector('article')!;
  expect(card.querySelector('h1,h2,h3,h4,h5,h6')).toBeNull();
  expect(card.textContent).toMatch(/^Legacy message.*Sam Rivera/);
  expect(card.textContent?.match(/Legacy message/g)).toHaveLength(1);
  expect(card.querySelector('time')?.dateTime).toBe('2026-01-02T12:00:00Z');
  expect(card.querySelector('[aria-label="Delete post"]')).toBeNull();
});
