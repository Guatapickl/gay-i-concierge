/**
 * Photos and screenshots in Show and tell posts, and the pictures link
 * previews show. Pure byte helpers shared by the browser (uploads, display)
 * and the server (link preview pictures). No SDK imports.
 */

/** The picture formats every current browser displays. SVG is excluded: it can carry script. */
export const PICTURE_TYPES = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
} as const;
export type PictureType = keyof typeof PICTURE_TYPES;

/**
 * Largest picture stored, per file: 5 MB. Source: Firebase's Cloud Storage
 * security rules guide uses exactly this limit for image uploads ("Only allow
 * uploads of any image file that's less than 5MB", request.resource.size <
 * 5 * 1024 * 1024, firebase.google.com/docs/storage/security/rules-conditions).
 * Stated cost: the no-cost Storage tier is 5 GB stored and 100 GB downloaded a
 * month (firebase.google.com/pricing, buckets in us-central1, us-east1 or
 * us-west1), so the free 5 GB holds at least 1,000 pictures and each time a
 * member opens a full-size picture it uses at most 5 MB of the 100 GB.
 * storage.rules enforces the same figure, so a client that skips this check
 * is refused too.
 */
export const MAX_PICTURE_BYTES = 5 * 1024 * 1024;

/**
 * Pictures per post: 10. Stated cost: at 5 MB each a post holds at most 50 MB,
 * about 1% of the 5 GB the no-cost Storage tier keeps. firestore.rules holds
 * a post's picture list to the same number.
 */
export const MAX_PICTURES_PER_POST = 10;

/**
 * A post's pictures are the files named 1 to MAX_PICTURES_PER_POST in its
 * folder: the name is the number alone, and the format lives in the file's
 * content type and bytes. So each number has one possible file, and since
 * storage.rules allows only these names and never replaces a stored file, a
 * post's folder holds at most MAX_PICTURES_PER_POST files.
 */
export function pictureFileName(index: number): string {
  return `${index + 1}`;
}

/** Whether a name is one of a post's picture files (see pictureFileName). */
export function isPictureFileName(name: string): boolean {
  return /^[1-9][0-9]*$/.test(name) && Number(name) <= MAX_PICTURES_PER_POST;
}

export const PICTURE_TYPE_LIST = 'JPEG, PNG, GIF or WebP';

