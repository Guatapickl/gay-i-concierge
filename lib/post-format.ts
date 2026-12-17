/**
 * The formatting members can use in Show and tell posts and comments, parsed
 * into a small tree that components render as React elements (never as HTML
 * strings): paragraphs with line breaks, # to ### headings (they sit under the
 * post's own title), - and 1. lists, > quotes,
 * ``` code blocks, **bold**, *italic*, `code`, [text](address) links, and web
 * addresses typed bare (https://..., www.example.com, example.com/path).
 *
 * Only http and https become links. Anything else written as a link
 * (javascript:, data:, mailto: and so on) stays plain text.
 */

export type Inline =
  | { type: 'text'; text: string }
  | { type: 'strong'; children: Inline[] }
  | { type: 'em'; children: Inline[] }
  | { type: 'code'; text: string }
  | { type: 'link'; href: string; children: Inline[] }
  | { type: 'break' };

export type Block =
  | { type: 'paragraph'; children: Inline[] }
  | { type: 'heading'; level: 1 | 2 | 3; children: Inline[] }
  | { type: 'list'; ordered: boolean; start: number; items: Inline[][] }
  | { type: 'quote'; children: Inline[] }
  | { type: 'code'; text: string };

// Top-level domains recognised in addresses typed without https:// or www.
// Generic and common country domains; a bare word.tld outside this list
// (file names like notes.md, script.py or install.sh) stays text.
const BARE_TLDS = [
  'com', 'org', 'net', 'io', 'ai', 'dev', 'app', 'co', 'edu', 'gov', 'me', 'ly', 'gg', 'so', 'tv', 'fm',
  'us', 'uk', 'ca', 'de', 'fr', 'eu', 'nyc', 'xyz', 'info', 'blog', 'news', 'tech', 'page', 'site', 'club',
  'gay', 'lgbt', 'art', 'design', 'studio', 'video', 'online', 'cloud', 'tools', 'chat',
];

const URL_CHARS = String.raw`[^\s<>"'\`]`;
const SCHEME_URL = new RegExp(String.raw`^https?:\/\/${URL_CHARS}+`, 'i');
const WWW_URL = new RegExp(String.raw`^www\.[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:[/?#:]${URL_CHARS}*)?`, 'i');
const BARE_URL = new RegExp(
  String.raw`^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+(?:${BARE_TLDS.join('|')})(?![a-z0-9-])(?:[/?#]${URL_CHARS}*)?`,
  'i',
);

const CLOSING: Record<string, string> = { ')': '(', ']': '[', '}': '{' };

/** Drop punctuation that ends a sentence rather than the address, keeping balanced brackets. */
function trimAddress(raw: string): string {
  const opens: Record<string, number> = { '(': 0, '[': 0, '{': 0 };
  const closes: Record<string, number> = { ')': 0, ']': 0, '}': 0 };
  for (const ch of raw) {
    if (ch in opens) opens[ch]++;
    else if (ch in closes) closes[ch]++;
  }
  let end = raw.length;
  while (end > 0) {
    const last = raw[end - 1];
    if ('.,:;!?\'"*_'.includes(last)) { end--; continue; }
    if (CLOSING[last] && closes[last] > opens[CLOSING[last]]) { closes[last]--; end--; continue; }
    break;
  }
  return raw.slice(0, end);
}

