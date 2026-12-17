import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  checkPicture,
  describeBytes,
  isPictureFileName,
  MAX_PICTURE_BYTES,
  MAX_PICTURES_PER_POST,
  pictureFileName,
  sniffPictureType,
  stripPictureMetadata,
} from '@/lib/picture-files';

const bytes = (...parts: (Buffer | number[] | string)[]) =>
  Buffer.concat(parts.map(part => (typeof part === 'string' ? Buffer.from(part, 'latin1') : Buffer.from(part))));
const has = (haystack: Uint8Array, needle: string) => Buffer.from(haystack).includes(Buffer.from(needle, 'latin1'));

// ---- JPEG pieces

/** A JPEG segment: FF, marker, two-byte length (counting itself), data. */
function segment(marker: number, data: Buffer): Buffer {
  const length = data.length + 2;
  return bytes([0xff, marker, length >> 8, length & 0xff], data);
}

/** A little-endian TIFF block whose first directory holds an orientation and a description. */
function exifTiff(orientation: number, description: string): Buffer {
  const text = Buffer.from(`${description}\0`, 'latin1');
  const ifd = Buffer.alloc(2 + 2 * 12 + 4);
  ifd.writeUInt16LE(2, 0);
  ifd.writeUInt16LE(0x0112, 2); ifd.writeUInt16LE(3, 4); ifd.writeUInt32LE(1, 6); ifd.writeUInt16LE(orientation, 10);
  ifd.writeUInt16LE(0x010e, 14); ifd.writeUInt16LE(2, 16); ifd.writeUInt32LE(text.length, 18); ifd.writeUInt32LE(8 + ifd.length, 22);
  return bytes([0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00], ifd, text);
}

const SOI = Buffer.from([0xff, 0xd8]);
const EOI = Buffer.from([0xff, 0xd9]);
const JFIF = segment(0xe0, bytes('JFIF\0', [1, 1, 0, 0, 1, 0, 1, 0, 0]));
const ICC = segment(0xe2, bytes('ICC_PROFILE\0', [1, 1, 0xaa, 0xbb]));
const XMP = segment(0xe1, bytes('http://ns.adobe.com/xap/1.0/\0<x:xmpmeta>40.7128 N</x:xmpmeta>'));
const COMMENT = segment(0xfe, bytes('Taken at home'));
const TABLES = bytes(segment(0xdb, Buffer.alloc(65, 1)), segment(0xc0, Buffer.from([8, 0, 1, 0, 1, 1, 1, 0x11, 0])));
// Scan data with a stuffed FF00 and a restart marker, both of which belong to the picture.
const SCAN = bytes(segment(0xda, Buffer.from([1, 1, 0, 0, 0x3f, 0])), [0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56]);
const exif = (orientation: number) => segment(0xe1, bytes('Exif\0\0', exifTiff(orientation, 'Home 40.7128,-74.0060')));

/** The block stripping keeps in place of a camera's EXIF: the orientation alone, big-endian. */
const orientationOnly = (orientation: number) => bytes(
  [0xff, 0xe1, 0x00, 34], 'Exif\0\0', 'MM\0*', [0, 0, 0, 8], [0, 1],
  [0x01, 0x12, 0x00, 0x03, 0, 0, 0, 1, 0, orientation, 0, 0], [0, 0, 0, 0],
);

// ---- PNG pieces

function crc32(data: Uint8Array): number {
  let c = ~0;
  for (const b of data) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}
function pngChunk(type: string, data: Buffer, withCrc = true): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'latin1');
  const crc = Buffer.alloc(4);
  if (withCrc) crc.writeUInt32BE(crc32(bytes(head.subarray(4), data)), 0);
  return bytes(head, data, crc);
}
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const IHDR = pngChunk('IHDR', Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0]));
const IDAT = pngChunk('IDAT', deflateSync(Buffer.from([0, 255, 0, 128])));
const IEND = pngChunk('IEND', Buffer.alloc(0));
const ICCP = pngChunk('iCCP', bytes('sRGB\0\0', [0x78, 0x9c]));

/** A PNG of exactly `size` bytes; the picture data is filler, which stripping does not read. */
function pngOfSize(size: number, extra: Buffer = Buffer.alloc(0)): Buffer {
  const fixed = PNG_SIGNATURE.length + IHDR.length + extra.length + 12 + IEND.length;
  return bytes(PNG_SIGNATURE, IHDR, extra, pngChunk('IDAT', Buffer.alloc(size - fixed, 7), false), IEND);
}

