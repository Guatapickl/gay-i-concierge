/**
 * Server-side guard for opening web addresses that members type (link previews).
 *
 * The preview service fetches pages on a member's behalf, so every hop must be
 * a public web server:
 * - only http and https, only their default ports, no user:password@ part;
 * - the host name is resolved here, every address it resolves to must be
 *   public (no private, loopback, link-local, cloud metadata or other
 *   special-purpose range), and the connection is made to exactly the address
 *   that was checked, so a second DNS answer cannot swap in a private one;
 * - redirects are followed by hand and every target is checked the same way.
 *
 * Requests carry no cookies, no Authorization header and nothing that
 * identifies the member: only a generic User-Agent and Accept headers.
 */
import { BlockList, isIP } from 'node:net';
import { lookup as dnsLookup } from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import zlib from 'node:zlib';
import { addAbortSignal, type Readable } from 'node:stream';

export type RefusalReason =
  | 'invalid_url'
  | 'unsupported_scheme'
  | 'credentials'
  | 'port'
  | 'blocked_name'
  | 'blocked_address'
  | 'unresolvable'
  | 'too_many_redirects';

/** A request the guard would not make. Nothing was sent to the refused address. */
export class LinkRefused extends Error {
  constructor(public readonly reason: RefusalReason, message: string) {
    super(message);
    this.name = 'LinkRefused';
  }
}

// Every special-purpose range in the IANA IPv4 and IPv6 Special-Purpose Address
// Registries (RFC 6890 and later updates), plus multicast. None of these is a
// public web server; 169.254.0.0/16 holds the cloud metadata service.
// One list per family: node's BlockList checks an IPv4 address against IPv6
// rules in its IPv4-mapped form, so the ::ffff:0:0/96 rule below would
// otherwise refuse every IPv4 address.
const BLOCKED_V4 = new BlockList();
const BLOCKED_V6 = new BlockList();
for (const [network, prefix] of [
  ['0.0.0.0', 8], // "this network"
  ['10.0.0.0', 8], // private
  ['100.64.0.0', 10], // carrier-grade NAT
  ['127.0.0.0', 8], // loopback
  ['169.254.0.0', 16], // link-local, including the 169.254.169.254 metadata server
  ['172.16.0.0', 12], // private
  ['192.0.0.0', 24], // IETF protocol assignments
  ['192.0.2.0', 24], // documentation
  ['192.31.196.0', 24], // AS112
  ['192.52.193.0', 24], // AMT
  ['192.88.99.0', 24], // retired 6to4 relay
  ['192.168.0.0', 16], // private
  ['192.175.48.0', 24], // AS112 direct delegation
  ['198.18.0.0', 15], // benchmarking
  ['198.51.100.0', 24], // documentation
  ['203.0.113.0', 24], // documentation
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4], // reserved, including the 255.255.255.255 broadcast address
] as const) BLOCKED_V4.addSubnet(network, prefix, 'ipv4');
for (const [network, prefix] of [
  ['::', 128], // unspecified
  ['::1', 128], // loopback
  ['::', 96], // IPv4-compatible (deprecated)
  ['::ffff:0:0', 96], // IPv4-mapped
  ['64:ff9b::', 96], // NAT64
  ['64:ff9b:1::', 48], // local-use NAT64
  ['100::', 64], // discard-only
  ['2001::', 23], // IETF protocol assignments, including Teredo
  ['2001:db8::', 32], // documentation
  ['2002::', 16], // 6to4
  ['3fff::', 20], // documentation
  ['5f00::', 16], // SRv6 SIDs
  ['fc00::', 7], // unique local
  ['fe80::', 10], // link-local
  ['fec0::', 10], // site-local (deprecated)
  ['ff00::', 8], // multicast
] as const) BLOCKED_V6.addSubnet(network, prefix, 'ipv6');

/** True for any address that is not a public unicast address. */
export function isBlockedAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 0) return true;
  return family === 4 ? BLOCKED_V4.check(address, 'ipv4') : BLOCKED_V6.check(address, 'ipv6');
}

// Names that never belong to a public web server (RFC 6761, RFC 8375, ICANN's
// .internal reservation) and the cloud metadata host names. The address check
// above is the real guard; this refuses them before any DNS query is made.
const BLOCKED_NAME_SUFFIXES = ['localhost', 'local', 'internal', 'invalid', 'test', 'onion', 'home.arpa'];

