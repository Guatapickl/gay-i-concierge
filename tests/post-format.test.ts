import { describe, expect, it } from 'vitest';
import { linksInBody, parseBlocks, parseInline, plainText, safeHref, type Inline } from '@/lib/post-format';

const text = (value: string): Inline => ({ type: 'text', text: value });
const link = (href: string, label: string): Inline => ({ type: 'link', href, children: [text(label)] });

describe('safeHref', () => {
  it.each([
    ['https://example.com', 'https://example.com/'],
    ['http://example.com/a?b=1#c', 'http://example.com/a?b=1#c'],
    ['HTTPS://Example.com/Path', 'https://example.com/Path'],
    ['  https://example.com/x  ', 'https://example.com/x'],
    ['www.example.com', 'https://www.example.com/'],
    ['example.com/path', 'https://example.com/path'],
    ['example.com:8080/x', 'https://example.com:8080/x'],
  ])('turns %j into %j', (typed, href) => {
    expect(safeHref(typed)).toBe(href);
  });

  it.each([
    'javascript:alert(1)',
    'JaVaScRiPt:alert(1)',
    ' javascript:alert(1)',
    'data:text/html,<b>hi</b>',
    'vbscript:msgbox',
    'mailto:someone@example.com',
    'ftp://example.com/file',
    'file:///etc/passwd',
    '//example.com/protocol-relative',
    'https://user:secret@example.com/',
    'https://',
    'https://exa mple.com',
    'notes.md',
    'localhost:3000',
    '',
    '   ',
  ])('leaves %j as text', typed => {
    expect(safeHref(typed)).toBeNull();
  });
});

describe('addresses typed in a line', () => {
  it('links a bare address and leaves the sentence punctuation outside it', () => {
    expect(parseInline('See https://example.com/a. Then go')).toEqual([
      text('See '),
      link('https://example.com/a', 'https://example.com/a'),
      text('. Then go'),
    ]);
  });

  it('keeps balanced parentheses in the address and drops the one that closes the sentence', () => {
    expect(parseInline('(see https://en.wikipedia.org/wiki/Foo_(bar))')).toEqual([
      text('(see '),
      link('https://en.wikipedia.org/wiki/Foo_(bar)', 'https://en.wikipedia.org/wiki/Foo_(bar)'),
      text(')'),
    ]);
  });

  it('links www and bare domain addresses with https', () => {
    expect(parseInline('Try www.example.com, or example.com/path!')).toEqual([
      text('Try '),
      link('https://www.example.com/', 'www.example.com'),
      text(', or '),
      link('https://example.com/path', 'example.com/path'),
      text('!'),
    ]);
  });

  it('does not link file names, email addresses or words joined by dots', () => {
    for (const line of ['Open notes.md and script.py', 'Write to someone@example.com today', 'version 1.2.3 is out']) {
      expect(parseInline(line)).toEqual([text(line)]);
    }
  });

  it('does not link an address written inside code', () => {
    expect(parseInline('Run `curl https://example.com` now')).toEqual([
      text('Run '),
      { type: 'code', text: 'curl https://example.com' },
      text(' now'),
    ]);
  });

  it('links an address inside bold text', () => {
    expect(parseInline('**see https://example.com**')).toEqual([
      { type: 'strong', children: [text('see '), link('https://example.com/', 'https://example.com')] },
    ]);
  });
});

describe('formatted links', () => {
  it('links [text](address) with the text as its label', () => {
    expect(parseInline('Read [the docs](https://example.com/docs) first')).toEqual([
      text('Read '),
      link('https://example.com/docs', 'the docs'),
      text(' first'),
    ]);
  });

  it('allows formatting in the label but not another link', () => {
    expect(parseInline('[**big** news https://other.example](https://example.com)')).toEqual([
      {
        type: 'link',
        href: 'https://example.com/',
        children: [{ type: 'strong', children: [text('big')] }, text(' news https://other.example')],
      },
    ]);
  });

  it('keeps a link to another scheme as the text that was typed', () => {
    for (const line of ['[click](javascript:alert(1))', '[x](data:text/html,hi)', '[mail](mailto:a@example.com)']) {
      expect(parseInline(line)).toEqual([text(line)]);
    }
  });

  it('links the inner label when a bracket is left open before it', () => {
    expect(parseInline('[a [b](https://x.com)')).toEqual([text('[a '), link('https://x.com/', 'b')]);
  });

  it('leaves brackets without an address alone', () => {
    const line = '[draft] and [a](b) and [](x) and [ ](y)';
    expect(parseInline(line).every(node => node.type === 'text')).toBe(true);
    expect(plainText(line)).toBe(line);
  });

  it('still links an address typed inside brackets that do not make a link', () => {
    expect(parseInline('[](https://x.com)')).toEqual([text('[]('), link('https://x.com/', 'https://x.com'), text(')')]);
  });
});