// ---- WebP pieces

function riffChunk(fourcc: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.write(fourcc, 0, 'latin1');
  head.writeUInt32LE(data.length, 4);
  return bytes(head, data, data.length % 2 ? [0] : []);
}
function webp(...chunks: Buffer[]): Buffer {
  const body = Buffer.concat(chunks);
  const head = Buffer.alloc(12);
  head.write('RIFF', 0, 'latin1');
  head.writeUInt32LE(4 + body.length, 4);
  head.write('WEBP', 8, 'latin1');
  return bytes(head, body);
}
const vp8x = (flags: number) => riffChunk('VP8X', Buffer.from([flags, 0, 0, 0, 0, 0, 0, 0, 0, 0]));

describe('sniffPictureType', () => {
  it.each([
    ['JPEG', bytes(SOI, [0xff, 0xe0]), 'image/jpeg'],
    ['PNG', PNG_SIGNATURE, 'image/png'],
    ['GIF87a', bytes('GIF87a'), 'image/gif'],
    ['GIF89a', bytes('GIF89a'), 'image/gif'],
    ['WebP', bytes('RIFF', [0, 0, 0, 0], 'WEBP'), 'image/webp'],
  ])('knows %s by its first bytes', (_name, head, type) => {
    expect(sniffPictureType(head)).toBe(type);
  });

  it.each([
    ['SVG', bytes('<svg xmlns="http://www.w3.org/2000/svg"></svg>')],
    ['HTML', bytes('<!doctype html><html>')],
    ['a WAV file', bytes('RIFF', [0, 0, 0, 0], 'WAVE')],
    ['a PDF', bytes('%PDF-1.7')],
    ['nothing', Buffer.alloc(0)],
    ['part of a PNG signature', PNG_SIGNATURE.subarray(0, 4)],
  ])('refuses %s', (_name, head) => {
    expect(sniffPictureType(head)).toBeNull();
  });
});

describe('describeBytes', () => {
  it.each([
    [MAX_PICTURE_BYTES, '5 MB'],
    [MAX_PICTURE_BYTES + 1, '5.1 MB'],
    [7.25 * 1024 * 1024, '7.3 MB'],
    [1024 * 1024, '1 MB'],
    [860_000, '840 KB'],
    [1, '1 KB'],
  ])('describes %d bytes as %s', (n, text) => {
    expect(describeBytes(n)).toBe(text);
  });
});

describe('picture file names', () => {
  it('names a post\'s pictures by their number alone, from 1', () => {
    expect(Array.from({ length: MAX_PICTURES_PER_POST }, (_, i) => pictureFileName(i)))
      .toEqual(Array.from({ length: MAX_PICTURES_PER_POST }, (_, i) => `${i + 1}`));
  });

  it('knows exactly the names it gives', () => {
    for (let i = 0; i < MAX_PICTURES_PER_POST; i++) expect(isPictureFileName(pictureFileName(i))).toBe(true);
  });

  it.each([
    ['a number past the limit', `${MAX_PICTURES_PER_POST + 1}`],
    ['zero', '0'],
    ['a leading zero', '01'],
    ['a name with a picture extension', '1.png'],
    ['a word', 'photo'],
    ['a sign', '+1'],
    ['nothing', ''],
  ])('refuses %s', (_why, name) => {
    expect(isPictureFileName(name)).toBe(false);
  });
});

