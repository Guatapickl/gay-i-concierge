/**
 * Link previews for Show and tell (server only).
 *
 * A signed-in member's browser asks /api/link-preview about an address. This
 * module opens it through lib/link-safety (public addresses only, every
 * redirect checked again, nothing that identifies the member is sent), reads
 * the page's head for its title, description, site name and picture, keeps a
 * checked copy of the picture in the club's Storage bucket, and remembers the
 * result in link_previews/{sha256 of the address}, so a page is opened once
 * however many members see the post.
 *
 * Everything taken from the page is untrusted. Text comes back as plain text
 * with control and direction characters removed (lib/link-preview-parse). The
 * picture is kept only when its bytes really are a JPEG, PNG, GIF or WebP no
 * larger than a member's own photo may be (lib/picture-files), with its
 * metadata removed, and members' browsers load the club's copy, never the
 * other site.
 */
import { createHash } from 'node:crypto';
import { Timestamp } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { adminApp, adminDb } from './firebase/admin';
import { storageBucketName } from './firebase/bucket';
import { LinkRefused, parsePublicUrl, readUpTo, safeFetch, type Resolver, type Transport } from './link-safety';
import { decodeHtml, parsePageMetadata } from './link-preview-parse';
import { MAX_PICTURE_BYTES, PICTURE_TYPES, sniffPictureType, stripPictureMetadata, type PictureType } from './picture-files';
import type { LinkPreview } from './link-preview-types';

// Robert, build 5 review c99b12d4-7d72-4c13-8b65-593660c8c0b4
// (preview-time-limit, 2026-12-18 UTC): "timeout 15 seconds".
// One deadline covers the cache, every redirect, the page and its picture.
const PREVIEW_TIMEOUT_MS = 15_000;

// How much of a page is read while looking for the end of its <head>.
// Physical resource: apphosting.yaml gives an instance 512 MiB and up to 80
// requests at once, 6.4 MiB each; a page is held as its bytes plus a decoded
// string of up to two bytes per character (three times its size), so
// 6.4 / 3 = 2.1 MiB, rounded down to 2 MiB.
export const PREVIEW_READ_LIMIT_BYTES = 2 * 1024 * 1024;

/** One link_previews document. Only results that will not change on a retry are stored. */
export type CachedPreview = {
  status: 'ok' | 'none';
  url: string;
  title: string | null;
  description: string | null;
  site_name: string | null;
  image_path: string | null;
  image_alt: string | null;
};

/** Where previews and their pictures are kept. Firestore and Storage in the app; memory in tests. */
export type PreviewStore = {
  read(key: string): Promise<CachedPreview | null>;
  write(key: string, value: CachedPreview): Promise<void>;
  savePicture(path: string, bytes: Uint8Array, type: PictureType): Promise<void>;
};

export type PreviewDeps = {
  signal?: AbortSignal;
  resolve?: Resolver;
  transport?: Transport;
  store?: PreviewStore;
};

export function previewKey(url: URL): string {
  return createHash('sha256').update(url.href).digest('hex');
}

function toPreview(row: CachedPreview): LinkPreview | null {
  if (row.status !== 'ok') return null;
  return {
    url: row.url,
    title: row.title,
    description: row.description,
    siteName: row.site_name,
    imagePath: row.image_path,
    imageAlt: row.image_alt,
  };
}

const isHtml = (contentType: string | undefined) => {
  const type = (contentType || '').split(';')[0].trim().toLowerCase();
  return type === 'text/html' || type === 'application/xhtml+xml';
};

type PictureOutcome =
  | { kind: 'saved'; path: string }
  | { kind: 'unusable' } // refused address, not a picture, too large, or gone: the same next time
  | { kind: 'failed' }; // a network or storage problem that may pass

async function keepPicture(imageUrl: string, key: string, deps: PreviewDeps, store: PreviewStore): Promise<PictureOutcome> {
  let response;
  try {
    response = await safeFetch(imageUrl, deps);
  } catch (err) {
    if (deps.signal?.aborted) throw err;
    return err instanceof LinkRefused ? { kind: 'unusable' } : { kind: 'failed' };
  }
  if (response.status < 200 || response.status > 299) {
    response.body.destroy();
    return response.status >= 400 && response.status < 500 ? { kind: 'unusable' } : { kind: 'failed' };
  }
  let read;
  try {
    read = await readUpTo(response.body, MAX_PICTURE_BYTES);
  } catch (err) {
    if (deps.signal?.aborted) throw err;
    return { kind: 'failed' };
  }
  deps.signal?.throwIfAborted();
  if (read.truncated) return { kind: 'unusable' };
  const type = sniffPictureType(read.bytes);
  const cleaned = type ? stripPictureMetadata(type, read.bytes) : null;
  if (!type || !cleaned) return { kind: 'unusable' };
  const path = `link-previews/${key}.${PICTURE_TYPES[type]}`;
  try {
    await store.savePicture(path, cleaned, type);
  } catch (err) {
    console.error('link preview picture not stored:', (err as Error).message);
    return { kind: 'failed' };
  }
  return { kind: 'saved', path };
}