/** The format named by a file's first bytes, or null. Needs the first 12 bytes. */
export function sniffPictureType(bytes: Uint8Array): PictureType | null {
  const b = bytes;
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'image/png';
  if (b.length >= 6 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38 && (b[4] === 0x37 || b[4] === 0x39) && b[5] === 0x61) return 'image/gif';
  if (b.length >= 12 && ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return 'image/webp';
  return null;
}

/**
 * "5 MB", "7.2 MB", "840 KB": sizes in the same binary units as the limit,
 * rounded up, so a file even slightly over the limit never reads as the limit.
 */
export function describeBytes(n: number): string {
  if (n > 1024 * 1024) return `${Math.ceil((n * 10) / (1024 * 1024)) / 10} MB`; // exact: dividing by a power of two
  if (n === 1024 * 1024) return '1 MB';
  return `${Math.max(1, Math.ceil(n / 1024))} KB`;
}

export type PictureCheck =
  | { ok: true; type: PictureType; bytes: Uint8Array }
  | { ok: false; message: string };

/**
 * Decide whether a chosen file can be attached, and give back the bytes to
 * store: the same picture with location and camera metadata removed.
 * Messages are plain sentences meant to be shown as they are.
 */
export function checkPicture(name: string, bytes: Uint8Array): PictureCheck {
  const label = name ? `“${name}”` : 'That file';
  const type = sniffPictureType(bytes);
  if (!type) return { ok: false, message: `${label} is not a photo or screenshot. Choose a ${PICTURE_TYPE_LIST} picture.` };
  const cleaned = stripPictureMetadata(type, bytes);
  if (!cleaned) return { ok: false, message: `${label} could not be read as a picture. Try saving it again as a JPEG or PNG.` };
  if (cleaned.length > MAX_PICTURE_BYTES) {
    return { ok: false, message: `${label} is ${describeBytes(cleaned.length)}. Pictures can be up to ${describeBytes(MAX_PICTURE_BYTES)} each.` };
  }
  return { ok: true, type, bytes: cleaned };
}

/**
 * Remove metadata that can identify where or with what a picture was taken
 * (EXIF with GPS, XMP, IPTC, comments and text chunks), keeping everything
 * needed to draw it the same way: colour profiles, the EXIF orientation and
 * a GIF's looping. Data after the end of the picture (such as the extra
 * images some phones append to a JPEG) is dropped too. Returns null when the
 * file's structure cannot be followed.
 */
export function stripPictureMetadata(type: PictureType, bytes: Uint8Array): Uint8Array | null {
  if (type === 'image/jpeg') return stripJpeg(bytes);
  if (type === 'image/png') return stripPng(bytes);
  if (type === 'image/webp') return stripWebp(bytes);
  return stripGif(bytes);
}

function ascii(b: Uint8Array, start: number, length: number): string {
  let s = '';
  for (let i = start; i < start + length && i < b.length; i++) s += String.fromCharCode(b[i]);
  return s;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

// ---- JPEG: segments are FF <marker> <2-byte length> <data>, image data follows SOS.

const JPEG_SOI = 0xd8, JPEG_EOI = 0xd9, JPEG_SOS = 0xda, JPEG_APP0 = 0xe0, JPEG_APP1 = 0xe1, JPEG_APP2 = 0xe2, JPEG_APP14 = 0xee, JPEG_COM = 0xfe;

function stripJpeg(b: Uint8Array): Uint8Array | null {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== JPEG_SOI) return null;
  const kept: Uint8Array[] = [b.subarray(0, 2)];
  let orientation: number | null = null;
  let insertAt = 1; // index in `kept` after which the orientation block goes (after SOI, or after JFIF)
  let sawEnd = false;
  let i = 2;
  while (i < b.length) {
    if (b[i] !== 0xff) return null;
    let markerAt = i;
    while (markerAt < b.length && b[markerAt] === 0xff) markerAt++; // fill bytes
    if (markerAt >= b.length) return null;
    const marker = b[markerAt];
    if (marker === JPEG_EOI) { kept.push(b.subarray(markerAt - 1, markerAt + 1)); sawEnd = true; break; } // anything after the end is dropped
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) { kept.push(b.subarray(markerAt - 1, markerAt + 1)); i = markerAt + 1; continue; }
    if (markerAt + 2 >= b.length) return null;
    const length = (b[markerAt + 1] << 8) | b[markerAt + 2];
    const end = markerAt + 1 + length;
    if (length < 2 || end > b.length) return null;
    const segment = b.subarray(markerAt - 1, end);
    const data = b.subarray(markerAt + 3, end);
    if (marker === JPEG_SOS) {
      // Image data runs to the next marker that is not a stuffed 0xFF00, a
      // restart marker or a fill byte. Progressive files have several scans.
      let j = end;
      while (j < b.length) {
        if (b[j] === 0xff) {
          const next = b[j + 1];
          if (next === 0x00 || (next >= 0xd0 && next <= 0xd7)) { j += 2; continue; }
          if (next === 0xff) { j += 1; continue; }
          break;
        }
        j++;
      }
      kept.push(b.subarray(markerAt - 1, j));
      i = j;
      continue;
    }
    if (marker === JPEG_APP1 && ascii(data, 0, 6) === 'Exif\0\0') {
      orientation ??= exifOrientation(data.subarray(6));
    } else if (marker === JPEG_APP0 || marker === JPEG_APP14 || (marker === JPEG_APP2 && ascii(data, 0, 12) === 'ICC_PROFILE\0')) {
      kept.push(segment);
      if (marker === JPEG_APP0 && kept.length === 2) insertAt = 2;
    } else if ((marker >= JPEG_APP0 && marker <= 0xef) || marker === JPEG_COM) {
      // other APPn blocks (XMP, IPTC, maker notes, multi-picture) and comments are dropped
    } else {
      kept.push(segment);
    }
    i = end;
  }
  if (!sawEnd) return null;
  if (orientation && orientation !== 1) kept.splice(insertAt, 0, orientationExif(orientation));
  return concat(kept);
}

