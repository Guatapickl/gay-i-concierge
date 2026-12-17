// @vitest-environment jsdom
/**
 * The Hub (/chat) and Community Feed (/feed) page tests, carried over to the
 * Show and tell stream that replaced both pages, plus what the stream adds:
 * link previews, tool tags, the advice and demo flags, and photos.
 * Firestore is the in-memory stand-in in tests/_clientFirestore.ts.
 */
import { File as NodeFile } from 'node:buffer';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { serverTimestamp, Timestamp, type FieldValue } from 'firebase/firestore';
import ShowAndTell from '@/app/show-and-tell/page';
import { MEMBER_LINK_REL } from '@/components/feed/RichText';
import { FEED_PAGE_SIZE } from '@/lib/posts';
import { MAX_PICTURES_PER_POST } from '@/lib/picture-files';
import { resetStandIn, store, write, writesTo } from './_clientFirestore';

type Row = Record<string, unknown>;

const upload = vi.hoisted(() => vi.fn());
const removed = vi.hoisted(() => vi.fn());
const nav = vi.hoisted(() => {
  let search = '';
  const listeners = new Set<() => void>();
  return {
    replace: (() => {}) as (url: string) => void,
    get: () => search,
    set(next: string) { search = next; listeners.forEach(listener => listener()); },
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  };
});
const upcoming = vi.hoisted(() => [] as { id: string; title: string; event_datetime: string }[]);

vi.mock('@/lib/firebase/authClient', () => ({
  currentUser: async () => ({ uid: 'reader' }),
  authHeader: async () => ({ Authorization: 'Bearer reader-token' }),
}));
vi.mock('@/lib/directory', () => ({ getMemberProfile: async () => ({ full_name: 'Sam Rivera' }) }));
vi.mock('@/lib/events', () => ({ getUpcomingEvents: async () => upcoming }));
vi.mock('@/lib/firebase/client', () => ({ db: {}, clientStorage: () => ({}) }));
vi.mock('@/lib/post-pictures', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/post-pictures')>(),
  measurePicture: async () => ({ width: 1, height: 1 }),
  uploadPostPictures: upload,
  removePictures: removed,
  pictureUrl: async (path: string) => `blob:stored/${path}`,
}));
vi.mock('next/navigation', async () => {
  const { useSyncExternalStore } = await import('react');
  // One router object for the whole render, as Next.js gives.
  const router = { replace: (url: string) => { nav.replace(url); nav.set(url.split('?')[1] ?? ''); }, push: () => {} };
  return {
    useRouter: () => router,
    usePathname: () => '/show-and-tell',
    useSearchParams: () => new URLSearchParams(useSyncExternalStore(nav.subscribe, nav.get, nav.get)),
  };
});
vi.mock('firebase/firestore', async importOriginal => (await import('./_clientFirestore')).firestoreStandIn(await importOriginal()));

const at = (iso: string) => Timestamp.fromDate(new Date(iso));
/** A post as the old Hub and Feed composers stored it. */
function seed(id: string, row: Row) {
  store.table('posts').set(id, {
    author_user_id: 'other', title: null, body: '', channel: null, event_id: null,
    is_announcement: false, is_pinned: false, created_at: at('2026-12-01T12:00:00Z'), updated_at: at('2026-12-01T12:00:00Z'),
    ...row,
  });
}
const postWrites = () => writesTo('posts');
const fetchPreview = vi.fn();