describe('stripping metadata', () => {
  it('drops EXIF, XMP, comments and data after the end of a JPEG and keeps its orientation', () => {
    const original = bytes(SOI, JFIF, exif(6), XMP, ICC, COMMENT, TABLES, SCAN, EOI, 'a second picture the phone appended');
    const stripped = stripPictureMetadata('image/jpeg', original)!;
    expect(Buffer.from(stripped)).toEqual(bytes(SOI, JFIF, orientationOnly(6), ICC, TABLES, SCAN, EOI));
    for (const secret of ['40.7128', 'Taken at home', 'xmpmeta', 'appended']) expect(has(stripped, secret)).toBe(false);
  });

  it('adds no EXIF block when the picture is already upright, and puts it after SOI when there is no JFIF block', () => {
    expect(Buffer.from(stripPictureMetadata('image/jpeg', bytes(SOI, exif(1), TABLES, SCAN, EOI))!)).toEqual(bytes(SOI, TABLES, SCAN, EOI));
    expect(Buffer.from(stripPictureMetadata('image/jpeg', bytes(SOI, exif(8), TABLES, SCAN, EOI))!)).toEqual(bytes(SOI, orientationOnly(8), TABLES, SCAN, EOI));
  });

  it('refuses a JPEG it cannot follow to the end', () => {
    expect(stripPictureMetadata('image/jpeg', bytes(SOI, TABLES, SCAN))).toBeNull(); // no end marker
    expect(stripPictureMetadata('image/jpeg', bytes(SOI, [0x00, 0x01, 0x02], EOI))).toBeNull(); // not a segment
    expect(stripPictureMetadata('image/jpeg', bytes(SOI, [0xff, 0xdb, 0x40, 0x00], EOI))).toBeNull(); // length past the end
  });

  it('drops text, EXIF and time chunks and data after the end of a PNG', () => {
    const original = bytes(
      PNG_SIGNATURE, IHDR, ICCP,
      pngChunk('tEXt', bytes('Location\0Home 40.7128')),
      pngChunk('iTXt', bytes('Comment\0\0\0\0\0Taken at home')),
      pngChunk('zTXt', bytes('Author\0\0', deflateSync('Someone'))),
      pngChunk('eXIf', exifTiff(1, 'Home 40.7128')),
      pngChunk('tIME', Buffer.from([7, 234, 12, 17, 12, 0, 0])),
      IDAT, IEND, 'appended',
    );
    const stripped = stripPictureMetadata('image/png', original)!;
    expect(Buffer.from(stripped)).toEqual(bytes(PNG_SIGNATURE, IHDR, ICCP, IDAT, IEND));
  });

  it('refuses a PNG without an end chunk or with a chunk longer than the file', () => {
    expect(stripPictureMetadata('image/png', bytes(PNG_SIGNATURE, IHDR, IDAT))).toBeNull();
    expect(stripPictureMetadata('image/png', bytes(PNG_SIGNATURE, IHDR, IDAT.subarray(0, 10), IEND))).toBeNull();
  });

  it('drops EXIF and XMP chunks from a WebP, clears their flags and fixes the RIFF size', () => {
    const ICCP_WEBP = riffChunk('ICCP', Buffer.from([1, 2, 3])); // odd length, padded
    const IMAGE = riffChunk('VP8L', Buffer.from([0x2f, 0, 0, 0, 0x10]));
    const original = webp(
      vp8x(0x20 | 0x08 | 0x04), ICCP_WEBP, IMAGE,
      riffChunk('EXIF', exifTiff(1, 'Home 40.7128')),
      riffChunk('XMP ', bytes('<x:xmpmeta>Taken at home</x:xmpmeta>')),
    );
    const stripped = stripPictureMetadata('image/webp', original)!;
    expect(Buffer.from(stripped)).toEqual(webp(vp8x(0x20), ICCP_WEBP, IMAGE));
    for (const secret of ['40.7128', 'Taken at home']) expect(has(stripped, secret)).toBe(false);
  });

  it('keeps a GIF with nothing to remove as it is', () => {
    const gif = bytes('GIF89a', [1, 0, 1, 0, 0, 0, 0], ';');
    expect(Buffer.from(stripPictureMetadata('image/gif', gif)!)).toEqual(gif);
  });

  // GIF pieces: a 1x1 screen with a two-colour table, and extensions made of sub-blocks.
  const GIF_START = bytes('GIF89a', [1, 0, 1, 0, 0x80, 0, 0], [0, 0, 0, 0xff, 0xff, 0xff]);
  const extension = (label: number, ...blocks: Buffer[]) => bytes([0x21, label], ...blocks.map(block => bytes([block.length], block)), [0]);
  const application = (name: string, data: string) => extension(0xff, bytes(name), bytes(data));
  const LOOP = application('NETSCAPE2.0', '\x01\x00\x00');
  const TIMING = extension(0xf9, Buffer.from([0, 10, 0, 0]));
  const DRAWN_TEXT = extension(0x01, Buffer.alloc(12), bytes('Hello'));
  const FRAME = bytes([0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0x80], [1, 2, 3, 4, 5, 6], [2], [2, 0x44, 0x01], [0]);

  it('drops comments and metadata blocks from a GIF, keeps its frames, timing and looping, and stops at its end', () => {
    const original = bytes(
      GIF_START, LOOP,
      extension(0xfe, bytes('Taken at home')),
      application('XMP DataXMP', '<x:xmpmeta>40.7128 N</x:xmpmeta>'),
      TIMING, FRAME, DRAWN_TEXT, TIMING, FRAME, ';', 'appended after the end',
    );
    const stripped = stripPictureMetadata('image/gif', original)!;
    expect(Buffer.from(stripped)).toEqual(bytes(GIF_START, LOOP, TIMING, FRAME, DRAWN_TEXT, TIMING, FRAME, ';'));
    for (const secret of ['Taken at home', '40.7128', 'appended']) expect(has(stripped, secret)).toBe(false);
  });

  it('refuses a GIF whose blocks cannot be followed', () => {
    expect(stripPictureMetadata('image/gif', bytes(GIF_START, FRAME))).toBeNull(); // no trailer
    expect(stripPictureMetadata('image/gif', bytes(GIF_START, [0x00], FRAME, ';'))).toBeNull(); // not a block
    expect(stripPictureMetadata('image/gif', bytes(GIF_START, [0x21, 0xfe, 40], 'short', ';'))).toBeNull(); // sub-block past the end
    expect(stripPictureMetadata('image/gif', bytes('GIF89a', [1, 0, 1, 0, 0x87, 0, 0], [0, 0, 0], ';'))).toBeNull(); // colour table past the end
  });
});

