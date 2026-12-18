import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { PassThrough, Readable } from 'node:stream';
import { deflateSync } from 'node:zlib';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// The Firebase store is replaced by an in-memory one in every call below.
vi.mock('@/lib/firebase/admin', () => ({ adminApp: () => { throw new Error('no Firebase in this test'); }, adminDb: () => { throw new Error('no Firebase in this test'); } }));

import { getLinkPreview, previewKey, type CachedPreview, type PreviewStore } from '@/lib/link-preview';
import { LinkRefused, pinnedTransport, type Resolver, type Transport } from '@/lib/link-safety';
import { MAX_PICTURE_BYTES } from '@/lib/picture-files';

function crc32(bytes: Uint8Array): number {
  let c = ~0;
  for (const b of bytes) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}
function pngChunk(type: string, data: Uint8Array): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'latin1');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}
/** A real 1x1 PNG carrying a tEXt chunk, which must not survive. */
function tinyPng(): Buffer {
  const ihdr = Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0]);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('tEXt', Buffer.from('Location\0Somewhere private', 'latin1')),
    pngChunk('IDAT', deflateSync(Buffer.from([0, 255, 0, 128]))),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

const page = (head: string) => `<!doctype html><html><head>${head}</head><body>${'x'.repeat(100)}</body></html>`;
const LONG_TITLE = 'x'.repeat(300);
const LONG_WORDS = 'Long '.repeat(80);

const routes: Record<string, (res: http.ServerResponse) => void> = {
  '/article': res => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(page(`
      <title>Fallback title</title>
      <meta property="og:title" content="Claude &amp; friends &#x2014; build \u202Egnirts\u202C notes">
      <meta property="og:description" content="What we built   this week.">
      <meta property="og:site_name" content="Example Blog">
      <meta property="og:image" content="//images.example/pic.png">
      <meta property="og:image:alt" content="A robot waving">`));
  },
  '/pic.png': res => { res.writeHead(200, { 'content-type': 'image/png' }); res.end(tinyPng()); },
  '/long': res => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(page(`<title>${LONG_TITLE}</title>`)); },
  '/long-words': res => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(page(`<meta name="description" content="x"><title>${LONG_WORDS}</title>`)); },
  '/nothing': res => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(page('<meta charset="utf-8">')); },
  '/file.pdf': res => { res.writeHead(200, { 'content-type': 'application/pdf' }); res.end('%PDF-1.7'); },
  '/down': res => { res.writeHead(503, { 'content-type': 'text/html' }); res.end(page('<title>Try later</title>')); },
  '/to-metadata': res => { res.writeHead(302, { location: 'http://169.254.169.254/latest/meta-data/' }); res.end(); },
  '/to-localhost': res => { res.writeHead(301, { location: 'http://localhost/admin' }); res.end(); },
  '/private-picture': res => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(page('<meta property="og:title" content="Has a private picture"><meta property="og:image" content="http://10.0.0.8/x.png">')); },
  '/huge-picture': res => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(page('<meta property="og:title" content="Huge picture"><meta property="og:image" content="https://images.example/huge.png">')); },
  '/huge.png': res => { res.writeHead(200, { 'content-type': 'image/png' }); res.end(Buffer.concat([tinyPng(), Buffer.alloc(MAX_PICTURE_BYTES)])); },
  '/svg-picture': res => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(page('<meta property="og:title" content="Vector"><meta property="og:image" content="https://images.example/logo.svg">')); },
  '/logo.svg': res => { res.writeHead(200, { 'content-type': 'image/svg+xml' }); res.end('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>'); },
  '/flaky-picture': res => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(page('<meta property="og:title" content="Flaky picture"><meta property="og:image" content="https://images.example/flaky.png">')); },
  '/flaky.png': res => { res.writeHead(500); res.end(); },
};