/** An http(s) href for an address as typed, or null if it is not one. */
export function safeHref(raw: string): string | null {
  const text = raw.trim();
  if (!text) return null;
  let candidate: string;
  if (/^https?:\/\//i.test(text)) candidate = text;
  else if (/^[a-z][a-z0-9+.-]*:/i.test(text) && !/^[a-z0-9.-]+:\d/i.test(text)) return null; // another scheme
  else if (WWW_URL.test(text) || BARE_URL.test(text)) candidate = `https://${text}`;
  else return null;
  try {
    const url = new URL(candidate);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    if (!url.hostname || url.username || url.password) return null;
    return url.href;
  } catch {
    return null;
  }
}

/**
 * A bare address starting at `at`: its href and the text it covers or, when
 * the text there looks like an address but is not a usable one, how far that
 * text reaches, so the parser does not look for another address inside it.
 */
function addressAt(text: string, at: number): { href: string; text: string } | { reach: number } | null {
  const before = at > 0 ? text[at - 1] : '';
  if (before && /[\p{L}\p{N}@._\-/:]/u.test(before)) return null; // inside a word, an email or another address
  const rest = text.slice(at);
  const match = SCHEME_URL.exec(rest) || WWW_URL.exec(rest) || BARE_URL.exec(rest);
  if (!match) return null;
  const typed = trimAddress(match[0]);
  const href = safeHref(typed);
  return href ? { href, text: typed } : { reach: match[0].length };
}

const isWordChar = (ch: string | undefined) => !!ch && /[\p{L}\p{N}]/u.test(ch);

/**
 * The next position, at or after `from`, where `is` holds (-1 when there is
 * none). The parser only ever asks about positions further along the line, so
 * no stretch is searched twice; searching again from every opening mark took
 * minutes on a long line of brackets.
 */
function nextWhere(text: string, is: (at: number) => boolean): (from: number) => number {
  let found = -2; // -2: not searched yet, -1: none left
  return from => {
    if (found === -1 || found >= from) return found;
    for (let at = from; at < text.length; at++) if (is(at)) return (found = at);
    return (found = -1);
  };
}

/** For each "(" in a line, where its matching ")" is (-1 when it has none). */
function matchingParens(text: string): Int32Array {
  const close = new Int32Array(text.length).fill(-1);
  const open: number[] = [];
  for (let at = 0; at < text.length; at++) {
    if (text[at] === '(') open.push(at);
    else if (text[at] === ')' && open.length) close[open.pop()!] = at;
  }
  return close;
}

type Allowed = { links: boolean; strong: boolean; em: boolean };

/**
 * One line of text as inline nodes. Bold and italic do not nest inside
 * themselves and a link's text holds no link, so nesting stays shallow
 * whatever is typed.
 */
function inlineNodes(text: string, allow: Allowed): Inline[] {
  const nextCloseBracket = nextWhere(text, at => text[at] === ']');
  const nextOpenBracket = nextWhere(text, at => text[at] === '[');
  const nextTick = nextWhere(text, at => text[at] === '`');
  const nextStar = nextWhere(text, at => text[at] === '*');
  const nextStars = nextWhere(text, at => text[at] === '*' && text[at + 1] === '*');
  // An underscore closes emphasis only where a word does not carry on (snake_case stays text).
  const nextUnderscore = nextWhere(text, at => text[at] === '_' && !isWordChar(text[at + 1]));
  let parens: Int32Array | null = null;
  const out: Inline[] = [];
  let buf = '';
  const flush = () => {
    if (buf) out.push({ type: 'text', text: buf });
    buf = '';
  };
  let i = 0;
  // Text that looked like an address but was not one reaches this far; trying
  // again from every character inside it would take minutes on a long line.
  let notAddressUntil = 0;
  while (i < text.length) {
    const ch = text[i];
    if (allow.links) {
      const address = i >= notAddressUntil ? addressAt(text, i) : null;
      if (address && 'href' in address) {
        flush();
        out.push({ type: 'link', href: address.href, children: [{ type: 'text', text: address.text }] });
        i += address.text.length;
        continue;
      }
      if (address) notAddressUntil = i + address.reach;
      if (ch === '[') {
        // [label](address): the label has no "[" of its own and the address may hold balanced parentheses.
        const close = nextCloseBracket(i + 1);
        const nested = nextOpenBracket(i + 1);
        const end = close > i + 1 && text[close + 1] === '(' ? (parens ??= matchingParens(text))[close + 1] : -1;
        const label = end > 0 && (nested < 0 || nested > close) ? text.slice(i + 1, close) : '';
        if (label.trim()) {
          const href = safeHref(text.slice(close + 2, end));
          flush();
          if (href) out.push({ type: 'link', href, children: inlineNodes(label, { ...allow, links: false }) });
          else out.push({ type: 'text', text: text.slice(i, end + 1) });
          i = end + 1;
          continue;
        }
      }
    }
    if (ch === '`') {
      const end = nextTick(i + 1);
      if (end > i + 1) {
        flush();
        out.push({ type: 'code', text: text.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    }
    if (allow.strong && ch === '*' && text[i + 1] === '*' && text[i + 2] && !/\s/.test(text[i + 2])) {
      const end = nextStars(i + 2);
      if (end > i + 2 && !/\s/.test(text[end - 1])) {
        flush();
        out.push({ type: 'strong', children: inlineNodes(text.slice(i + 2, end), { ...allow, strong: false }) });
        i = end + 2;
        continue;
      }
    }
    if (allow.em && (ch === '*' || ch === '_') && text[i + 1] && !/\s/.test(text[i + 1]) && text[i + 1] !== ch && !(ch === '_' && isWordChar(text[i - 1]))) {
      const end = ch === '*' ? nextStar(i + 1) : nextUnderscore(i + 1);
      if (end > i + 1 && !/\s/.test(text[end - 1])) {
        flush();
        out.push({ type: 'em', children: inlineNodes(text.slice(i + 1, end), { ...allow, em: false }) });
        i = end + 1;
        continue;
      }
    }
    buf += ch;
    i++;
  }
  flush();
  return out;
}

export function parseInline(text: string, allowLinks = true): Inline[] {
  return inlineNodes(text, { links: allowLinks, strong: true, em: true });
}

const BULLET = /^\s*[-*+]\s+(.*)$/;
const NUMBERED = /^\s*(\d+)[.)]\s+(.*)$/;
const QUOTE = /^\s*>\s?(.*)$/;
const HEADING = /^(#{1,3})\s+(.+)$/;
const FENCE = /^\s*```/;

const startsBlock = (line: string) => BULLET.test(line) || NUMBERED.test(line) || QUOTE.test(line) || HEADING.test(line) || FENCE.test(line);

function linesWithBreaks(lines: string[]): Inline[] {
  const out: Inline[] = [];
  lines.forEach((line, n) => {
    if (n > 0) out.push({ type: 'break' });
    // One push per node: spreading a long line's nodes into one call runs out of stack.
    for (const node of parseInline(line)) out.push(node);
  });
  return out;
}

export function parseBlocks(body: string): Block[] {
  const lines = (body || '').replace(/\r\n?/g, '\n').split('\n');
  const blocks: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    if (FENCE.test(line)) {
      const code: string[] = [];
      i++;
      while (i < lines.length && !FENCE.test(lines[i])) code.push(lines[i++]);
      i++; // the closing fence, if there is one
      blocks.push({ type: 'code', text: code.join('\n') });
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      blocks.push({ type: 'heading', level: heading[1].length as 1 | 2 | 3, children: parseInline(heading[2].trim()) });
      i++;
      continue;
    }
    if (BULLET.test(line) || NUMBERED.test(line)) {
      const ordered = !BULLET.test(line);
      const pattern = ordered ? NUMBERED : BULLET;
      const start = ordered ? Number(NUMBERED.exec(line)![1]) : 1;
      const items: Inline[][] = [];
      while (i < lines.length && pattern.test(lines[i])) {
        const m = pattern.exec(lines[i])!;
        items.push(parseInline((ordered ? m[2] : m[1]).trim()));
        i++;
      }
      blocks.push({ type: 'list', ordered, start, items });
      continue;
    }
    if (QUOTE.test(line)) {
      const quoted: string[] = [];
      while (i < lines.length && QUOTE.test(lines[i])) quoted.push(QUOTE.exec(lines[i++])![1]);
      blocks.push({ type: 'quote', children: linesWithBreaks(quoted) });
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && (para.length === 0 || !startsBlock(lines[i]))) para.push(lines[i++]);
    blocks.push({ type: 'paragraph', children: linesWithBreaks(para) });
  }
  return blocks;
}

function linksIn(nodes: Inline[], out: string[]) {
  for (const node of nodes) {
    if (node.type === 'link') out.push(node.href);
    else if (node.type === 'strong' || node.type === 'em') linksIn(node.children, out);
  }
}

/** Every link in a body, in reading order (code blocks excluded). */
export function linksInBody(body: string): string[] {
  const out: string[] = [];
  for (const block of parseBlocks(body)) {
    if (block.type === 'paragraph' || block.type === 'heading' || block.type === 'quote') linksIn(block.children, out);
    else if (block.type === 'list') block.items.forEach(item => linksIn(item, out));
  }
  return out;
}

/** Plain text of a body for one-line summaries (formatting marks removed). */
export function plainText(body: string): string {
  const text = (nodes: Inline[]): string => nodes.map(n => (n.type === 'text' || n.type === 'code' ? n.text : n.type === 'break' ? ' ' : text(n.children))).join('');
  return parseBlocks(body)
    .map(b => (b.type === 'code' ? b.text : b.type === 'list' ? b.items.map(text).join(' ') : text(b.children)))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}
