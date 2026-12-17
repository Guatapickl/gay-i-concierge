"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, ImageOff, X } from 'lucide-react';
import { pictureUrl } from '@/lib/post-pictures';

/** Load a stored picture once it scrolls into view: null while waiting, false when it cannot be shown. */
export function useStoredPicture(path: string | null, eager = false) {
  const ref = useRef<HTMLSpanElement | null>(null);
  const [seen, setSeen] = useState(false);
  const [loaded, setLoaded] = useState<{ path: string; url: string | false } | null>(null);
  // Without IntersectionObserver there is no way to wait, so load straight away.
  const shown = eager || seen || typeof IntersectionObserver === 'undefined';

  useEffect(() => {
    const node = ref.current;
    if (shown || !node) return undefined;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(e => e.isIntersecting)) { setSeen(true); observer.disconnect(); }
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [shown]);

  useEffect(() => {
    if (!shown || !path) return undefined;
    let live = true;
    pictureUrl(path).then(found => { if (live) setLoaded({ path, url: found ?? false }); });
    return () => { live = false; };
  }, [shown, path]);

  return { ref, url: loaded && loaded.path === path ? loaded.url : null };
}

export function StoredPicture({ path, alt, className = '', style, fit = 'cover', eager = false }: {
  path: string;
  alt: string;
  className?: string;
  style?: CSSProperties;
  fit?: 'cover' | 'contain';
  eager?: boolean;
}) {
  const { ref, url } = useStoredPicture(path, eager);
  return (
    <span ref={ref} style={style} className={`relative block overflow-hidden bg-surface-elevated ${className}`}>
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element -- a blob: URL made from checked bytes; next/image cannot load it
        <img src={url} alt={alt} draggable={false} className={`absolute inset-0 w-full h-full animate-fade-in ${fit === 'contain' ? 'object-contain' : 'object-cover'}`} />
      ) : url === false ? (
        <span className="absolute inset-0 flex items-center justify-center text-foreground-faint" {...(alt ? { role: 'img', 'aria-label': alt } : { 'aria-hidden': true })}>
          <ImageOff className="w-5 h-5" aria-hidden="true" />
        </span>
      ) : (
        <span className="absolute inset-0 picture-loading" aria-hidden="true" />
      )}
    </span>
  );
}

export type GalleryPicture = { path: string; width: number | null; height: number | null };

/** A post's photos and screenshots: one wide picture or a grid; any of them opens full screen. */
export default function PostPictures({ pictures, title }: { pictures: GalleryPicture[]; title: string }) {
  const [open, setOpen] = useState<number | null>(null);
  const close = useCallback(() => setOpen(null), []);
  if (pictures.length === 0) return null;
  const label = (n: number) => (pictures.length === 1 ? `Picture from ${title}` : `Picture ${n + 1} of ${pictures.length} from ${title}`);
  const single = pictures.length === 1 ? pictures[0] : null;

  return (
    <>
      {single ? (
        <button
          type="button"
          onClick={() => setOpen(0)}
          className="block w-full rounded-xl overflow-hidden border border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          aria-label={`Open ${label(0).toLowerCase()}`}
        >
          <StoredPicture
            path={single.path}
            alt={label(0)}
            fit="contain"
            className={`w-full max-h-[32rem] ${single.width && single.height ? '' : 'aspect-video'}`}
            style={single.width && single.height ? { aspectRatio: `${single.width} / ${single.height}` } : undefined}
          />
        </button>
      ) : (
        <div className={`grid gap-1.5 rounded-xl overflow-hidden ${pictures.length % 2 === 0 ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-3'}`}>
          {pictures.map((picture, n) => (
            <button
              key={picture.path}
              type="button"
              onClick={() => setOpen(n)}
              className="block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
              aria-label={`Open ${label(n).toLowerCase()}`}
            >
              <StoredPicture path={picture.path} alt={label(n)} className="aspect-square w-full" />
            </button>
          ))}
        </div>
      )}
      {open !== null && createPortal(<Lightbox pictures={pictures} start={open} label={label} onClose={close} />, document.body)}
    </>
  );
}

function Lightbox({ pictures, start, label, onClose }: { pictures: GalleryPicture[]; start: number; label: (n: number) => string; onClose: () => void }) {
  const [index, setIndex] = useState(start);
  const closeRef = useRef<HTMLButtonElement>(null);
  const many = pictures.length > 1;
  const step = useCallback((by: number) => setIndex(i => (i + by + pictures.length) % pictures.length), [pictures.length]);
  const { url } = useStoredPicture(pictures[index].path, true);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft' && many) step(-1);
      else if (e.key === 'ArrowRight' && many) step(1);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      previous?.focus?.();
    };
  }, [many, onClose, step]);

  // Keep Tab on the viewer's own buttons while it is open.
  const trapTab = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Tab') return;
    const buttons = Array.from(e.currentTarget.querySelectorAll('button'));
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = buttons[(at + (e.shiftKey ? -1 : 1) + buttons.length) % buttons.length];
    if (next) { e.preventDefault(); next.focus(); }
  };

  const control = 'absolute w-11 h-11 rounded-full bg-white/10 text-white hover:bg-white/20 flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white';
  return (
    <div className="fixed inset-0 z-[90] bg-black/90 backdrop-blur-sm flex items-center justify-center animate-fade-in" role="dialog" aria-modal="true" aria-label={label(index)} onClick={onClose} onKeyDown={trapTab}>
      <div className="relative flex items-center justify-center" onClick={e => e.stopPropagation()}>
        {url ? (
          // eslint-disable-next-line @next/next/no-img-element -- a blob: URL made from checked bytes
          <img src={url} alt={label(index)} className="max-w-[94vw] max-h-[86vh] object-contain rounded-lg shadow-2xl" />
        ) : url === false ? (
          <ImageOff className="w-8 h-8 text-white/60" role="img" aria-label={label(index)} />
        ) : (
          <span className="block w-16 h-16 rounded-full picture-loading" aria-hidden="true" />
        )}
      </div>
      <button ref={closeRef} type="button" onClick={onClose} aria-label="Close" className={`${control} top-4 right-4`}>
        <X className="w-5 h-5" />
      </button>
      {many && (
        <>
          <button type="button" onClick={e => { e.stopPropagation(); step(-1); }} aria-label="Previous picture" className={`${control} left-3 top-1/2 -translate-y-1/2`}>
            <ChevronLeft className="w-6 h-6" />
          </button>
          <button type="button" onClick={e => { e.stopPropagation(); step(1); }} aria-label="Next picture" className={`${control} right-3 top-1/2 -translate-y-1/2`}>
            <ChevronRight className="w-6 h-6" />
          </button>
          <span className="absolute bottom-5 left-1/2 -translate-x-1/2 font-mono text-xs text-white/70">{index + 1} / {pictures.length}</span>
        </>
      )}
    </div>
  );
}