/** The Orientation (0x0112) value from a TIFF-structured EXIF block, or null. */
function exifOrientation(tiff: Uint8Array): number | null {
  if (tiff.length < 8) return null;
  const order = ascii(tiff, 0, 2);
  if (order !== 'II' && order !== 'MM') return null;
  const le = order === 'II';
  const u16 = (at: number) => (at + 2 <= tiff.length ? (le ? tiff[at] | (tiff[at + 1] << 8) : (tiff[at] << 8) | tiff[at + 1]) : -1);
  const u32 = (at: number) => (at + 4 <= tiff.length ? (le ? (tiff[at] | (tiff[at + 1] << 8) | (tiff[at + 2] << 16) | (tiff[at + 3] << 24)) >>> 0 : ((tiff[at] << 24) | (tiff[at + 1] << 16) | (tiff[at + 2] << 8) | tiff[at + 3]) >>> 0) : -1);
  if (u16(2) !== 42) return null;
  const ifd = u32(4);
  const count = u16(ifd);
  if (ifd < 8 || count < 0) return null;
  for (let n = 0; n < count; n++) {
    const entry = ifd + 2 + n * 12;
    if (entry + 12 > tiff.length) return null;
    if (u16(entry) === 0x0112 && u16(entry + 2) === 3) {
      const value = u16(entry + 8);
      return value >= 1 && value <= 8 ? value : null;
    }
  }
  return null;
}

/** A minimal EXIF block holding only the orientation, so a portrait photo still displays upright. */
function orientationExif(orientation: number): Uint8Array {
  return Uint8Array.from([
    0xff, JPEG_APP1, 0x00, 34, // marker, then the length of everything after the marker (34 bytes)
    0x45, 0x78, 0x69, 0x66, 0x00, 0x00, // "Exif\0\0"
    0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08, // big-endian TIFF header, IFD0 at offset 8
    0x00, 0x01, // one entry
    0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01, 0x00, orientation, 0x00, 0x00, // Orientation, SHORT, count 1, value
    0x00, 0x00, 0x00, 0x00, // no next IFD
  ]);
}

// ---- PNG: 8-byte signature, then chunks of <4-byte length> <type> <data> <CRC>.

const PNG_DROPPED_CHUNKS = new Set(['eXIf', 'tEXt', 'zTXt', 'iTXt', 'tIME']);

function stripPng(b: Uint8Array): Uint8Array | null {
  if (sniffPictureType(b) !== 'image/png') return null;
  const kept: Uint8Array[] = [b.subarray(0, 8)];
  let i = 8;
  let sawEnd = false;
  while (i + 12 <= b.length) {
    const length = ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
    const type = ascii(b, i + 4, 4);
    const end = i + 12 + length;
    if (end > b.length) return null;
    if (!PNG_DROPPED_CHUNKS.has(type)) kept.push(b.subarray(i, end));
    i = end;
    if (type === 'IEND') { sawEnd = true; break; }
  }
  return sawEnd ? concat(kept) : null;
}

// ---- GIF: header, screen descriptor and colour table, then blocks: extensions
// (0x21, label, sub-blocks), images (0x2C) and the trailer (0x3B). Sub-blocks are
// a size byte and that many bytes, ending with a zero size.

