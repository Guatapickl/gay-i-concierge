/**
 * Ask the club's preview service about a link (browser side). Never throws and
 * never blocks posting: anything other than a preview resolves to null, and
 * the post shows its plain link.
 */
import { authHeader } from './firebase/authClient';
import type { LinkPreview } from './link-preview-types';

const asked = new Map<string, Promise<LinkPreview | null>>();

export function fetchLinkPreview(address: string): Promise<LinkPreview | null> {
  const key = address.trim();
  if (!key) return Promise.resolve(null);
  let pending = asked.get(key);
  if (!pending) {
    pending = (async () => {
      try {
        const headers = await authHeader();
        if (!headers.Authorization) return null;
        const res = await fetch(`/api/link-preview?url=${encodeURIComponent(key)}`, { headers, cache: 'no-store' });
        if (!res.ok) return null;
        const data = (await res.json()) as { preview?: LinkPreview | null };
        return data.preview ?? null;
      } catch {
        return null;
      }
    })();
    asked.set(key, pending);
    // Only answers are remembered; a link that failed is asked about again on the next view.
    pending.then(preview => { if (!preview) asked.delete(key); });
  }
  return pending;
}
