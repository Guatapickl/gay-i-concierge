/**
 * Photos and screenshots on Show and tell posts, browser side.
 *
 * Files live at post-images/{author uid}/{post id}/{n}, n from 1 to
 * MAX_PICTURES_PER_POST (lib/picture-files pictureFileName: one file per
 * number, whatever its format). storage.rules lets only the author add files
 * there, only JPEG, PNG, GIF or WebP up to MAX_PICTURE_BYTES, never
 * overwriting one in place; the author or an organizer may remove them, and
 * only signed-in members may read. A post stores just the file names, so its
 * pictures always come from its own author's folder.
 *
 * Pictures are shown from blob: URLs made from bytes read through the SDK, so
 * the read rule applies every time, and the bytes are checked again here: a
 * file that is not a picture is never shown, and the blob is typed by what
 * its bytes are, never by what the upload claimed.
 */
import { deleteObject, getBlob, ref, uploadBytesResumable } from 'firebase/storage';
import { clientStorage } from './firebase/client';
import { isPictureFileName, pictureFileName, sniffPictureType, type PictureType } from './picture-files';
import type { PostImage } from '@/types/supabase';

export type ReadyPicture = { type: PictureType; bytes: Uint8Array; width: number | null; height: number | null };

export function postImagePath(authorId: string, postId: string, name: string): string | null {
  if (!isPictureFileName(name) || !authorId || !postId || authorId.includes('/') || postId.includes('/')) return null;
  return `post-images/${authorId}/${postId}/${name}`;
}

/** Width and height of a checked picture, or nulls when the browser cannot decode it. */
export async function measurePicture(type: PictureType, bytes: Uint8Array): Promise<{ width: number | null; height: number | null }> {
  try {
    const bitmap = await createImageBitmap(new Blob([bytes as BlobPart], { type }));
    const size = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
    return size;
  } catch {
    return { width: null, height: null };
  }
}

/**
 * Upload a post's pictures, reporting overall progress from 0 to 1.
 * On any failure the files already sent are removed and the error is thrown.
 */
export async function uploadPostPictures(
  authorId: string,
  postId: string,
  pictures: ReadyPicture[],
  onProgress?: (fraction: number) => void,
): Promise<PostImage[]> {
  const total = pictures.reduce((n, p) => n + p.bytes.length, 0) || 1;
  const sent = new Array<number>(pictures.length).fill(0);
  const done: string[] = [];
  try {
    const images: PostImage[] = [];
    for (const [index, picture] of pictures.entries()) {
      const name = pictureFileName(index);
      const path = postImagePath(authorId, postId, name);
      if (!path) throw new Error('Invalid picture name');
      const task = uploadBytesResumable(ref(clientStorage(), path), picture.bytes, { contentType: picture.type });
      await new Promise<void>((resolve, reject) => {
        task.on('state_changed', snap => {
          sent[index] = snap.bytesTransferred;
          onProgress?.(sent.reduce((a, b) => a + b, 0) / total);
        }, reject, () => resolve());
      });
      done.push(path);
      images.push({ name, width: picture.width, height: picture.height });
    }
    onProgress?.(1);
    return images;
  } catch (err) {
    await removePictures(done);
    throw err;
  }
}

/**
 * Remove pictures by path. Best effort: a file that is already gone is not an
 * error, and any other failure is logged and leaves the file in place.
 */
export async function removePictures(paths: string[]): Promise<void> {
  await Promise.all(paths.map(path => deleteObject(ref(clientStorage(), path)).catch((err: { code?: string }) => {
    if (err?.code !== 'storage/object-not-found') console.error('Failed to remove picture:', err?.code ?? String(err));
  })));
}

const shown = new Map<string, Promise<string | null>>();

/** A blob: URL for a stored picture, or null when it cannot be read or is not a picture. */
export function pictureUrl(path: string): Promise<string | null> {
  let pending = shown.get(path);
  if (!pending) {
    pending = (async () => {
      try {
        const blob = await getBlob(ref(clientStorage(), path));
        const bytes = new Uint8Array(await blob.arrayBuffer());
        const type = sniffPictureType(bytes);
        if (!type) return null;
        return URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
      } catch {
        return null;
      }
    })();
    shown.set(path, pending);
    pending.then(url => { if (!url) shown.delete(path); });
  }
  return pending;
}