let root: Root;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', fetchPreview);
  vi.stubGlobal('confirm', () => true);
  Object.defineProperty(URL, 'createObjectURL', { value: () => 'blob:draft', configurable: true });
  Object.defineProperty(URL, 'revokeObjectURL', { value: () => {}, configurable: true });
  document.body.innerHTML = '<main></main>';
  root = createRoot(document.querySelector('main')!);
  resetStandIn();
  window.localStorage.clear();
  nav.set('');
  nav.replace = vi.fn();
  upcoming.length = 0;
  removed.mockReset().mockResolvedValue(undefined);
  upload.mockReset().mockImplementation(async (_author: string, _post: string, pictures: unknown[]) =>
    pictures.map((_, n) => ({ name: `${n + 1}.png`, width: 1, height: 1 })));
  fetchPreview.mockReset().mockResolvedValue(new Response(JSON.stringify({ preview: null })));
});
afterEach(async () => {
  await act(() => root.unmount());
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Let pending loads finish; a condition that never holds fails at the test timeout. */
async function until(check: () => boolean) {
  while (!check()) await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
}
const cards = () => [...document.querySelectorAll('article')];
const badges = (el: Element) => [...el.querySelectorAll('.badge')].map(b => b.textContent?.trim());
const buttonTexts = () => [...document.querySelectorAll('button')].map(b => b.textContent?.trim());
const card = (title: string) => cards().find(c => c.textContent?.includes(title)) ?? null;
function labelled<T extends Element = HTMLElement>(label: string, scope: ParentNode = document): T {
  const el = scope.querySelector<T>(`[aria-label="${label}"]`);
  if (!el) throw new Error('Missing ' + label);
  return el;
}
function button(text: string, scope: ParentNode = document) {
  const el = [...scope.querySelectorAll('button')].find(b => b.textContent?.trim() === text);
  if (!el) throw new Error('Missing button ' + text);
  return el;
}
async function fill(field: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')!.set!.call(field, value);
  await act(() => { field.dispatchEvent(new Event(field instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true })); });
}
async function shortcut(field: HTMLElement, key: 'ctrlKey' | 'metaKey') {
  await act(() => {
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', [key]: true, bubbles: true }));
  });
}
async function click(el: HTMLElement) {
  await act(async () => el.click());
}
async function open() {
  await act(async () => root.render(<ShowAndTell />));
  await until(() => !!document.querySelector('h1') && !document.body.textContent?.includes('Loading Show and tell'));
}
async function compose(kind: 'Write it here' | 'Share a link' = 'Write it here') {
  await open();
  await click(labelled(kind));
  const title = labelled<HTMLInputElement>('Post title');
  expect(title.required).toBe(true);
  const body = labelled<HTMLTextAreaElement>('Post text');
  if (kind === 'Write it here') await fill(body, '  Bring a demo.  ');
  return { title, body, post: button('Post') };
}

describe('posting', () => {
  it.each(['button', 'ctrlKey', 'metaKey'] as const)('saves a written post via %s and shows it with its title first, then on a fresh visit', async method => {
    const { title, body, post } = await compose();
    await fill(title, '  Demo night  ');
    if (method === 'button') await click(post);
    else await shortcut(body, method);
    expect(postWrites()).toHaveLength(1);
    expect(postWrites()[0]).toEqual(expect.objectContaining({
      title: 'Demo night', body: 'Bring a demo.', author_user_id: 'reader', kind: 'write', link_url: null,
      is_announcement: false, is_pinned: false,
    }));
    // Dated by the server's clock, the only time firestore.rules accepts.
    for (const field of ['created_at', 'updated_at']) expect((postWrites()[0][field] as FieldValue).isEqual(serverTimestamp())).toBe(true);
    await until(() => !!card('Demo night'));
    expect(document.querySelector('[aria-label="Post title"]')).toBeNull();
    await click(labelled('Write it here'));
    expect([labelled<HTMLInputElement>('Post title').value, labelled<HTMLTextAreaElement>('Post text').value]).toEqual(['', '']);

    await act(() => root.unmount());
    root = createRoot(document.querySelector('main')!);
    await open();
    const shown = card('Demo night')!;
    expect(shown.querySelector('h2')?.textContent).toBe('Demo night');
    expect(shown.textContent?.match(/Demo night/g)).toHaveLength(1);
    const time = shown.querySelector('time')!;
    const text = shown.textContent!;
    expect(text.indexOf('Demo night')).toBeLessThan(text.indexOf('Sam Rivera'));
    expect(text.indexOf('Sam Rivera')).toBeLessThan(text.indexOf(time.textContent!));
    expect(text.indexOf(time.textContent!)).toBeLessThan(text.indexOf('Bring a demo.'));
  });

  it('blocks empty and whitespace-only titles and an empty body through both submission paths', async () => {
    const { title, body, post } = await compose();
    for (const value of ['', '   ']) {
      await fill(title, value);
      expect(post.disabled).toBe(true);
      await click(post);
      await shortcut(body, 'ctrlKey');
      await shortcut(body, 'metaKey');
    }
    await fill(title, 'Topic');
    await fill(body, '  ');
    expect(post.disabled).toBe(true);
    await shortcut(body, 'ctrlKey');
    expect(postWrites()).toHaveLength(0);
  });

  it('blocks a link post until the link is a web address', async () => {
    const { title, post } = await compose('Share a link');
    await fill(title, 'A tool');
    for (const value of ['', 'not a link', 'javascript:alert(1)', 'notes.md']) {
      await fill(labelled<HTMLInputElement>('Link'), value);
      expect(post.disabled).toBe(true);
      await shortcut(title, 'metaKey');
    }
    expect(postWrites()).toHaveLength(0);
    await fill(labelled<HTMLInputElement>('Link'), 'example.com/tool');
    expect(post.disabled).toBe(false);
  });

  it('retains the original draft on a failed write and allows retry', async () => {
    const { title, body, post } = await compose();
    await fill(title, '  Demo night  ');
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    write.mockRejectedValueOnce(new Error('offline'));
    await click(post);
    expect(log).toHaveBeenCalledWith('Failed to create post:', 'offline');
    expect(document.querySelector('[role=alert]')?.textContent).toContain('Failed to post');
    expect([title.value, body.value]).toEqual(['  Demo night  ', '  Bring a demo.  ']);
    expect(post.disabled).toBe(false);
    await shortcut(body, 'metaKey');
    expect(store.table('posts').size).toBe(1);
    expect(document.querySelector('[role=alert]')).toBeNull();
  });

  it('publishes a link post with the fetched title and preview, tool tags and the advice flag', async () => {
    fetchPreview.mockImplementation(async () => new Response(JSON.stringify({
      preview: {
        url: 'https://tools.example.com/agent', title: 'Agent kit', description: 'Build agents in an afternoon.',
        siteName: 'Example Tools', imagePath: 'link-previews/abc.png', imageAlt: 'A robot',
      },
    })));
    const { title, body, post } = await compose('Share a link');
    const link = labelled<HTMLInputElement>('Link');
    await fill(link, 'https://tools.example.com/agent');
    await act(async () => { link.dispatchEvent(new FocusEvent('focusout', { bubbles: true })); });
    await until(() => title.value === 'Agent kit');
    const [address, init] = fetchPreview.mock.calls[0] as [string, RequestInit];
    expect(address).toBe(`/api/link-preview?url=${encodeURIComponent('https://tools.example.com/agent')}`);
    expect(init.headers).toEqual({ Authorization: 'Bearer reader-token' });
    expect(document.querySelector('[data-link-preview="card"]')?.textContent).toContain('Build agents in an afternoon.');

    await fill(body, 'Worth a look.');
    const tools = labelled<HTMLInputElement>('Tools');
    await fill(tools, 'Claude,');
    await fill(tools, 'Cursor');
    await click(button("I'd like advice"));
    expect(button("I'd like advice").getAttribute('aria-pressed')).toBe('true');
    await click(post);

    expect(postWrites()[0]).toEqual(expect.objectContaining({
      kind: 'link', link_url: 'https://tools.example.com/agent', title: 'Agent kit', body: 'Worth a look.',
      tools: ['Claude', 'Cursor'], wants_advice: true, can_demo: false, images: [],
    }));
    await until(() => !!card('Agent kit')?.querySelector('[data-link-preview="card"] img'));
    const shown = card('Agent kit')!;
    const preview = shown.querySelector<HTMLAnchorElement>('[data-link-preview="card"]')!;
    expect(preview.href).toBe('https://tools.example.com/agent');
    expect([preview.target, preview.rel]).toEqual(['_blank', MEMBER_LINK_REL]);
    expect(preview.textContent).toContain('Example Tools · tools.example.com');
    expect(preview.querySelector('img')?.getAttribute('src')).toBe('blob:stored/link-previews/abc.png');
    expect([...shown.querySelectorAll('button')].map(b => b.textContent)).toEqual(expect.arrayContaining(['#Claude', '#Cursor']));
    expect(shown.textContent).toContain('Asking for advice');
  });

  it('posts without waiting for a preview that never comes, and shows the plain link', async () => {
    fetchPreview.mockImplementation(() => new Promise(() => {}));
    const { title, post } = await compose('Share a link');
    const link = labelled<HTMLInputElement>('Link');
    await fill(link, 'https://slow.example.org/page');
    await act(async () => { link.dispatchEvent(new FocusEvent('focusout', { bubbles: true })); });
    await fill(title, 'Slow page');
    expect(post.disabled).toBe(false);
    await click(post);
    expect(postWrites()).toHaveLength(1);
    await until(() => !!card('Slow page'));
    const plain = card('Slow page')!.querySelector<HTMLAnchorElement>('[data-link-preview="plain"]')!;
    expect(plain.href).toBe('https://slow.example.org/page');
    expect([plain.target, plain.rel]).toEqual(['_blank', MEMBER_LINK_REL]);
    expect(plain.textContent).toBe('slow.example.org/page');
  });

  it('shows a clean link when the page gives no preview or the service refuses', async () => {
    seed('empty', { title: 'Nothing to preview', kind: 'link', link_url: 'https://bare.example.net/', created_at: at('2026-12-02T12:00:00Z') });
    seed('refused', { title: 'Refused', kind: 'link', link_url: 'https://refused.example.net/x', created_at: at('2026-12-01T12:00:00Z') });
    fetchPreview.mockImplementation(async (input: string) => (input.includes('refused')
      ? new Response(JSON.stringify({ error: 'no', reason: 'private_address' }), { status: 422 })
      : new Response(JSON.stringify({ preview: null }))));
    await open();
    await until(() => fetchPreview.mock.calls.length === 2);
    for (const [title, href, text] of [
      ['Nothing to preview', 'https://bare.example.net/', 'bare.example.net'],
      ['Refused', 'https://refused.example.net/x', 'refused.example.net/x'],
    ]) {
      const plain = card(title)!.querySelector<HTMLAnchorElement>('[data-link-preview="plain"]')!;
      expect([plain.href, plain.textContent, plain.target, plain.rel]).toEqual([href, text, '_blank', MEMBER_LINK_REL]);
    }
    expect(document.querySelector('[data-link-preview="card"]')).toBeNull();
  });

  it('attaches a photo, and refuses a file that is not a picture with a plain message', async () => {
    const { title, post } = await compose();
    await fill(title, 'My setup');
    const input = document.querySelector<HTMLInputElement>('input[type=file]')!;
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]);
    // Node's File, because jsdom's has no arrayBuffer(), which every browser the club supports does.
    const choose = async (files: NodeFile[]) => {
      Object.defineProperty(input, 'files', { value: files, configurable: true });
      await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); });
    };
    await choose([new NodeFile(['just some notes'], 'notes.txt', { type: 'text/plain' })]);
    await until(() => !!document.querySelector('[role=alert]'));
    expect(document.querySelector('[role=alert]')?.textContent).toContain('“notes.txt” is not a photo or screenshot. Choose a JPEG, PNG, GIF or WebP picture.');
    await choose([new NodeFile([png], 'desk.png', { type: 'image/png' })]);
    await until(() => !!document.querySelector('img[alt="Picture 1: desk.png"]'));
    await click(post);
    expect(upload).toHaveBeenCalledWith('reader', 'new-1', [expect.objectContaining({ type: 'image/png' })], expect.any(Function));
    expect(postWrites()[0]).toEqual(expect.objectContaining({ images: [{ name: '1.png', width: 1, height: 1 }] }));
    await until(() => !!card('My setup')?.querySelector('img'));
    expect(card('My setup')!.querySelector('img')?.getAttribute('src')).toBe('blob:stored/post-images/reader/new-1/1.png');
  });

  it('keeps to the picture limit when two adds overlap, as a paste and a drop can', async () => {
    const { title } = await compose();
    await fill(title, 'Screenshots');
    const input = document.querySelector<HTMLInputElement>('input[type=file]')!;
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]);
    const batch = (first: number) => Array.from({ length: 6 }, (_, n) => new NodeFile([png], `shot-${first + n}.png`, { type: 'image/png' }));
    // Both adds start before either has finished checking its files.
    await act(async () => {
      for (const files of [batch(1), batch(7)]) {
        Object.defineProperty(input, 'files', { value: files, configurable: true });
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
    const shown = () => document.querySelectorAll('[aria-label="Pictures"] img').length;
    await until(() => shown() >= MAX_PICTURES_PER_POST && !!document.querySelector('[role=alert]'));
    for (let tick = 0; tick < 5; tick++) await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
    expect(shown()).toBe(MAX_PICTURES_PER_POST);
    expect(document.querySelector('[role=alert]')?.textContent).toBe(`A post can have up to ${MAX_PICTURES_PER_POST} pictures.`);
  });

  it('drops a late preview once the link has changed or the draft has closed', async () => {
    const answers: ((preview: unknown) => void)[] = [];
    fetchPreview.mockImplementation(() => new Promise<Response>(resolve => {
      answers.push(preview => resolve(new Response(JSON.stringify({ preview }))));
    }));
    const page = (n: number) => ({ url: `https://late${n}.example.com/`, title: `Late page ${n}`, description: null, siteName: null, imagePath: null, imageAlt: null });
    const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
    const { title } = await compose('Share a link');
    const link = labelled<HTMLInputElement>('Link');
    const leave = () => act(async () => { link.dispatchEvent(new FocusEvent('focusout', { bubbles: true })); });

    // The member changes the link while the first preview is on its way.
    await fill(link, 'https://late1.example.com/');
    await leave();
    await until(() => answers.length === 1);
    await fill(link, 'https://late2.example.com/');
    await act(async () => answers[0](page(1)));
    await settle();
    expect(title.value).toBe('');
    expect(document.querySelector('[data-link-preview="card"]')).toBeNull();

    // The new link's own preview still fills the title, and changing the link clears that title.
    await leave();
    await until(() => answers.length === 2);
    await act(async () => answers[1](page(2)));
    await until(() => title.value === 'Late page 2');
    await fill(link, 'https://late3.example.com/');
    expect(title.value).toBe('');

    // The draft closes while a preview is on its way; the next draft starts empty.
    await leave();
    await until(() => answers.length === 3);
    await click(labelled('Close'));
    await act(async () => answers[2](page(3)));
    await settle();
    await click(labelled('Share a link'));
    expect(labelled<HTMLInputElement>('Post title').value).toBe('');
    expect(labelled<HTMLInputElement>('Link').value).toBe('');
  });

  it('lets organizers announce, pin and link an event, and keeps those switches from members', async () => {
    upcoming.push({ id: 'ev1', title: 'December meetup', event_datetime: '2026-12-20T23:00:00Z' });
    store.table('events').set('ev1', { title: 'December meetup', event_datetime: at('2026-12-20T23:00:00Z') });
    await compose();
    expect(buttonTexts()).not.toContain('Pin to top');
    expect(buttonTexts()).not.toContain('Announcement');
    await act(() => root.unmount());
    root = createRoot(document.querySelector('main')!);

    store.table('app_admins').set('reader', { created_at: at('2026-01-01T00:00:00Z') });
    const { title, post } = await compose();
    await fill(title, 'Meetup moved');
    await click(button('Announcement'));
    await click(button('Pin to top'));
    await fill(labelled<HTMLSelectElement>('Linked event'), 'ev1');
    await click(post);
    expect(postWrites()[0]).toEqual(expect.objectContaining({ is_announcement: true, is_pinned: true, event_id: 'ev1' }));
    await until(() => !!card('Meetup moved')?.querySelector('a[href="/events/ev1"]'));
    const shown = card('Meetup moved')!;
    expect(shown.textContent).toContain('Announcement');
    expect(shown.textContent).toContain('Pinned');
    expect(shown.querySelector('a[href="/events/ev1"]')?.textContent).toContain('December meetup');
  });
});

