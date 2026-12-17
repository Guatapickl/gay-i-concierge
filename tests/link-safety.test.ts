import http from 'node:http';
import { gzipSync } from 'node:zlib';
import { Readable } from 'node:stream';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  isBlockedAddress,
  isBlockedHostName,
  LinkRefused,
  MAX_REDIRECTS,
  parsePublicUrl,
  pinnedTransport,
  readUpTo,
  resolvePublicAddress,
  safeFetch,
  type PinnedRequest,
  type Resolver,
  type Transport,
} from '@/lib/link-safety';

function refusal(run: () => unknown): string | null {
  try {
    run();
    return null;
  } catch (err) {
    if (err instanceof LinkRefused) return err.reason;
    throw err;
  }
}

async function asyncRefusal(run: () => Promise<unknown>): Promise<string | null> {
  try {
    await run();
    return null;
  } catch (err) {
    if (err instanceof LinkRefused) return err.reason;
    throw err;
  }
}

describe('addresses', () => {
  it.each([
    '127.0.0.1', '127.1.2.3', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254',
    '100.64.0.1', '0.0.0.0', '255.255.255.255', '224.0.0.1', '198.18.0.1', '192.0.2.10',
    '::1', '::', 'fe80::1', 'fd00::1', 'fc00::5', '::ffff:127.0.0.1', '::ffff:10.0.0.1', '::ffff:169.254.169.254',
    '64:ff9b::a9fe:a9fe', '2001:db8::1', '2002:7f00:1::', 'ff02::1', 'not an address',
  ])('refuses %s', address => {
    expect(isBlockedAddress(address)).toBe(true);
  });

  it.each(['93.184.216.34', '8.8.8.8', '1.1.1.1', '172.32.0.1', '2606:4700:4700::1111', '2a00:1450:4001:80b::200e'])('allows public %s', address => {
    expect(isBlockedAddress(address)).toBe(false);
  });

  it.each(['localhost', 'LOCALHOST.', 'app.localhost', 'printer.local', 'metadata.google.internal', 'metadata.goog', 'anything.internal', 'x.test', 'x.invalid', 'abc.onion', 'nas.home.arpa', 'intranet'])(
    'refuses the reserved name %s',
    name => expect(isBlockedHostName(name)).toBe(true),
  );

  it.each(['example.com', 'gayiclub.com', 'docs.github.com', 'localhost.example.com'])('allows %s', name => {
    expect(isBlockedHostName(name)).toBe(false);
  });
});

describe('parsePublicUrl', () => {
  it.each([
    ['http://127.0.0.1/', 'blocked_address'],
    ['http://2130706433/', 'blocked_address'], // 127.0.0.1 written as one number
    ['http://0x7f.1/', 'blocked_address'],
    ['http://017700000001/', 'blocked_address'],
    ['http://[::1]/', 'blocked_address'],
    ['http://[::ffff:7f00:1]/', 'blocked_address'],
    ['http://[fd00::1]/', 'blocked_address'],
    ['http://169.254.169.254/latest/meta-data/', 'blocked_address'],
    ['http://10.0.0.1/', 'blocked_address'],
    ['http://localhost/', 'blocked_name'],
    ['http://localhost./', 'blocked_name'],
    ['http://metadata.google.internal/computeMetadata/v1/', 'blocked_name'],
    ['http://intranet/', 'blocked_name'],
    ['https://example.com:8443/', 'port'],
    ['http://example.com:22/', 'port'],
    ['https://user:secret@example.com/', 'credentials'],
    ['file:///etc/passwd', 'unsupported_scheme'],
    ['ftp://example.com/file', 'unsupported_scheme'],
    ['javascript:alert(1)', 'unsupported_scheme'],
    ['data:text/html,hello', 'unsupported_scheme'],
    ['gopher://example.com/', 'unsupported_scheme'],
    ['http://', 'invalid_url'],
  ])('refuses %s (%s)', (input, reason) => {
    expect(refusal(() => parsePublicUrl(input))).toBe(reason);
  });

  it('accepts public addresses, adds https to bare ones, keeps default ports and drops the fragment', () => {
    expect(parsePublicUrl('example.com/page?q=1#top').href).toBe('https://example.com/page?q=1');
    expect(parsePublicUrl('www.example.com').href).toBe('https://www.example.com/');
    expect(parsePublicUrl('https://example.com:443/x').href).toBe('https://example.com/x');
    expect(parsePublicUrl('http://example.com:80/').href).toBe('http://example.com/');
    expect(parsePublicUrl('http://93.184.216.34/').hostname).toBe('93.184.216.34');
  });
});

