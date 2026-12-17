"use client";

import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent } from 'react';
import { Calendar, ImagePlus, Lightbulb, Link2, Loader2, Megaphone, PenLine, Pin, Presentation, Send, X } from 'lucide-react';
import { Alert } from '@/components/ui';
import { createPost, MAX_TOOLS_PER_POST, newPostId, normalizeTools } from '@/lib/posts';
import { safeHref } from '@/lib/post-format';
import { fetchLinkPreview } from '@/lib/link-preview-client';
import type { LinkPreview } from '@/lib/link-preview-types';
import { checkPicture, MAX_PICTURES_PER_POST, PICTURE_TYPES, sniffPictureType, type PictureType } from '@/lib/picture-files';
import { measurePicture, postImagePath, removePictures, uploadPostPictures } from '@/lib/post-pictures';
import type { Event, Post, PostKind } from '@/types/supabase';
import LinkPreviewCard from './LinkPreviewCard';

type Props = {
  userId: string;
  authorName?: string | null;
  isAdmin: boolean;
  upcomingEvents: Event[];
  knownTools?: string[];
  onPosted: (post: Post) => void;
};

type DraftPicture = { key: string; name: string; type: PictureType; bytes: Uint8Array; width: number | null; height: number | null; url: string };

const ACCEPT = Object.keys(PICTURE_TYPES).join(',');

const field = 'w-full rounded-lg border border-border bg-surface px-3.5 py-2.5 text-foreground placeholder:text-foreground-subtle transition-colors hover:border-foreground-subtle focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10 disabled:opacity-50';
const toggle = 'filter-chip disabled:opacity-50';

