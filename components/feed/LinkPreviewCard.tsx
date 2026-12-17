"use client";

import { useEffect, useState } from 'react';
import { ArrowUpRight, Globe } from 'lucide-react';
import { fetchLinkPreview } from '@/lib/link-preview-client';
import { hasPreviewContent, type LinkPreview } from '@/lib/link-preview-types';
import { StoredPicture } from './PostPictures';
import { MEMBER_LINK_REL } from './RichText';

/** "github.com" and "/owner/repo" for showing where a link goes. */
export function addressParts(href: string): { host: string; rest: string } {
  try {
    const url = new URL(href);
    const rest = `${url.pathname === '/' ? '' : url.pathname}${url.search}`;
    return { host: url.hostname.replace(/^www\./, ''), rest };
  } catch {
    return { host: href, rest: '' };
  }
}

/**
 * Where a link goes, as a card. Shows the plain link at once and upgrades to
 * the page's title, description, site name and picture if the preview service
 * finds them. Pass `preview` to show a known result instead of asking.
 */
export default function LinkPreviewCard({ href, preview: known }: { href: string; preview?: LinkPreview | null }) {
  const [fetched, setFetched] = useState<{ href: string; preview: LinkPreview | null } | null>(null);
  useEffect(() => {
    if (known !== undefined) return undefined;
    let live = true;
    fetchLinkPreview(href).then(preview => { if (live) setFetched({ href, preview }); });
    return () => { live = false; };
  }, [href, known]);

  const preview = known !== undefined ? known : fetched?.href === href ? fetched.preview : null;
  const { host, rest } = addressParts(href);

  if (!hasPreviewContent(preview)) {
    return (
      <a
        href={href}
        target="_blank"
        rel={MEMBER_LINK_REL}
        className="group inline-flex max-w-full items-center gap-2 rounded-lg border border-border bg-surface-elevated px-3 py-2 text-sm hover:border-primary/40 transition-colors"
        data-link-preview="plain"
      >
        <Globe className="w-4 h-4 shrink-0 text-primary" aria-hidden="true" />
        <span className="min-w-0 truncate">
          <span className="font-medium text-foreground">{host}</span>
          <span className="text-foreground-subtle">{rest}</span>
        </span>
        <ArrowUpRight className="w-3.5 h-3.5 shrink-0 text-foreground-subtle group-hover:text-primary transition-colors" aria-hidden="true" />
      </a>
    );
  }

  const site = preview.siteName && preview.siteName.toLowerCase() !== host.toLowerCase() ? preview.siteName : null;
  return (
    <a
      href={href}
      target="_blank"
      rel={MEMBER_LINK_REL}
      className="group block overflow-hidden rounded-xl border border-border bg-surface-elevated hover:border-primary/40 transition-colors sm:flex animate-fade-in"
      data-link-preview="card"
    >
      {preview.imagePath && (
        <StoredPicture
          path={preview.imagePath}
          alt={preview.imageAlt || ''}
          className="aspect-video w-full sm:aspect-auto sm:w-52 sm:min-h-[8.5rem] sm:shrink-0 sm:border-r border-b sm:border-b-0 border-border"
        />
      )}
      <span className="flex min-w-0 flex-1 flex-col gap-1 p-4">
        {preview.title && <span className="font-semibold leading-snug text-foreground line-clamp-2 group-hover:text-primary transition-colors">{preview.title}</span>}
        {preview.description && <span className="text-sm leading-relaxed text-foreground-muted line-clamp-2">{preview.description}</span>}
        <span className="mt-auto flex min-w-0 items-center gap-1.5 pt-1 font-mono text-[11px] text-foreground-subtle">
          <Globe className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">{site ? `${site} · ${host}` : host}</span>
          <ArrowUpRight className="ml-auto w-3.5 h-3.5 shrink-0 group-hover:text-primary transition-colors" aria-hidden="true" />
        </span>
      </span>
    </a>
  );
}