describe('resolvePublicAddress', () => {
  const resolver = (answers: Record<string, string[]>): Resolver => async host => {
    const list = answers[host];
    if (!list) throw new Error('ENOTFOUND');
    return list.map(address => ({ address, family: address.includes(':') ? 6 : 4 }));
  };

  it('refuses a name that resolves to a private address', async () => {
    const resolve = resolver({ 'localtest.me': ['127.0.0.1'], 'sneaky.example': ['93.184.216.34', '10.0.0.7'], 'v6.example': ['::1'] });
    expect(await asyncRefusal(() => resolvePublicAddress(new URL('https://localtest.me/'), resolve))).toBe('blocked_address');
    expect(await asyncRefusal(() => resolvePublicAddress(new URL('https://sneaky.example/'), resolve))).toBe('blocked_address');
    expect(await asyncRefusal(() => resolvePublicAddress(new URL('https://v6.example/'), resolve))).toBe('blocked_address');
  });

  it('refuses names that do not resolve and returns the checked public address', async () => {
    const resolve = resolver({ 'example.com': ['93.184.216.34'] });
    expect(await asyncRefusal(() => resolvePublicAddress(new URL('https://nowhere.example/'), resolve))).toBe('unresolvable');
    expect(await resolvePublicAddress(new URL('https://example.com/'), resolve)).toEqual({ address: '93.184.216.34', family: 4 });
  });
});

describe('safeFetch', () => {
  type Hop = { status: number; location?: string; body?: string };
  function scripted(hops: Record<string, Hop>) {
    const calls: PinnedRequest[] = [];
    const transport: Transport = async request => {
      calls.push(request);
      const hop = hops[request.url.href];
      if (!hop) throw new Error(`unexpected request to ${request.url.href}`);
      return { status: hop.status, headers: hop.location ? { location: hop.location } : {}, body: Readable.from([Buffer.from(hop.body ?? '')]) };
    };
    return { calls, transport };
  }
  const resolve: Resolver = async host => {
    const table: Record<string, string> = { 'example.com': '93.184.216.34', 'short.example': '93.184.216.35', 'rebind.example': '192.168.0.10' };
    if (!table[host]) throw new Error('ENOTFOUND');
    return [{ address: table[host], family: 4 }];
  };

  it.each([
    ['http://169.254.169.254/latest/meta-data/', 'blocked_address'],
    ['http://127.0.0.1/admin', 'blocked_address'],
    ['http://[::1]/', 'blocked_address'],
    ['http://localhost/', 'blocked_name'],
    ['http://metadata.google.internal/', 'blocked_name'],
    ['https://rebind.example/', 'blocked_address'],
    ['http://127.0.0.1:8080/', 'port'],
    ['file:///etc/passwd', 'unsupported_scheme'],
  ])('refuses a redirect to %s and never contacts it', async (target, reason) => {
    const { calls, transport } = scripted({ 'https://short.example/go': { status: 302, location: target } });
    expect(await asyncRefusal(() => safeFetch('https://short.example/go', { resolve, transport }))).toBe(reason);
    expect(calls.map(c => c.url.href)).toEqual(['https://short.example/go']);
  });

  it('follows public redirects, relative ones too, connecting to each checked address', async () => {
    const { calls, transport } = scripted({
      'https://short.example/go': { status: 301, location: 'https://example.com/a' },
      'https://example.com/a': { status: 307, location: '/b?x=1' },
      'https://example.com/b?x=1': { status: 200, body: 'done' },
    });
    const result = await safeFetch('short.example/go', { resolve, transport });
    expect(result.status).toBe(200);
    expect(result.url.href).toBe('https://example.com/b?x=1');
    expect((await readUpTo(result.body, 100)).bytes.toString()).toBe('done');
    expect(calls.map(c => c.address.address)).toEqual(['93.184.216.35', '93.184.216.34', '93.184.216.34']);
  });

  it('sends nothing that identifies the member', async () => {
    const { calls, transport } = scripted({ 'https://example.com/': { status: 200 } });
    await safeFetch('https://example.com/', { resolve, transport });
    const names = Object.keys(calls[0].headers).map(h => h.toLowerCase());
    expect(names).not.toContain('cookie');
    expect(names).not.toContain('authorization');
    expect(names).not.toContain('referer');
    expect(calls[0].headers['User-Agent']).toBe('GayIClubLinkPreview/1.0 (+https://gayiclub.com)');
  });

  it(`gives up after ${MAX_REDIRECTS} redirects`, async () => {
    const hops: Record<string, Hop> = {};
    for (let n = 0; n <= MAX_REDIRECTS; n++) hops[`https://example.com/${n}`] = { status: 302, location: `/${n + 1}` };
    const { calls, transport } = scripted(hops);
    expect(await asyncRefusal(() => safeFetch('https://example.com/0', { resolve, transport }))).toBe('too_many_redirects');
    expect(calls).toHaveLength(MAX_REDIRECTS + 1);
  });

  it('decodes gzip bodies and counts the decoded bytes against the limit', async () => {
    const big = Buffer.alloc(1_000_000, 'a');
    const transport: Transport = async () => ({ status: 200, headers: { 'content-encoding': 'gzip' }, body: Readable.from([gzipSync(big)]) });
    const result = await safeFetch('https://example.com/', { resolve, transport });
    const read = await readUpTo(result.body, 1000);
    expect(read.truncated).toBe(true);
    expect(read.bytes.length).toBe(1000);
  });
});