export function isBlockedHostName(hostname: string): boolean {
  const name = hostname.toLowerCase().replace(/\.$/, '');
  if (!name.includes('.')) return true; // single-label names resolve through local search domains
  if (name === 'metadata.google.internal' || name === 'metadata.goog') return true;
  return BLOCKED_NAME_SUFFIXES.some(suffix => name === suffix || name.endsWith(`.${suffix}`));
}

/**
 * Parse and check an address without resolving it. Throws LinkRefused.
 * Accepts bare "www.example.com" style input by assuming https.
 */
export function parsePublicUrl(input: string): URL {
  const raw = input.trim();
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`);
  } catch {
    throw new LinkRefused('invalid_url', 'That is not a web address.');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new LinkRefused('unsupported_scheme', 'Only http and https addresses can be previewed.');
  if (url.username || url.password) throw new LinkRefused('credentials', 'Addresses with a user name or password cannot be previewed.');
  // An empty port is the scheme's default (80 for http, 443 for https, RFC 9110 section 4.2).
  if (url.port !== '') throw new LinkRefused('port', 'Only addresses on the standard web ports can be previewed.');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host)) {
    if (isBlockedAddress(host)) throw new LinkRefused('blocked_address', 'This address points to a private or reserved network.');
  } else if (isBlockedHostName(host)) {
    throw new LinkRefused('blocked_name', 'This address points to a private or reserved network.');
  }
  url.hash = '';
  return url;
}

export type ResolvedAddress = { address: string; family: 4 | 6 };
export type Resolver = (hostname: string) => Promise<ResolvedAddress[]>;

const systemResolver: Resolver = async hostname => {
  const answers = await dnsLookup(hostname, { all: true, verbatim: true });
  return answers.map(a => ({ address: a.address, family: a.family === 6 ? 6 : 4 }));
};

/**
 * Resolve a checked URL's host to the one address the request will use.
 * Every answer must be public: a name with any private answer is refused,
 * because a client could be steered to that one.
 */
export async function resolvePublicAddress(url: URL, resolve: Resolver = systemResolver): Promise<ResolvedAddress> {
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const literal = isIP(host);
  if (literal) {
    if (isBlockedAddress(host)) throw new LinkRefused('blocked_address', 'This address points to a private or reserved network.');
    return { address: host, family: literal === 6 ? 6 : 4 };
  }
  let answers: ResolvedAddress[];
  try {
    answers = await resolve(host);
  } catch {
    throw new LinkRefused('unresolvable', 'This address could not be found.');
  }
  if (answers.length === 0) throw new LinkRefused('unresolvable', 'This address could not be found.');
  if (answers.some(a => isBlockedAddress(a.address))) throw new LinkRefused('blocked_address', 'This address points to a private or reserved network.');
  return answers[0];
}

/** What a transport is asked to do: one GET to an already-checked address. */
export type PinnedRequest = { url: URL; address: ResolvedAddress; headers: Record<string, string>; signal?: AbortSignal };
export type PinnedResponse = { status: number; headers: Record<string, string | undefined>; body: Readable };
export type Transport = (request: PinnedRequest) => Promise<PinnedResponse>;

/** node:http(s) GET that connects to the checked address, never a fresh DNS answer. */
export const pinnedTransport: Transport = ({ url, address, headers, signal }) =>
  new Promise((resolvePromise, reject) => {
    const client = url.protocol === 'https:' ? https : http;
    const host = url.hostname.replace(/^\[|\]$/g, '');
    const req = client.request({
      protocol: url.protocol,
      host,
      port: url.port || undefined, // always the default port once parsePublicUrl has checked the address
      path: `${url.pathname}${url.search}`,
      method: 'GET',
      headers: { ...headers, Host: url.host },
      servername: isIP(host) ? undefined : host,
      agent: false,
      signal,
      lookup: (_hostname, options, callback) => {
        const opts = options as { all?: boolean };
        if (opts?.all) (callback as (err: Error | null, addresses: { address: string; family: number }[]) => void)(null, [{ address: address.address, family: address.family }]);
        else (callback as (err: Error | null, address: string, family: number) => void)(null, address.address, address.family);
      },
    }, res => {
      const flat: Record<string, string | undefined> = {};
      for (const [k, v] of Object.entries(res.headers)) flat[k.toLowerCase()] = Array.isArray(v) ? v.join(', ') : v;
      resolvePromise({ status: res.statusCode ?? 0, headers: flat, body: res });
    });
    req.on('error', reject);
    req.end();
  });

// The Fetch Standard's limit: "If request's redirect count is 20, then return a
// network error" (fetch.spec.whatwg.org, HTTP-redirect fetch, step 7).
export const MAX_REDIRECTS = 20;

const REQUEST_HEADERS = {
  'User-Agent': 'GayIClubLinkPreview/1.0 (+https://gayiclub.com)',
  Accept: 'text/html,application/xhtml+xml,image/avif,image/webp,image/png,image/jpeg,image/gif;q=0.9,*/*;q=0.1',
  'Accept-Encoding': 'gzip, deflate, br',
  'Accept-Language': 'en',
};

export type SafeFetchResult = { url: URL; status: number; headers: Record<string, string | undefined>; body: Readable };

/**
 * GET a member-typed address with every hop checked. Redirects (301, 302,
 * 303, 307, 308) are followed by hand; each target goes through the same
 * scheme, port, name and address checks before anything is sent to it.
 * The caller must consume or destroy `body`.
 */
export async function safeFetch(
  input: string | URL,
  options: { signal?: AbortSignal; resolve?: Resolver; transport?: Transport } = {},
): Promise<SafeFetchResult> {
  const resolve = options.resolve ?? systemResolver;
  const transport = options.transport ?? pinnedTransport;
  let url = typeof input === 'string' ? parsePublicUrl(input) : parsePublicUrl(input.href);
  for (let redirects = 0; ; redirects++) {
    options.signal?.throwIfAborted();
    const address = await resolvePublicAddress(url, resolve);
    options.signal?.throwIfAborted();
    const res = await transport({ url, address, headers: REQUEST_HEADERS, signal: options.signal });
    if (options.signal?.aborted) {
      res.body.destroy();
      options.signal.throwIfAborted();
    }
    const location = res.headers.location;
    if ([301, 302, 303, 307, 308].includes(res.status) && location) {
      res.body.destroy();
      if (redirects >= MAX_REDIRECTS) throw new LinkRefused('too_many_redirects', 'This address redirects too many times.');
      let next: URL;
      try {
        next = new URL(location, url);
      } catch {
        throw new LinkRefused('invalid_url', 'This address redirects to something that is not a web address.');
      }
      url = parsePublicUrl(next.href);
      continue;
    }
    const body = decoded(res);
    if (options.signal) addAbortSignal(options.signal, body);
    return { url, status: res.status, headers: res.headers, body };
  }
}

/** Undo gzip, deflate or brotli transfer coding; other codings pass through unchanged. */
function decoded(res: PinnedResponse): Readable {
  const coding = (res.headers['content-encoding'] || '').trim().toLowerCase();
  const decoder = coding === 'gzip' || coding === 'x-gzip' ? zlib.createGunzip()
    : coding === 'deflate' ? zlib.createInflate()
      : coding === 'br' ? zlib.createBrotliDecompress()
        : null;
  if (!decoder) return res.body;
  res.body.on('error', err => decoder.destroy(err));
  decoder.on('close', () => res.body.destroy());
  return res.body.pipe(decoder);
}

/**
 * Read a body until `limit` bytes, or until the ASCII `stopMarker` (matched
 * without regard to case) has arrived, then close the connection. `truncated`
 * is true when the limit cut the body short. Decompressed bytes are what
 * count, so a small compressed reply cannot expand past the limit.
 */
export async function readUpTo(
  body: Readable,
  limit: number,
  stopMarker?: string,
): Promise<{ bytes: Buffer; truncated: boolean }> {
  const chunks: Buffer[] = [];
  const marker = stopMarker?.toLowerCase();
  let size = 0;
  let truncated = false;
  let tail = '';
  try {
    for await (const chunk of body) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
      if (size + buf.length > limit) {
        chunks.push(buf.subarray(0, limit - size));
        size = limit;
        truncated = true;
        break;
      }
      chunks.push(buf);
      size += buf.length;
      if (marker) {
        // Keep the last marker.length - 1 characters so a marker split across chunks is still found.
        const window = (tail + buf.toString('latin1')).toLowerCase();
        if (window.includes(marker)) break;
        tail = marker.length > 1 ? window.slice(-(marker.length - 1)) : '';
      }
    }
  } finally {
    body.destroy();
  }
  return { bytes: Buffer.concat(chunks, size), truncated };
}