describe('checkPicture', () => {
  it('refuses files that are not pictures, whatever they are called', () => {
    for (const [name, content] of [
      ['notes.txt', bytes('hello')],
      ['logo.svg', bytes('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')],
      ['photo.png', bytes('<!doctype html><title>not a photo</title>')],
    ] as const) {
      expect(checkPicture(name, content)).toEqual({
        ok: false,
        message: `“${name}” is not a photo or screenshot. Choose a JPEG, PNG, GIF or WebP picture.`,
      });
    }
    expect(checkPicture('', bytes('hello'))).toEqual({
      ok: false,
      message: 'That file is not a photo or screenshot. Choose a JPEG, PNG, GIF or WebP picture.',
    });
  });

  it('refuses a damaged picture with a plain message', () => {
    expect(checkPicture('broken.jpg', bytes(SOI, [0xff, 0xe0, 0x00]))).toEqual({
      ok: false,
      message: '“broken.jpg” could not be read as a picture. Try saving it again as a JPEG or PNG.',
    });
  });

  it('accepts a picture of exactly the limit and refuses one a byte over it', () => {
    const atLimit = checkPicture('fits.png', pngOfSize(MAX_PICTURE_BYTES));
    expect(atLimit.ok && atLimit.bytes.length).toBe(MAX_PICTURE_BYTES);
    expect(checkPicture('big.png', pngOfSize(MAX_PICTURE_BYTES + 1))).toEqual({
      ok: false,
      message: '“big.png” is 5.1 MB. Pictures can be up to 5 MB each.',
    });
  });

  it('measures the picture after its metadata is removed', () => {
    const metadata = pngChunk('tEXt', Buffer.alloc(1024, 0x41), false);
    const original = pngOfSize(MAX_PICTURE_BYTES + 512, metadata);
    expect(original.length).toBeGreaterThan(MAX_PICTURE_BYTES);
    const result = checkPicture('screenshot.png', original);
    expect(result.ok).toBe(true);
    expect(result.ok && result.bytes.length).toBe(original.length - metadata.length);
    expect(result.ok && result.type).toBe('image/png');
  });

  it('gives back the cleaned bytes and the type it found', () => {
    const result = checkPicture('me.jpg', bytes(SOI, JFIF, exif(3), TABLES, SCAN, EOI));
    expect(result).toEqual({ ok: true, type: 'image/jpeg', bytes: expect.anything() });
    expect(result.ok && Buffer.from(result.bytes)).toEqual(bytes(SOI, JFIF, orientationOnly(3), TABLES, SCAN, EOI));
  });
});