/**
 * The preview for an address, or null when the page offers nothing to show
 * or cannot be reached. Throws LinkRefused for addresses the guard will not
 * open (including through a redirect); nothing is sent to those.
 */
export async function getLinkPreview(input: string, deps: PreviewDeps = {}): Promise<LinkPreview | null> {
  if (deps.signal?.aborted) return null;
  const controller = new AbortController();
  const stop = () => controller.abort();
  const { signal } = controller;
  const timer = setTimeout(stop, PREVIEW_TIMEOUT_MS);
  deps.signal?.addEventListener('abort', stop, { once: true });
  try {
    // DNS and the Firebase SDK may finish after cancellation. Stop waiting
    // immediately and check the signal before starting any further work.
    const cancelled = new Promise<null>(done => {
      signal.addEventListener('abort', () => done(null), { once: true });
    });
    return await Promise.race([cancelled, loadPreview(input, { ...deps, signal })]);
  } finally {
    clearTimeout(timer);
    deps.signal?.removeEventListener('abort', stop);
  }
}

async function loadPreview(input: string, deps: PreviewDeps & { signal: AbortSignal }): Promise<LinkPreview | null> {
  const url = parsePublicUrl(input);
  const key = previewKey(url);
  const store = deps.store ?? firebasePreviewStore();
  const cached = await store.read(key).catch(err => {
    console.error('link preview cache not read:', (err as Error).message);
    return null;
  });
  deps.signal.throwIfAborted();
  if (cached) return toPreview({ ...cached, url: url.href });

  const page = await safeFetch(url, deps);
  if (page.status < 200 || page.status > 299) {
    // Not stored: a page that is down or refusing now may answer later.
    page.body.destroy();
    return null;
  }
  const remember = async (row: CachedPreview) => {
    deps.signal.throwIfAborted();
    await store.write(key, row).catch(err => console.error('link preview cache not written:', (err as Error).message));
    return toPreview(row);
  };
  const empty: CachedPreview = { status: 'none', url: url.href, title: null, description: null, site_name: null, image_path: null, image_alt: null };
  if (!isHtml(page.headers['content-type'])) {
    page.body.destroy();
    return remember(empty);
  }
  const { bytes } = await readUpTo(page.body, PREVIEW_READ_LIMIT_BYTES, '</head');
  deps.signal.throwIfAborted();
  const meta = parsePageMetadata(decodeHtml(bytes, page.headers['content-type']), page.url);

  let imagePath: string | null = null;
  let settled = true;
  if (meta.imageUrl) {
    const picture = await keepPicture(meta.imageUrl, key, deps, store);
    if (picture.kind === 'saved') imagePath = picture.path;
    if (picture.kind === 'failed') settled = false;
  }
  const row: CachedPreview = {
    status: meta.title || meta.description || imagePath ? 'ok' : 'none',
    url: url.href,
    title: meta.title,
    description: meta.description,
    site_name: meta.siteName,
    image_path: imagePath,
    image_alt: imagePath ? meta.imageAlt : null,
  };
  if (!settled) return toPreview(row); // shown now, fetched again next time so the picture can follow
  return remember(row);
}

const STRING_OR_NULL = (v: unknown): string | null => (typeof v === 'string' ? v : null);

/** link_previews in Firestore and link-previews/ in Storage, through the Admin SDK (clients have no access to either write). */
export function firebasePreviewStore(): PreviewStore {
  const docs = () => adminDb().collection('link_previews');
  return {
    async read(key) {
      const snap = await docs().doc(key).get();
      if (!snap.exists) return null;
      const d = snap.data() ?? {};
      if (d.status !== 'ok' && d.status !== 'none') return null;
      return {
        status: d.status,
        url: STRING_OR_NULL(d.url) ?? '',
        title: STRING_OR_NULL(d.title),
        description: STRING_OR_NULL(d.description),
        site_name: STRING_OR_NULL(d.site_name),
        image_path: STRING_OR_NULL(d.image_path),
        image_alt: STRING_OR_NULL(d.image_alt),
      };
    },
    async write(key, value) {
      await docs().doc(key).set({ ...value, created_at: Timestamp.now() });
    },
    async savePicture(path, bytes, type) {
      await getStorage(adminApp()).bucket(storageBucketName()).file(path).save(Buffer.from(bytes), {
        resumable: false,
        contentType: type,
      });
    },
  };
}