export default function PostComposer({ userId, authorName, isAdmin, upcomingEvents, knownTools = [], onPosted }: Props) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<PostKind>('link');
  const [link, setLink] = useState('');
  const [preview, setPreview] = useState<{ href: string; result: LinkPreview | null | 'loading' } | null>(null);
  // The title and whether the link's preview filled it (a preview may replace only its own title).
  const [titleField, setTitleField] = useState({ text: '', fromPreview: false });
  const title = titleField.text;
  const [body, setBody] = useState('');
  const [tools, setTools] = useState<string[]>([]);
  const [toolDraft, setToolDraft] = useState('');
  const [wantsAdvice, setWantsAdvice] = useState(false);
  const [canDemo, setCanDemo] = useState(false);
  const [eventId, setEventId] = useState('');
  const [isAnnouncement, setIsAnnouncement] = useState(false);
  const [isPinned, setIsPinned] = useState(false);
  const [pictures, setPictures] = useState<DraftPicture[]>([]);
  const [pictureProblems, setPictureProblems] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const firstField = useRef<HTMLInputElement>(null);
  // The link whose preview may still arrive and fill the title; null once the
  // link changes or the draft closes, so a late answer for an old link is dropped.
  const previewFor = useRef<string | null>(null);
  // Pictures change through setDraftPictures only, which keeps this copy current
  // between renders. With the count of files still being checked, it lets two
  // quick adds (a paste, then a drop) never pass MAX_PICTURES_PER_POST together.
  const picturesNow = useRef<DraftPicture[]>([]);
  const checking = useRef(0);
  // Counts drafts, so a picture check that ends after its draft closed adds nothing.
  const draftNumber = useRef(0);
  const pictureNumber = useRef(0);

  useEffect(() => {
    if (open) firstField.current?.focus();
  }, [open, mode]);

  const linkHref = mode === 'link' ? safeHref(link) : null;
  const allTools = normalizeTools(toolDraft.trim() ? [...tools, toolDraft] : tools);
  const canSubmit = !!title.trim() && (mode === 'link' ? !!linkHref : !!body.trim()) && !submitting;

  /** Drop the preview, and a title it filled, once they no longer match the link. */
  const forgetPreview = () => {
    previewFor.current = null;
    setPreview(null);
    setTitleField(current => (current.fromPreview ? { text: '', fromPreview: false } : current));
  };

  const askForPreview = (raw: string) => {
    const href = safeHref(raw);
    if (!href) { forgetPreview(); return; }
    if (previewFor.current === href) return;
    forgetPreview();
    previewFor.current = href;
    setPreview({ href, result: 'loading' });
    fetchLinkPreview(href).then(result => {
      if (previewFor.current !== href) return;
      setPreview({ href, result });
      const found = result?.title;
      if (found) setTitleField(current => (!current.text.trim() || current.fromPreview ? { text: found, fromPreview: true } : current));
    });
  };

  const changeLink = (value: string) => {
    setLink(value);
    if (previewFor.current && safeHref(value) !== previewFor.current) forgetPreview();
  };

  const setDraftPictures = (next: DraftPicture[]) => {
    picturesNow.current = next;
    setPictures(next);
  };

  const reset = () => {
    picturesNow.current.forEach(p => URL.revokeObjectURL(p.url));
    draftNumber.current += 1;
    previewFor.current = null;
    setLink(''); setPreview(null); setTitleField({ text: '', fromPreview: false }); setBody('');
    setTools([]); setToolDraft(''); setWantsAdvice(false); setCanDemo(false); setEventId('');
    setIsAnnouncement(false); setIsPinned(false); setDraftPictures([]); setPictureProblems([]);
    setError(null); setProgress(null); setOpen(false);
  };

  const addFiles = async (files: File[]) => {
    if (files.length === 0) return;
    const draft = draftNumber.current;
    // A fresh add clears earlier problems; adds that overlap report together.
    if (checking.current === 0) setPictureProblems([]);
    const report = (message: string) => {
      if (draft === draftNumber.current) setPictureProblems(current => (current.includes(message) ? current : [...current, message]));
    };
    for (const file of files) {
      if (picturesNow.current.length + checking.current >= MAX_PICTURES_PER_POST) {
        report(`A post can have up to ${MAX_PICTURES_PER_POST} pictures.`);
        break;
      }
      checking.current += 1;
      let picture: DraftPicture;
      try {
        // Look at the first bytes before reading a whole file that is not a picture at all.
        const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
        const check = sniffPictureType(head) ? checkPicture(file.name, new Uint8Array(await file.arrayBuffer())) : checkPicture(file.name, head);
        if (!check.ok) { report(check.message); continue; }
        const size = await measurePicture(check.type, check.bytes);
        picture = {
          key: `picture-${++pictureNumber.current}`,
          name: file.name,
          type: check.type,
          bytes: check.bytes,
          ...size,
          url: URL.createObjectURL(new Blob([check.bytes as BlobPart], { type: check.type })),
        };
      } catch {
        report(`“${file.name}” could not be read. Try choosing it again.`);
        continue;
      } finally {
        checking.current -= 1;
      }
      if (draft !== draftNumber.current) { URL.revokeObjectURL(picture.url); return; }
      setDraftPictures([...picturesNow.current, picture]);
    }
  };

  const removePicture = (key: string) => {
    const gone = picturesNow.current.find(p => p.key === key);
    if (gone) URL.revokeObjectURL(gone.url);
    setDraftPictures(picturesNow.current.filter(p => p.key !== key));
  };

  const commitTool = () => {
    if (!toolDraft.trim()) return;
    setTools(current => normalizeTools([...current, toolDraft]));
    setToolDraft('');
  };

  const submit = async () => {
    if (!canSubmit) return;
    setSubmitting(true);
    setError(null);
    const id = newPostId();
    let images: { name: string; width: number | null; height: number | null }[] = [];
    if (pictures.length) {
      try {
        setProgress(0);
        images = await uploadPostPictures(userId, id, pictures, setProgress);
      } catch (err) {
        console.error('Failed to upload pictures:', (err as Error).message);
        setSubmitting(false);
        setProgress(null);
        setError('Your pictures could not be uploaded. Check your connection and try again.');
        return;
      }
    }
    const post = await createPost({
      id,
      authorUserId: userId,
      title,
      body,
      kind: mode,
      linkUrl: linkHref,
      tools: allTools,
      wantsAdvice,
      canDemo,
      images,
      eventId: eventId || null,
      isAnnouncement: isAdmin && isAnnouncement,
      isPinned: isAdmin && isPinned,
    });
    setSubmitting(false);
    setProgress(null);
    if (!post) {
      await removePictures(images.map(image => postImagePath(userId, id, image.name)).filter((p): p is string => !!p));
      setError('Failed to post. Are you signed in?');
      return;
    }
    reset();
    onPosted(post);
  };

  const shortcut = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  };

  const onPaste = (e: ClipboardEvent<HTMLDivElement>) => {
    const files = Array.from(e.clipboardData?.files ?? []);
    if (files.length) {
      e.preventDefault();
      addFiles(files);
    }
  };
  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    const files = Array.from(e.dataTransfer?.files ?? []);
    if (files.length) {
      e.preventDefault();
      addFiles(files);
    }
  };

  const initial = (authorName?.trim()[0] || 'M').toUpperCase();

  if (!open) {
    return (
      <div className="card p-3 sm:p-4 flex items-center gap-3">
        <span aria-hidden="true" className="hidden sm:flex w-10 h-10 shrink-0 rounded-full bg-primary-subtle text-primary items-center justify-center font-semibold">{initial}</span>
        <button
          type="button"
          onClick={() => { setMode('link'); setOpen(true); }}
          className="flex-1 min-w-0 text-left rounded-lg border border-border bg-surface-elevated px-4 py-2.5 text-foreground-subtle hover:border-primary/40 hover:text-foreground-muted transition-colors"
        >
          Share something
        </button>
        <button type="button" onClick={() => { setMode('link'); setOpen(true); }} className="icon-button rounded-lg text-foreground-muted hover:text-primary hover:bg-surface-hover" aria-label="Share a link" title="Share a link">
          <Link2 className="w-5 h-5" />
        </button>
        <button type="button" onClick={() => { setMode('write'); setOpen(true); }} className="icon-button rounded-lg text-foreground-muted hover:text-primary hover:bg-surface-hover" aria-label="Write it here" title="Write it here">
          <PenLine className="w-5 h-5" />
        </button>
      </div>
    );
  }

  return (
    <div className="card p-4 sm:p-5 space-y-4 animate-fade-in" onPaste={onPaste} onDragOver={e => e.preventDefault()} onDrop={onDrop}>
      <div className="flex items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-border bg-surface-elevated p-1" role="group" aria-label="Kind of post">
          {([['link', 'Share a link', Link2], ['write', 'Write it here', PenLine]] as const).map(([value, label, Icon]) => (
            <button
              key={value}
              type="button"
              aria-pressed={mode === value}
              onClick={() => setMode(value)}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm transition-colors ${mode === value ? 'bg-primary text-background font-semibold' : 'text-foreground-muted hover:text-foreground'}`}
            >
              <Icon className="w-4 h-4" aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>
        <button type="button" onClick={reset} className="icon-button rounded-lg text-foreground-subtle hover:text-foreground hover:bg-surface-hover" aria-label="Close" disabled={submitting}>
          <X className="w-5 h-5" />
        </button>
      </div>

      {mode === 'link' && (
        <div className="space-y-3">
          <div className="relative">
            <Link2 className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-foreground-subtle" aria-hidden="true" />
            <input
              ref={firstField}
              type="url"
              inputMode="url"
              aria-label="Link"
              placeholder="Paste a link"
              value={link}
              disabled={submitting}
              onChange={e => changeLink(e.target.value)}
              onPaste={e => { const text = e.clipboardData.getData('text'); if (text) askForPreview(text); }}
              onBlur={() => askForPreview(link)}
              onKeyDown={e => { if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey) { e.preventDefault(); askForPreview(link); } else shortcut(e); }}
              className={`${field} pl-10 pr-10`}
            />
            {preview?.result === 'loading' && <Loader2 className="absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 animate-spin text-primary" aria-label="Loading preview" />}
          </div>
          {preview && linkHref === preview.href && (
            <LinkPreviewCard href={preview.href} preview={preview.result === 'loading' ? null : preview.result} />
          )}
        </div>
      )}

      <input
        ref={mode === 'write' ? firstField : undefined}
        aria-label="Post title"
        placeholder="Title"
        required
        value={title}
        disabled={submitting}
        onChange={e => setTitleField({ text: e.target.value, fromPreview: false })}
        onKeyDown={shortcut}
        className={`${field} text-base font-semibold`}
      />
      <textarea
        aria-label="Post text"
        placeholder={mode === 'link' ? 'Why it is worth a look' : 'Write it here'}
        value={body}
        disabled={submitting}
        onChange={e => setBody(e.target.value)}
        onKeyDown={shortcut}
        rows={mode === 'link' ? 2 : 6}
        className={`${field} resize-y leading-relaxed`}
      />

      {pictures.length > 0 && (
        <ul className="grid grid-cols-3 sm:grid-cols-5 gap-2" aria-label="Pictures">
          {pictures.map((picture, n) => (
            <li key={picture.key} className="relative aspect-square overflow-hidden rounded-lg border border-border bg-surface-elevated">
              {/* eslint-disable-next-line @next/next/no-img-element -- a local blob: preview of a checked picture */}
              <img src={picture.url} alt={`Picture ${n + 1}: ${picture.name}`} className="w-full h-full object-cover" />
              <button
                type="button"
                onClick={() => removePicture(picture.key)}
                disabled={submitting}
                aria-label={`Remove picture ${n + 1}`}
                className="absolute top-1 right-1 w-8 h-8 min-h-0 rounded-full bg-black/60 text-white flex items-center justify-center hover:bg-black/80"
              >
                <X className="w-4 h-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {pictureProblems.length > 0 && (
        <Alert variant="error" onClose={() => setPictureProblems([])}>
          <div className="space-y-1.5">{pictureProblems.map(problem => <p key={problem}>{problem}</p>)}</div>
        </Alert>
      )}

      <div className="tag-box flex flex-wrap items-center gap-2 rounded-lg border border-border bg-surface px-2.5 py-2 focus-within:border-primary">
        {tools.map(tool => (
          <span key={tool.toLowerCase()} className="badge badge-primary">
            {tool}
            <button type="button" onClick={() => setTools(current => current.filter(t => t !== tool))} aria-label={`Remove ${tool}`} className="-mr-1 min-h-0 rounded-full p-0.5 hover:text-foreground" disabled={submitting}>
              <X className="w-3 h-3" />
            </button>
          </span>
        ))}
        <input
          aria-label="Tools"
          list="composer-known-tools"
          placeholder={tools.length ? '' : 'Tools used'}
          value={toolDraft}
          disabled={submitting || tools.length >= MAX_TOOLS_PER_POST}
          onChange={e => {
            const value = e.target.value;
            if (value.endsWith(',')) { setTools(current => normalizeTools([...current, value.slice(0, -1)])); setToolDraft(''); }
            else setToolDraft(value);
          }}
          onBlur={commitTool}
          onKeyDown={e => {
            if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey) { e.preventDefault(); commitTool(); }
            else if (e.key === 'Backspace' && !toolDraft && tools.length) setTools(current => current.slice(0, -1));
            else shortcut(e);
          }}
          className="min-w-[8rem] flex-1 bg-transparent border-0 px-1 py-1 text-sm text-foreground placeholder:text-foreground-subtle focus:outline-none"
        />
        <datalist id="composer-known-tools">
          {knownTools.filter(t => !tools.some(x => x.toLowerCase() === t.toLowerCase())).map(t => <option key={t} value={t} />)}
        </datalist>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input ref={fileInput} type="file" accept={ACCEPT} multiple hidden onChange={e => { addFiles(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
        <button type="button" className={toggle} onClick={() => fileInput.current?.click()} disabled={submitting || pictures.length >= MAX_PICTURES_PER_POST}>
          <ImagePlus className="w-4 h-4" aria-hidden="true" /> Photos
        </button>
        <button type="button" className={toggle} aria-pressed={wantsAdvice} onClick={() => setWantsAdvice(v => !v)} disabled={submitting}>
          <Lightbulb className="w-4 h-4" aria-hidden="true" /> I&apos;d like advice
        </button>
        <button type="button" className={toggle} aria-pressed={canDemo} onClick={() => setCanDemo(v => !v)} disabled={submitting}>
          <Presentation className="w-4 h-4" aria-hidden="true" /> I could demo this
        </button>
        {upcomingEvents.length > 0 && (
          <label className={`${toggle} relative pr-3 ${eventId ? 'is-on' : ''}`}>
            <Calendar className="w-4 h-4" aria-hidden="true" />
            <select
              aria-label="Linked event"
              value={eventId}
              disabled={submitting}
              onChange={e => setEventId(e.target.value)}
              className="max-w-[12rem] min-h-0 bg-transparent border-0 p-0 text-inherit focus:outline-none cursor-pointer"
            >
              <option value="">No event</option>
              {upcomingEvents.map(ev => (
                <option key={ev.id} value={ev.id}>
                  {ev.title} · {new Date(ev.event_datetime).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                </option>
              ))}
            </select>
          </label>
        )}
        {isAdmin && (
          <>
            <button type="button" className={toggle} aria-pressed={isAnnouncement} onClick={() => setIsAnnouncement(v => !v)} disabled={submitting}>
              <Megaphone className="w-4 h-4" aria-hidden="true" /> Announcement
            </button>
            <button type="button" className={toggle} aria-pressed={isPinned} onClick={() => setIsPinned(v => !v)} disabled={submitting}>
              <Pin className="w-4 h-4" aria-hidden="true" /> Pin to top
            </button>
          </>
        )}
      </div>

      {progress !== null && (
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-elevated" role="progressbar" aria-label="Uploading pictures" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
          <div className="h-full bg-primary transition-[width] duration-200" style={{ width: `${Math.round(progress * 100)}%` }} />
        </div>
      )}

      {error && <Alert variant="error" onClose={() => setError(null)}>{error}</Alert>}

      <div className="flex items-center justify-end gap-2 border-t border-border pt-4">
        <button type="button" onClick={reset} disabled={submitting} className="btn-secondary">Cancel</button>
        <button type="button" onClick={submit} disabled={!canSubmit} className="btn-brand disabled:opacity-50" title="Post (Ctrl+Enter)">
          {submitting ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Send className="w-4 h-4" aria-hidden="true" />}
          {submitting ? 'Posting…' : 'Post'}
        </button>
      </div>
    </div>
  );
}
