"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import Link from 'next/link';
import { Calendar, Check, Lightbulb, Link2, Megaphone, MessageSquare, Pin, PinOff, Presentation, Smile, Trash2 } from 'lucide-react';
import type { FeedPost, PostComment } from '@/types/supabase';
import { createComment, deletePost, getComments, setPostPinned, toggleReaction } from '@/lib/posts';
import { linksInBody, safeHref } from '@/lib/post-format';
import { postImagePath } from '@/lib/post-pictures';
import { memberDisplayName } from '@/lib/memberName';
import { relativeTime } from '@/lib/news';
import { Alert } from '@/components/ui';
import RichText from './RichText';
import LinkPreviewCard from './LinkPreviewCard';
import PostPictures from './PostPictures';

const QUICK_REACTIONS = [
  ['👍', 'thumbs up'],
  ['🎉', 'party'],
  ['🔥', 'fire'],
  ['❤️', 'heart'],
  ['🤖', 'robot'],
  ['🧠', 'brain'],
] as const;

type Props = {
  post: FeedPost;
  currentUserId: string;
  isAdmin: boolean;
  onChanged: () => void;
  /** Posted since the member's last visit, by someone else. */
  isNew?: boolean;
  /** Someone else replied since the member's last visit. */
  hasNewReplies?: boolean;
  /** Tool chips filter the stream when given; otherwise they link to it. */
  onToolSelect?: (tool: string) => void;
  /** The post's own page: its title is the page heading and the comments start open. */
  standalone?: boolean;
  /** The title's heading level in a list of posts: h2 in the stream, h3 under a section heading. */
  heading?: 'h2' | 'h3';
};

type CommentRow = PostComment & { author_name: string | null };

function Avatar({ id, name, size = 'md' }: { id: string; name: string; size?: 'sm' | 'md' }) {
  const box = size === 'sm' ? 'w-7 h-7 text-xs' : 'w-9 h-9 text-sm';
  return (
    <Link href={`/community/${encodeURIComponent(id)}`} tabIndex={-1} aria-hidden="true" className={`${box} shrink-0 rounded-full bg-primary-subtle text-primary flex items-center justify-center font-semibold`}>
      {(name.trim()[0] || 'M').toUpperCase()}
    </Link>
  );
}

function When({ iso }: { iso: string }) {
  const full = new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  return <time dateTime={iso} title={full}>{relativeTime(iso)}</time>;
}