describe('emphasis and code', () => {
  it('reads bold, italic and code', () => {
    expect(parseInline('**bold**, *italic*, _also_ and `code`')).toEqual([
      { type: 'strong', children: [text('bold')] },
      text(', '),
      { type: 'em', children: [text('italic')] },
      text(', '),
      { type: 'em', children: [text('also')] },
      text(' and '),
      { type: 'code', text: 'code' },
    ]);
  });

  it('nests italic in bold', () => {
    expect(parseInline('**a *b* c**')).toEqual([
      { type: 'strong', children: [text('a '), { type: 'em', children: [text('b')] }, text(' c')] },
    ]);
  });

  it('leaves snake_case, unclosed marks and spaced stars as text', () => {
    for (const line of ['use snake_case_names here', '**unclosed', '* not emphasis *', '2 * 3 * 4', 'a ` b']) {
      expect(parseInline(line)).toEqual([text(line)]);
    }
  });
});

describe('blocks', () => {
  it('splits paragraphs on blank lines and keeps line breaks inside one', () => {
    expect(parseBlocks('one\r\ntwo\n\nthree')).toEqual([
      { type: 'paragraph', children: [text('one'), { type: 'break' }, text('two')] },
      { type: 'paragraph', children: [text('three')] },
    ]);
  });

  it('reads headings, lists, quotes and code blocks', () => {
    expect(parseBlocks('# Big\n### Small\n#### Not a heading\n- a\n- b\n3. c\n4. d\n> said\n> more\n```\nhttps://example.com\n```')).toEqual([
      { type: 'heading', level: 1, children: [text('Big')] },
      { type: 'heading', level: 3, children: [text('Small')] },
      { type: 'paragraph', children: [text('#### Not a heading')] },
      { type: 'list', ordered: false, start: 1, items: [[text('a')], [text('b')]] },
      { type: 'list', ordered: true, start: 3, items: [[text('c')], [text('d')]] },
      { type: 'quote', children: [text('said'), { type: 'break' }, text('more')] },
      { type: 'code', text: 'https://example.com' },
    ]);
  });

  it('treats an unclosed code block as code to the end', () => {
    expect(parseBlocks('```\nline one\nline two')).toEqual([{ type: 'code', text: 'line one\nline two' }]);
  });

  it('returns nothing for an empty or blank body', () => {
    expect(parseBlocks('')).toEqual([]);
    expect(parseBlocks(' \n\n ')).toEqual([]);
  });
});

describe('linksInBody and plainText', () => {
  it('lists links in reading order, leaving out code blocks', () => {
    const body = 'See https://a.example.com and [b](https://b.com/x)\n- **c.com**\n> www.d.org\n```\nhttps://e.com\n```';
    expect(linksInBody(body)).toEqual(['https://a.example.com/', 'https://b.com/x', 'https://c.com/', 'https://www.d.org/']);
  });

  it('gives a one-line summary without formatting marks', () => {
    expect(plainText('# Title\n**Bold** [link](https://x.com) `code`\n\n- item one\n- item two')).toBe('Title Bold link code item one item two');
  });
});

describe('long hostile bodies', () => {
  // Firestore's documented maximum document size (1 MiB) is the most a post body can hold.
  const MAX_BODY = 1_048_576;
  const repeat = (unit: string) => unit.repeat(Math.floor(MAX_BODY / unit.length));

  it.each([
    ['open brackets', repeat('[')],
    ['brackets that never close', repeat('[a](')],
    ['nested italic marks', `${repeat('*_').slice(0, MAX_BODY / 2)}x${repeat('_*').slice(0, MAX_BODY / 2)}`],
    ['nested bold marks', `${repeat('**a').slice(0, MAX_BODY / 2)}${repeat('**').slice(0, MAX_BODY / 2)}`],
    ['addresses that are not valid', repeat('(https://[')],
    ['addresses with a bad port', repeat('(www.a.com:99999/')],
    ['backticks', repeat('`')],
    ['an address with many dots after it', `https://e.com/${repeat('.')}`],
  ])('parses a full-size body of %s', (_name, body) => {
    const blocks = parseBlocks(body);
    expect(blocks).toHaveLength(1);
    expect(plainText(body).length).toBeLessThanOrEqual(body.length);
  });

  it('still finds the links in a full-size body', () => {
    expect(linksInBody(repeat('(https://['))).toEqual([]);
    expect(linksInBody(`https://e.com/${repeat('.')}`)).toEqual(['https://e.com/']);
    expect(linksInBody(`https://e.com/${'('.repeat(MAX_BODY / 4)}${')'.repeat(MAX_BODY / 4)}`)).toHaveLength(1);
    expect(linksInBody(repeat('https://example.com/a '))).toHaveLength(Math.floor(MAX_BODY / 'https://example.com/a '.length));
  });
});
