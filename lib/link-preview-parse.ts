/**
 * Read a page's preview metadata (Open Graph, Twitter card, <title>, meta
 * description) from the start of its HTML. The page is untrusted: every
 * value comes back as plain text with control and direction-override
 * characters removed, and the picture address must be http or https.
 */

export type PageMetadata = {
  title: string | null;
  description: string | null;
  siteName: string | null;
  imageUrl: string | null;
  imageAlt: string | null;
};

// Text limits for a link card, from Discord's documented embed limits
// (docs.discord.com/developers/resources/message, "Embed Limits"): a title up
// to 256 characters and a description up to 4096. The site name and the
// picture's description are held to the title's limit.
export const PREVIEW_TITLE_MAX = 256;
export const PREVIEW_DESCRIPTION_MAX = 4096;

/** Cut text to `max` characters (whole code points), ending with an ellipsis when cut. */
export function clipText(text: string | null, max: number): string | null {
  if (!text) return text;
  const chars = Array.from(text);
  return chars.length <= max ? text : `${chars.slice(0, max - 1).join('').trimEnd()}…`;
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '\u2013', mdash: '\u2014', hellip: '\u2026',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»', middot: '·', bull: '•',
  copy: '©', reg: '®', trade: '™', eacute: 'é', egrave: 'è', aacute: 'á', agrave: 'à', iacute: 'í',
  oacute: 'ó', uacute: 'ú', ntilde: 'ñ', uuml: 'ü', ouml: 'ö', auml: 'ä', ccedil: 'ç', szlig: 'ß',
};

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z][a-z0-9]*);?/gi, (match, entity: string) => {
    if (entity[0] === '#') {
      const code = entity[1] === 'x' || entity[1] === 'X' ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10);
      // 0x10FFFF is the last Unicode code point; surrogates are not characters on their own.
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return match;
      return String.fromCodePoint(code);
    }
    return NAMED_ENTITIES[entity.toLowerCase()] ?? match;
  });
}

/**
 * Plain, single-line text: decoded entities, no control characters, no
 * bidirectional override or isolate characters (which can make a title read
 * backwards), whitespace collapsed. Empty becomes null.
 */
export function cleanText(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const text = decodeEntities(raw)
    // C0 and C1 controls, plus U+200E/U+200F marks, U+202A-U+202E embeddings/overrides, U+2066-U+2069 isolates.
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return text || null;
}

/** Attributes of one start tag, names lower-cased, values with entities decoded. */
export function parseAttributes(tag: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const inner = tag.replace(/^<[a-z0-9]+/i, '').replace(/\/?>$/, '');
  const re = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(inner))) {
    const name = m[1].toLowerCase();
    if (!(name in attrs)) attrs[name] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '');
  }
  return attrs;
}

/** The charset a page declares in its Content-Type header or in its first <meta> tags. */
export function declaredCharset(contentType: string | undefined, head: string): string | null {
  const fromHeader = /charset\s*=\s*["']?([\w.:-]+)/i.exec(contentType || '');
  if (fromHeader) return fromHeader[1].toLowerCase();
  const meta = /<meta\b[^>]*charset\s*=\s*["']?([\w.:-]+)/i.exec(head);
  return meta ? meta[1].toLowerCase() : null;
}

// The HTML Standard's encoding prescan looks for a <meta charset> in the first
// 1024 bytes ("Determining the character encoding", html.spec.whatwg.org).
const CHARSET_PRESCAN_BYTES = 1024;

/** Decode HTML bytes with the page's declared charset; UTF-8 when it names none or one this runtime lacks. */
export function decodeHtml(bytes: Uint8Array, contentType: string | undefined): string {
  const sniff = new TextDecoder('latin1').decode(bytes.subarray(0, Math.min(bytes.length, CHARSET_PRESCAN_BYTES)));
  const charset = declaredCharset(contentType, sniff);
  if (charset) {
    try {
      return new TextDecoder(charset).decode(bytes);
    } catch {
      // an unknown label falls through to UTF-8
    }
  }
  return new TextDecoder('utf-8').decode(bytes);
}

function absoluteHttpUrl(value: string | undefined, base: URL): string | null {
  if (!value) return null;
  try {
    const url = new URL(value.trim(), base);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

/** Preview fields from the page's head. `base` is the page's final address, after redirects. */
export function parsePageMetadata(html: string, base: URL): PageMetadata {
  const headEnd = html.search(/<\/head\s*>/i);
  const head = headEnd >= 0 ? html.slice(0, headEnd) : html;
  const meta = new Map<string, string>();
  const links: Record<string, string>[] = [];
  let baseHref: URL = base;
  for (const [tag] of head.matchAll(/<(?:meta|link|base)\b[^>]*>/gi)) {
    const attrs = parseAttributes(tag);
    const name = tag.slice(1, 5).toLowerCase();
    if (name === 'base' && attrs.href) {
      try { baseHref = new URL(attrs.href, base); } catch { /* keep the page address */ }
    } else if (name === 'link') {
      links.push(attrs);
    } else {
      const key = (attrs.property || attrs.name || attrs.itemprop || '').trim().toLowerCase();
      if (key && attrs.content !== undefined && !meta.has(key)) meta.set(key, attrs.content);
    }
  }
  const titleTag = /<title\b[^>]*>([\s\S]*?)<\/title\s*>/i.exec(head);
  const first = (...keys: string[]) => keys.map(k => cleanText(meta.get(k))).find(Boolean) ?? null;
  const imageLink = links.find(l => (l.rel || '').toLowerCase().split(/\s+/).includes('image_src'))?.href;
  const imageCandidates = [meta.get('og:image:secure_url'), meta.get('og:image'), meta.get('og:image:url'), meta.get('twitter:image'), meta.get('twitter:image:src'), imageLink];
  const imageUrl = imageCandidates.map(v => absoluteHttpUrl(v, baseHref)).find(Boolean) ?? null;
  return {
    title: clipText(first('og:title', 'twitter:title') ?? cleanText(titleTag?.[1]), PREVIEW_TITLE_MAX),
    description: clipText(first('og:description', 'twitter:description', 'description'), PREVIEW_DESCRIPTION_MAX),
    siteName: clipText(first('og:site_name', 'application-name'), PREVIEW_TITLE_MAX),
    imageUrl,
    imageAlt: imageUrl ? clipText(first('og:image:alt', 'twitter:image:alt'), PREVIEW_TITLE_MAX) : null,
  };
}