export default function PostCard({ post, currentUserId, isAdmin, onChanged, isNew, hasNewReplies, onToolSelect, standalone = false, heading = 'h2' }: Props) {
  const [showComments, setShowComments] = useState(false);
  const [comments, setComments] = useState<CommentRow[]>([]);
  const [commentCount, setCommentCount] = useState(post.comment_count);
  const [commentBody, setCommentBody] = useState('');
  const [loadingComments, setLoadingComments] = useState(false);
  const [sendingComment, setSendingComment] = useState(false);
  const [commentError, setCommentError] = useState<string | null>(null);
  const [showReactionPicker, setShowReactionPicker] = useState(false);
  const [reactions, setReactions] = useState(post.reactions);
  const [copied, setCopied] = useState(false);
  const [repliesSeen, setRepliesSeen] = useState(false);
  const picker = useRef<HTMLDivElement>(null);

  const isAuthor = post.author_user_id === currentUserId;
  const canDelete = isAuthor || isAdmin;
  const title = post.title?.trim();
  const author = memberDisplayName(post.author_name);
  const body = post.body?.trim() ? <RichText text={post.body} /> : null;
  // A stored address is used only if it is a web address, whatever wrote it.
  const linkHref = (post.kind === 'link' && post.link_url ? safeHref(post.link_url) : null) ?? linksInBody(post.body)[0] ?? null;
  const pictures = (post.images ?? []).flatMap(image => {
    const path = postImagePath(post.author_user_id, post.id, image.name);
    return path ? [{ path, width: image.width, height: image.height }] : [];
  });
  const tools = post.tools ?? [];
  const Heading = standalone ? 'h1' : heading;

  const loadComments = async () => {
    setRepliesSeen(true);
    setLoadingComments(true);
    const data = await getComments(post.id);
    setComments(data);
    setCommentCount(data.length);
    setLoadingComments(false);
  };

  useEffect(() => {
    if (standalone) {
      setShowComments(true);
      loadComments();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the card first opens
  }, [standalone]);

  useEffect(() => {
    if (!showReactionPicker) return undefined;
    const close = (e: MouseEvent) => { if (picker.current && !picker.current.contains(e.target as Node)) setShowReactionPicker(false); };
    const escape = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') setShowReactionPicker(false); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', escape); };
  }, [showReactionPicker]);

  const toggleComments = async () => {
    if (showComments) { setShowComments(false); return; }
    setShowComments(true);
    await loadComments();
  };

  const submitComment = async () => {
    if (!commentBody.trim() || sendingComment) return;
    setSendingComment(true);
    setCommentError(null);
    const comment = await createComment({ postId: post.id, authorUserId: currentUserId, body: commentBody });
    setSendingComment(false);
    if (!comment) { setCommentError('Your comment was not saved. Try again.'); return; }
    setCommentBody('');
    await loadComments();
  };

  const commentShortcut = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submitComment();
    }
  };

  const react = async (emoji: string) => {
    setShowReactionPicker(false);
    const existing = reactions.find(r => r.emoji === emoji);
    const next = existing?.mine
      ? reactions.map(r => (r.emoji === emoji ? { ...r, count: r.count - 1, mine: false } : r)).filter(r => r.count > 0)
      : existing
        ? reactions.map(r => (r.emoji === emoji ? { ...r, count: r.count + 1, mine: true } : r))
        : [...reactions, { emoji, count: 1, mine: true }];
    setReactions(next);
    const ok = await toggleReaction({ postId: post.id, userId: currentUserId, emoji });
    if (!ok) setReactions(reactions);
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/show-and-tell/${encodeURIComponent(post.id)}`);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  const badges = (
    <>
      {isNew && <span className="badge badge-primary whitespace-nowrap"><span className="status-dot" aria-hidden="true" />New</span>}
      {post.is_announcement && <span className="badge badge-primary whitespace-nowrap"><Megaphone className="w-3 h-3" aria-hidden="true" />Announcement</span>}
      {post.is_pinned && <span className="badge whitespace-nowrap"><Pin className="w-3 h-3" aria-hidden="true" />Pinned</span>}
      {post.wants_advice && <span className="badge badge-primary whitespace-nowrap"><Lightbulb className="w-3 h-3" aria-hidden="true" />Asking for advice</span>}
      {post.can_demo && <span className="badge whitespace-nowrap"><Presentation className="w-3 h-3" aria-hidden="true" />Could demo</span>}
    </>
  );

  const iconButton = 'icon-button rounded-lg text-foreground-subtle hover:text-foreground hover:bg-surface-hover transition-colors';

  return (
    <article
      className={`card p-4 sm:p-6 wrap-anywhere transition-colors hover:border-border-strong ${post.is_pinned ? 'ring-1 ring-primary/30' : ''}`}
      data-post-id={post.id}
    >
      <header className="space-y-3">
        <div className="flex items-start gap-3">
          <div className="flex-1 min-w-0">
            {title ? (
              <Heading className="text-lg sm:text-xl font-semibold leading-snug tracking-tight text-foreground">
                {standalone ? title : <Link href={`/show-and-tell/${encodeURIComponent(post.id)}`} className="hover:text-primary transition-colors">{title}</Link>}
              </Heading>
            ) : body}
          </div>
          <div className="flex shrink-0 items-center -mr-2 -mt-2">
            <button type="button" onClick={copyLink} onMouseLeave={() => setCopied(false)} onBlur={() => setCopied(false)} className={iconButton} aria-label={copied ? 'Link copied' : 'Copy link to post'} title={copied ? 'Link copied' : 'Copy link to post'}>
              {copied ? <Check className="w-4 h-4 text-success" /> : <Link2 className="w-4 h-4" />}
            </button>
            {isAdmin && (
              <button
                type="button"
                onClick={async () => { if (await setPostPinned(post.id, !post.is_pinned)) onChanged(); }}
                className={iconButton}
                aria-label={post.is_pinned ? 'Unpin post' : 'Pin post'}
                title={post.is_pinned ? 'Unpin post' : 'Pin post'}
              >
                {post.is_pinned ? <PinOff className="w-4 h-4" /> : <Pin className="w-4 h-4" />}
              </button>
            )}
            {canDelete && (
              <button
                type="button"
                onClick={async () => {
                  if (!confirm('Delete this post?')) return;
                  if (await deletePost(post, currentUserId)) onChanged();
                }}
                className={`${iconButton} hover:text-danger`}
                aria-label="Delete post"
                title="Delete post"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
        {/* The byline has the card's full width, so names and badges do not squeeze beside the buttons on a phone. */}
        <div className="flex items-center gap-2.5 text-xs text-foreground-subtle">
          <Avatar id={post.author_user_id} name={author} />
          <div className="flex flex-wrap items-center min-w-0 gap-x-2 gap-y-1.5">
            <Link href={`/community/${encodeURIComponent(post.author_user_id)}`} className="text-sm font-medium text-foreground-muted hover:text-primary">{author}</Link>
            <When iso={post.created_at} />
            {badges}
          </div>
        </div>
      </header>

      {(title && body) || pictures.length > 0 || linkHref ? (
        <div className="mt-4 space-y-4">
          {title && body}
          {pictures.length > 0 && <PostPictures pictures={pictures} title={title || 'this post'} />}
          {linkHref && <LinkPreviewCard href={linkHref} />}
        </div>
      ) : null}

      {(tools.length > 0 || post.event) && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {post.event && (
            <Link href={`/events/${post.event.id}`} className="inline-flex items-center gap-2 rounded-lg border border-border bg-surface-elevated px-3 py-1.5 text-sm hover:border-primary/40 transition-colors">
              <Calendar className="w-4 h-4 text-primary" aria-hidden="true" />
              <span className="font-medium text-foreground">{post.event.title}</span>
              <span className="text-foreground-subtle">{new Date(post.event.event_datetime).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}</span>
            </Link>
          )}
          {tools.map(tool => onToolSelect ? (
            <button key={tool} type="button" onClick={() => onToolSelect(tool)} className="badge hover:text-primary hover:border-primary/40 transition-colors">#{tool}</button>
          ) : (
            <Link key={tool} href={`/show-and-tell?tool=${encodeURIComponent(tool)}`} className="badge hover:text-primary hover:border-primary/40 transition-colors">#{tool}</Link>
          ))}
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2 relative">
        {reactions.map(r => (
          <button
            key={r.emoji}
            type="button"
            onClick={() => react(r.emoji)}
            aria-pressed={r.mine}
            className={`min-h-0 h-8 px-2.5 rounded-full text-sm border transition-colors ${r.mine ? 'bg-primary-subtle border-primary/40 text-primary' : 'bg-surface border-border text-foreground-muted hover:border-foreground-subtle'}`}
          >
            {r.emoji} <span className="font-mono text-xs">{r.count}</span>
          </button>
        ))}
        <div className="relative" ref={picker}>
          <button
            type="button"
            onClick={() => setShowReactionPicker(s => !s)}
            className="min-h-0 h-8 px-2 rounded-full border border-dashed border-border text-foreground-subtle hover:text-foreground hover:border-foreground-subtle transition-colors"
            aria-label="Add reaction"
            aria-expanded={showReactionPicker}
          >
            <Smile className="w-4 h-4" />
          </button>
          {showReactionPicker && (
            <div className="absolute bottom-full left-0 mb-2 z-20 flex gap-1 rounded-xl border border-border bg-surface-elevated p-1.5 shadow-xl animate-fade-in" role="group" aria-label="Reactions">
              {QUICK_REACTIONS.map(([emoji, name]) => (
                <button key={emoji} type="button" onClick={() => react(emoji)} aria-label={`React with ${name}`} className="w-10 h-10 min-h-0 rounded-lg text-xl hover:bg-surface-hover hover:scale-110 transition-transform">
                  {emoji}
                </button>
              ))}
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={toggleComments}
          aria-expanded={showComments}
          className="ml-auto inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-sm text-foreground-muted hover:text-foreground transition-colors"
        >
          <MessageSquare className="w-4 h-4" aria-hidden="true" />
          {commentCount} {commentCount === 1 ? 'comment' : 'comments'}
          {hasNewReplies && !repliesSeen && <span className="status-dot" role="img" aria-label="New replies" />}
        </button>
      </div>

      {showComments && (
        <div className="mt-4 pt-4 border-t border-border space-y-4">
          {loadingComments && comments.length === 0 ? (
            <p className="text-sm text-foreground-subtle">Loading…</p>
          ) : (
            comments.map(c => {
              const name = memberDisplayName(c.author_name);
              return (
                <div key={c.id} className="flex gap-2.5">
                  <Avatar id={c.author_user_id} name={name} size="sm" />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-baseline gap-2 text-xs text-foreground-subtle">
                      <Link href={`/community/${encodeURIComponent(c.author_user_id)}`} className="text-sm font-medium text-foreground hover:text-primary">{name}</Link>
                      <When iso={c.created_at} />
                    </div>
                    <RichText text={c.body} className="mt-1 text-sm" />
                  </div>
                </div>
              );
            })
          )}
          {commentError && <Alert variant="error" onClose={() => setCommentError(null)}>{commentError}</Alert>}
          <div className="flex items-end gap-2">
            <textarea
              aria-label="Write a comment"
              placeholder="Write a comment…"
              value={commentBody}
              disabled={sendingComment}
              onChange={e => setCommentBody(e.target.value)}
              onKeyDown={commentShortcut}
              rows={2}
              className="min-w-0 flex-1 resize-y rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground placeholder:text-foreground-subtle focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10"
            />
            <button type="button" onClick={submitComment} disabled={!commentBody.trim() || sendingComment} className="btn-brand disabled:opacity-50" title="Reply (Ctrl+Enter)">
              Reply
            </button>
          </div>
        </div>
      )}
    </article>
  );
}