let server: http.Server;
let port: number;
let hits: string[] = [];
beforeAll(async () => {
  server = http.createServer((req, res) => {
    hits.push(`${req.headers.host?.split(':')[0]}${req.url}`);
    const route = routes[req.url ?? ''];
    if (route) route(res);
    else { res.writeHead(404); res.end(); }
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as AddressInfo).port;
});
afterAll(() => new Promise<void>(resolve => server.close(() => resolve())));

// Public names, as a real resolver would answer them; the test transport then
// delivers each checked request to the local server instead of the internet.
const resolve: Resolver = async host => {
  if (host === 'site.example' || host === 'images.example') return [{ address: '93.184.216.34', family: 4 }];
  throw new Error('ENOTFOUND');
};
const transport: Transport = request => {
  const local = new URL(request.url.href);
  local.protocol = 'http:';
  local.port = String(port);
  return pinnedTransport({ ...request, url: local, address: { address: '127.0.0.1', family: 4 } });
};

function memoryStore() {
  const docs = new Map<string, CachedPreview>();
  const files = new Map<string, { bytes: Uint8Array; type: string }>();
  const store: PreviewStore = {
    read: async key => docs.get(key) ?? null,
    write: async (key, value) => { docs.set(key, value); },
    savePicture: async (path, bytes, type) => { files.set(path, { bytes, type }); },
  };
  return { docs, files, store };
}

beforeEach(() => { hits = []; });

describe('preview deadline', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); });
  afterEach(() => { vi.useRealTimers(); });

  it('closes a stalled picture at 15 seconds total, including the redirect and page', async () => {
    const { docs, files, store } = memoryStore();
    const picture = new PassThrough();
    const paths: string[] = [];
    const slow: Transport = async ({ url }) => {
      paths.push(url.pathname);
      if (url.pathname === '/pic.png') {
        return { status: 200, headers: { 'content-type': 'image/png' }, body: picture };
      }
      await new Promise(done => setTimeout(done, 6_000));
      if (url.pathname === '/') {
        return { status: 302, headers: { location: '/page' }, body: Readable.from([]) };
      }
      const html = page('<title>News</title><meta property="og:image" content="/pic.png">');
      return { status: 200, headers: { 'content-type': 'text/html' }, body: Readable.from([html]) };
    };
    const result = getLinkPreview('https://site.example/', { resolve, transport: slow, store });
    await vi.advanceTimersByTimeAsync(14_999);
    expect(paths).toEqual(['/', '/page', '/pic.png']);
    expect(picture.destroyed).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(picture.destroyed).toBe(true);
    expect(await result).toBeNull();
    expect(docs.size).toBe(0);
    expect(files.size).toBe(0);
  });

  it('returns a plain link on a stalled DNS lookup and ignores a late answer', async () => {
    const { store } = memoryStore();
    let finish!: () => void;
    const wait = new Promise<void>(done => { finish = done; });
    const slowResolve: Resolver = async host => { await wait; return resolve(host); };
    const fetch = vi.fn(transport);
    const result = getLinkPreview('https://site.example/article', { resolve: slowResolve, transport: fetch, store });
    await vi.advanceTimersByTimeAsync(15_000);
    expect(await Promise.race([result, 'pending'])).toBeNull();
    finish();
    await vi.advanceTimersByTimeAsync(0);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('stops on client disconnect during a cache read and clears the deadline', async () => {
    const { store } = memoryStore();
    const client = new AbortController();
    const lookup = vi.fn(resolve);
    let finish!: (row: CachedPreview | null) => void;
    store.read = () => new Promise(done => { finish = done; });
    const result = getLinkPreview('https://site.example/', { resolve: lookup, transport, store, signal: client.signal });
    client.abort();
    await vi.advanceTimersByTimeAsync(0);
    expect(await Promise.race([result, 'pending'])).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
    finish(null);
    await vi.advanceTimersByTimeAsync(0);
    expect(lookup).not.toHaveBeenCalled();
  });
});