describe('the stream', () => {
  it.each([null, undefined, '   '])('leads with the original content once for title %j', async title => {
    seed('old', { title, body: 'Legacy message', channel: 'general', created_at: at('2026-01-02T12:00:00Z') });
    await open();
    const shown = cards()[0];
    expect(shown.querySelector('h1,h2,h3,h4,h5,h6')).toBeNull();
    expect(shown.textContent).toMatch(/^Legacy message.*Sam Rivera/);
    expect(shown.textContent?.match(/Legacy message/g)).toHaveLength(1);
    expect(shown.querySelector('time')?.dateTime).toBe('2026-01-02T12:00:00.000Z');
    expect(shown.querySelector('[aria-label="Delete post"]')).toBeNull();
  });

  it('shows every existing post, from a Hub channel or the old feed, pinned first and then newest', async () => {
    seed('hub-general', { body: 'From the general channel', channel: 'general', created_at: at('2026-12-03T12:00:00Z') });
    seed('hub-events', { title: 'From the events channel', channel: 'events', created_at: at('2026-12-04T12:00:00Z') });
    seed('feed', { title: 'From the old feed', channel: null, created_at: at('2026-12-05T12:00:00Z') });
    seed('pinned', { title: 'Pinned long ago', channel: 'general', is_pinned: true, created_at: at('2026-11-01T12:00:00Z') });
    await open();
    expect(cards().map(c => c.dataset.postId)).toEqual(['pinned', 'feed', 'hub-events', 'hub-general']);
  });

  it('keeps the announcement and recap filters, adds advice and demo, and reads the filter from the address', async () => {
    seed('news', { title: 'Club news', is_announcement: true, created_at: at('2026-12-05T12:00:00Z') });
    seed('recap', { title: 'Meetup recap', event_id: 'ev0', created_at: at('2026-12-04T12:00:00Z') });
    seed('advice', { title: 'Help with prompts', wants_advice: true, created_at: at('2026-12-03T12:00:00Z') });
    seed('demo', { title: 'Voice agent', can_demo: true, created_at: at('2026-12-02T12:00:00Z') });
    nav.set('filter=announcements');
    await open();
    const ids = () => cards().map(c => c.dataset.postId);
    expect(ids()).toEqual(['news']);
    expect(button('Announcements').getAttribute('aria-pressed')).toBe('true');
    for (const [label, expected, address] of [
      ['Recaps', ['recap'], '/show-and-tell?filter=recaps'],
      ['Asking for advice', ['advice'], '/show-and-tell?filter=advice'],
      ['Could demo', ['demo'], '/show-and-tell?filter=demos'],
      ['All', ['news', 'recap', 'advice', 'demo'], '/show-and-tell'],
    ] as const) {
      await click(button(label, labelled('Show')));
      expect(nav.replace).toHaveBeenLastCalledWith(address);
      expect(ids()).toEqual(expected);
    }
  });

  it('filters by tool from a post and from the filter row', async () => {
    seed('a', { title: 'Uses Claude', tools: ['Claude', 'Cursor'], created_at: at('2026-12-05T12:00:00Z') });
    seed('b', { title: 'Uses cursor', tools: ['cursor'], created_at: at('2026-12-04T12:00:00Z') });
    seed('c', { title: 'No tools', created_at: at('2026-12-03T12:00:00Z') });
    vi.stubGlobal('scrollTo', () => {});
    await open();
    await click(button('#Claude', card('Uses Claude')!));
    expect(nav.replace).toHaveBeenLastCalledWith('/show-and-tell?tool=Claude');
    expect(cards().map(c => c.dataset.postId)).toEqual(['a']);
    await click(button('#Claude', labelled('Show')));
    expect(cards()).toHaveLength(3);
    await click(button('#Cursor', labelled('Show')));
    expect(cards().map(c => c.dataset.postId)).toEqual(['a', 'b']);
  });

  it('makes addresses in posts and comments clickable in a new tab, and leaves other schemes as text', async () => {
    seed('links', { title: 'Reading list', body: 'See https://example.com/a and [the docs](https://docs.example.com/x).\n[bad](javascript:alert(1))' });
    store.table('post_comments').set('c1', { post_id: 'links', author_user_id: 'other', body: 'Also www.example.org', created_at: at('2026-12-02T12:00:00Z') });
    fetchPreview.mockResolvedValue(new Response(JSON.stringify({ preview: null })));
    await open();
    const shown = card('Reading list')!;
    await click(button('1 comment', shown));
    await until(() => shown.textContent?.includes('Also') ?? false);
    const anchors = [...shown.querySelectorAll<HTMLAnchorElement>('.rich-text a')];
    expect(anchors.map(a => [a.textContent, a.href, a.target, a.rel])).toEqual([
      ['https://example.com/a', 'https://example.com/a', '_blank', MEMBER_LINK_REL],
      ['the docs', 'https://docs.example.com/x', '_blank', MEMBER_LINK_REL],
      ['www.example.org', 'https://www.example.org/', '_blank', MEMBER_LINK_REL],
    ]);
    expect(shown.querySelector('a[href^="javascript"]')).toBeNull();
    expect(shown.textContent).toContain('[bad](javascript:alert(1))');
    expect(shown.querySelector<HTMLAnchorElement>('[data-link-preview]')?.href).toBe('https://example.com/a');
  });

  it('never links a stored address that is not a web address, whatever wrote it', async () => {
    seed('sneaky', { title: 'Sneaky', kind: 'link', link_url: 'javascript:alert(1)', body: 'Plain words' });
    seed('data', { title: 'Data link', kind: 'link', link_url: 'data:text/html,<script>alert(1)</script>' });
    await open();
    expect(document.querySelector('a[href^="javascript"], a[href^="data"]')).toBeNull();
    expect(document.querySelector('[data-link-preview]')).toBeNull();
    expect(fetchPreview).not.toHaveBeenCalled();
  });

  it('marks what is new since the last visit, starting from the Hub mark on a first visit', async () => {
    window.localStorage.setItem('gic.chat.lastVisited', '2026-12-03T00:00:00.000Z');
    seed('old', { title: 'Seen before', created_at: at('2026-12-02T12:00:00Z') });
    seed('fresh', { title: 'Posted since', created_at: at('2026-12-04T12:00:00Z') });
    seed('mine', { title: 'My own', author_user_id: 'reader', created_at: at('2026-12-05T12:00:00Z') });
    store.table('post_comments').set('c1', { post_id: 'old', author_user_id: 'other', body: 'A reply', created_at: at('2026-12-04T13:00:00Z') });
    await open();
    expect(document.querySelector('header')?.textContent).toContain('1 new');
    expect(badges(card('Posted since')!)).toContain('New');
    expect(badges(card('Seen before')!)).not.toContain('New');
    expect(badges(card('My own')!)).not.toContain('New');
    expect(card('Seen before')!.querySelector('[aria-label="New replies"]')).not.toBeNull();
    await click(button('1 comment', card('Seen before')!));
    expect(card('Seen before')!.querySelector('[aria-label="New replies"]')).toBeNull();
    await act(() => root.unmount());
    expect(window.localStorage.getItem('gic.stream.lastVisited')! > '2026-12-05').toBe(true);
    root = createRoot(document.querySelector('main')!);
  });

  it('keeps comments and reactions', async () => {
    seed('p', { title: 'Comment here' });
    await open();
    const shown = card('Comment here')!;
    await click(button('0 comments', shown));
    await until(() => !!shown.querySelector('[aria-label="Write a comment"]'));
    await fill(labelled<HTMLTextAreaElement>('Write a comment', shown), 'Nice, see example.com/more');
    await shortcut(labelled('Write a comment', shown), 'ctrlKey');
    await until(() => shown.textContent?.includes('1 comment') ?? false);
    expect([...store.table('post_comments').values()]).toEqual([expect.objectContaining({ post_id: 'p', author_user_id: 'reader', body: 'Nice, see example.com/more' })]);
    expect(shown.querySelector<HTMLAnchorElement>('.rich-text a')?.href).toBe('https://example.com/more');

    await click(labelled('Add reaction', shown));
    await click(labelled('React with party', shown));
    expect(store.table('post_reactions').get('p_reader_🎉')).toEqual(expect.objectContaining({ post_id: 'p', user_id: 'reader', emoji: '🎉' }));
    const chip = button('🎉 1', shown);
    expect(chip.getAttribute('aria-pressed')).toBe('true');
    await click(chip);
    expect(store.table('post_reactions').size).toBe(0);
    expect([...shown.querySelectorAll('button')].some(b => b.textContent?.startsWith('🎉'))).toBe(false);
  });

  it('lets the author delete a post, pictures and all', async () => {
    seed('gone', { title: 'Delete me', author_user_id: 'reader', images: [{ name: '1.png', width: 1, height: 1 }] });
    seed('stays', { title: 'Someone else', created_at: at('2026-11-30T12:00:00Z') });
    await open();
    expect(card('Delete me')!.querySelector('[aria-label="Delete post"]')).not.toBeNull();
    expect(card('Someone else')!.querySelector('[aria-label="Delete post"]')).toBeNull();
    await click(labelled('Delete post', card('Delete me')!));
    await until(() => !card('Delete me'));
    expect(store.table('posts').has('gone')).toBe(false);
    expect(removed).toHaveBeenCalledWith(['post-images/reader/gone/1.png']);
    expect(card('Someone else')!.querySelector('[aria-label="Delete post"]')).toBeNull();
  });

  it("lets an organizer delete a member's post and its pictures", async () => {
    store.table('app_admins').set('reader', { created_at: at('2026-01-01T00:00:00Z') });
    seed('theirs', { title: 'Off topic', images: [{ name: '1.png', width: 1, height: 1 }, { name: '2.webp', width: 1, height: 1 }] });
    await open();
    await click(labelled('Delete post', card('Off topic')!));
    await until(() => !card('Off topic'));
    expect(store.table('posts').has('theirs')).toBe(false);
    expect(removed).toHaveBeenCalledWith(['post-images/other/theirs/1.png', 'post-images/other/theirs/2.webp']);
  });

  it('shows older posts on request without repeating any', async () => {
    // One more post than a page holds, a minute apart, so a second page exists.
    for (let n = 0; n <= FEED_PAGE_SIZE; n++) {
      seed(`p${n}`, { title: `Post ${n}`, created_at: Timestamp.fromMillis(Date.parse('2026-12-01T00:00:00Z') - n * 60_000) });
    }
    await open();
    expect(cards()).toHaveLength(FEED_PAGE_SIZE);
    await click(button('Show older posts'));
    await until(() => cards().length === FEED_PAGE_SIZE + 1);
    expect(new Set(cards().map(c => c.dataset.postId)).size).toBe(FEED_PAGE_SIZE + 1);
    expect(cards().at(-1)?.dataset.postId).toBe(`p${FEED_PAGE_SIZE}`);
    expect(document.body.textContent).not.toContain('Show older posts');
  });

  it('says when the newest posts have nothing for a filter, and finds an older announcement on request', async () => {
    for (let n = 0; n < FEED_PAGE_SIZE; n++) {
      seed(`p${n}`, { title: `Post ${n}`, created_at: Timestamp.fromMillis(Date.parse('2026-12-01T00:00:00Z') - n * 60_000) });
    }
    seed('old-news', { title: 'Club news from last year', is_announcement: true, created_at: at('2025-12-01T12:00:00Z') });
    await open();
    await click(button('Announcements'));
    await until(() => document.body.textContent?.includes('Nothing here in the newest posts.') ?? false);
    expect(cards()).toHaveLength(0);
    await click(button('Show older posts'));
    await until(() => !!card('Club news from last year'));
    expect(cards()).toHaveLength(1);
    expect(document.body.textContent).not.toContain('Nothing here');
    expect(document.body.textContent).not.toContain('Show older posts');
  });
});