describe('readUpTo', () => {
  it('stops at a marker split across chunks', async () => {
    const body = Readable.from([Buffer.from('<html><head><title>x</title></he'), Buffer.from('ad><body>'), Buffer.from('never read')]);
    const read = await readUpTo(body, 10_000, '</head');
    expect(read.truncated).toBe(false);
    expect(read.bytes.toString()).toBe('<html><head><title>x</title></head><body>');
  });

  it('marks a body cut by the limit', async () => {
    const read = await readUpTo(Readable.from([Buffer.from('0123456789')]), 4);
    expect(read).toEqual({ bytes: Buffer.from('0123'), truncated: true });
  });
});

describe('pinnedTransport against a local server', () => {
  let server: http.Server;
  let port: number;
  const seen: http.IncomingHttpHeaders[] = [];
  beforeAll(async () => {
    server = http.createServer((req, res) => {
      seen.push(req.headers);
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end(`hello from ${req.headers.host}${req.url}`);
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    port = (server.address() as AddressInfo).port;
  });
  afterAll(() => new Promise<void>(resolve => server.close(() => resolve())));

  it('connects to the checked address, never a fresh DNS answer, and sends only generic headers', async () => {
    // The name does not exist; the request still reaches the address it was pinned to.
    const res = await pinnedTransport({
      url: new URL(`http://pinned.invalid:${port}/path?q=1`),
      address: { address: '127.0.0.1', family: 4 },
      headers: { 'User-Agent': 'GayIClubLinkPreview/1.0 (+https://gayiclub.com)' },
    });
    expect(res.status).toBe(200);
    expect((await readUpTo(res.body, 1000)).bytes.toString()).toBe(`hello from pinned.invalid:${port}/path?q=1`);
    expect(seen[0].cookie).toBeUndefined();
    expect(seen[0].authorization).toBeUndefined();
    expect(seen[0]['user-agent']).toBe('GayIClubLinkPreview/1.0 (+https://gayiclub.com)');
  });
});