describe('getLinkPreview', () => {
  it('reads the page head, keeps a cleaned copy of its picture and remembers the result', async () => {
    const { docs, files, store } = memoryStore();
    const preview = await getLinkPreview('https://site.example/article', { resolve, transport, store });
    const key = previewKey(new URL('https://site.example/article'));
    expect(preview).toEqual({
      url: 'https://site.example/article',
      title: 'Claude & friends \u2014 build gnirts notes',
      description: 'What we built this week.',
      siteName: 'Example Blog',
      imagePath: `link-previews/${key}.png`,
      imageAlt: 'A robot waving',
    });
    const saved = files.get(`link-previews/${key}.png`)!;
    expect(saved.type).toBe('image/png');
    expect(Buffer.from(saved.bytes).includes('Somewhere private')).toBe(false);
    expect(Buffer.from(saved.bytes).subarray(0, 8)).toEqual(tinyPng().subarray(0, 8));
    expect(docs.get(key)?.status).toBe('ok');
    expect(hits).toEqual(['site.example/article', 'images.example/pic.png']);

    hits = [];
    expect(await getLinkPreview('https://site.example/article', { resolve, transport, store })).toEqual(preview);
    expect(hits).toEqual([]);
  });

  it('clips a long title to the documented limit', async () => {
    const { store } = memoryStore();
    const preview = await getLinkPreview('https://site.example/long', { resolve, transport, store });
    expect(preview!.title).toBe(`${'x'.repeat(255)}…`);
    const words = await getLinkPreview('https://site.example/long-words', { resolve, transport, store });
    expect(Array.from(words!.title!).length).toBeLessThanOrEqual(256);
    expect(words!.title).toMatch(/^(Long )+Long…$/);
  });

  it.each(['/nothing', '/file.pdf'])('gives no preview for %s and remembers that', async path => {
    const { docs, store } = memoryStore();
    expect(await getLinkPreview(`https://site.example${path}`, { resolve, transport, store })).toBeNull();
    expect(docs.get(previewKey(new URL(`https://site.example${path}`)))?.status).toBe('none');
  });

  it('does not remember a page that is down, so it is tried again', async () => {
    const { docs, store } = memoryStore();
    expect(await getLinkPreview('https://site.example/down', { resolve, transport, store })).toBeNull();
    expect(docs.size).toBe(0);
    await getLinkPreview('https://site.example/down', { resolve, transport, store });
    expect(hits).toEqual(['site.example/down', 'site.example/down']);
  });

  it.each([
    ['/to-metadata', 'blocked_address'],
    ['/to-localhost', 'blocked_name'],
  ])('refuses a page that redirects to a private place (%s)', async (path, reason) => {
    const { docs, store } = memoryStore();
    const outcome = await getLinkPreview(`https://site.example${path}`, { resolve, transport, store }).catch(err => err);
    expect(outcome).toBeInstanceOf(LinkRefused);
    expect((outcome as LinkRefused).reason).toBe(reason);
    expect(hits).toEqual([`site.example${path}`]);
    expect(docs.size).toBe(0);
  });

  it.each(['http://localhost:3000/', 'http://169.254.169.254/computeMetadata/v1/', 'http://metadata.google.internal/', 'http://[::1]/', 'http://10.0.0.1/'])(
    'refuses %s before opening anything',
    async address => {
      const { store } = memoryStore();
      await expect(getLinkPreview(address, { resolve, transport, store })).rejects.toBeInstanceOf(LinkRefused);
      expect(hits).toEqual([]);
    },
  );

  it.each([
    ['/private-picture', 'Has a private picture', []],
    ['/huge-picture', 'Huge picture', ['images.example/huge.png']],
    ['/svg-picture', 'Vector', ['images.example/logo.svg']],
  ])('shows %s without a picture it cannot keep', async (path, title, pictureHits) => {
    const { docs, files, store } = memoryStore();
    const preview = await getLinkPreview(`https://site.example${path}`, { resolve, transport, store });
    expect(preview).toMatchObject({ title, imagePath: null, imageAlt: null });
    expect(files.size).toBe(0);
    expect(hits).toEqual([`site.example${path}`, ...pictureHits]);
    expect(docs.get(previewKey(new URL(`https://site.example${path}`)))?.status).toBe('ok');
  });

  it('shows the text now but asks again later when the picture server fails', async () => {
    const { docs, store } = memoryStore();
    const preview = await getLinkPreview('https://site.example/flaky-picture', { resolve, transport, store });
    expect(preview).toMatchObject({ title: 'Flaky picture', imagePath: null });
    expect(docs.size).toBe(0);
  });
});