// Application blocks kept: looping (NETSCAPE2.0, ANIMEXTS1.0) and colour profiles (ICCRGBG1012).
const GIF_KEPT_APPLICATIONS = new Set(['NETSCAPE2.0', 'ANIMEXTS1.0', 'ICCRGBG1012']);
const GIF_EXTENSION = 0x21, GIF_IMAGE = 0x2c, GIF_TRAILER = 0x3b, GIF_COMMENT = 0xfe, GIF_APPLICATION = 0xff;

function stripGif(b: Uint8Array): Uint8Array | null {
  if (sniffPictureType(b) !== 'image/gif' || b.length < 13) return null;
  const colourTable = (flags: number) => (flags & 0x80 ? 3 * 2 ** ((flags & 0x07) + 1) : 0);
  /** Just past the zero size that ends a run of sub-blocks starting at `at`, or -1. */
  const subBlocksEnd = (at: number) => {
    while (at < b.length) {
      if (b[at] === 0) return at + 1;
      at += 1 + b[at];
    }
    return -1;
  };
  let i = 13 + colourTable(b[10]);
  if (i > b.length) return null;
  const kept: Uint8Array[] = [b.subarray(0, i)];
  while (i < b.length) {
    const block = b[i];
    if (block === GIF_TRAILER) { kept.push(b.subarray(i, i + 1)); return concat(kept); } // anything after the end is dropped
    let end: number;
    if (block === GIF_IMAGE) {
      // 10-byte descriptor, its own colour table if any, the LZW code size, then the image data.
      if (i + 10 > b.length) return null;
      end = subBlocksEnd(i + 10 + colourTable(b[i + 9]) + 1);
      if (end < 0) return null;
      kept.push(b.subarray(i, end));
    } else if (block === GIF_EXTENSION && i + 1 < b.length) {
      const label = b[i + 1];
      end = subBlocksEnd(i + 2);
      if (end < 0) return null;
      const application = label === GIF_APPLICATION && b[i + 2] === 11 ? ascii(b, i + 3, 11) : null;
      // Comments and other application blocks (XMP among them) are dropped.
      const dropped = label === GIF_COMMENT || (label === GIF_APPLICATION && !GIF_KEPT_APPLICATIONS.has(application ?? ''));
      if (!dropped) kept.push(b.subarray(i, end));
    } else {
      return null;
    }
    i = end;
  }
  return null; // no trailer
}

// ---- WebP: RIFF container; metadata lives in EXIF and "XMP " chunks flagged in VP8X.

function stripWebp(b: Uint8Array): Uint8Array | null {
  if (sniffPictureType(b) !== 'image/webp') return null;
  const riffEnd = Math.min(b.length, 8 + (((b[4] | (b[5] << 8) | (b[6] << 16) | (b[7] << 24)) >>> 0)));
  const kept: Uint8Array[] = [];
  let i = 12;
  while (i + 8 <= riffEnd) {
    const fourcc = ascii(b, i, 4);
    const size = (b[i + 4] | (b[i + 5] << 8) | (b[i + 6] << 16) | (b[i + 7] << 24)) >>> 0;
    const end = i + 8 + size + (size % 2); // chunks are padded to an even length
    if (i + 8 + size > riffEnd) return null;
    const chunk = b.slice(i, Math.min(end, riffEnd));
    if (fourcc === 'VP8X' && chunk.length > 8) chunk[8] &= ~(0x08 | 0x04); // clear the EXIF and XMP flags
    if (fourcc !== 'EXIF' && fourcc !== 'XMP ') kept.push(chunk);
    i = end;
  }
  const body = concat(kept);
  const out = new Uint8Array(12 + body.length);
  out.set(b.subarray(0, 12));
  const riffSize = 4 + body.length; // "WEBP" plus the chunks
  out[4] = riffSize & 0xff; out[5] = (riffSize >>> 8) & 0xff; out[6] = (riffSize >>> 16) & 0xff; out[7] = (riffSize >>> 24) & 0xff;
  out.set(body, 12);
  return out;
}
