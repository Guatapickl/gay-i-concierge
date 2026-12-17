"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Calendar, Lightbulb, Loader2, Megaphone, Presentation, X, type LucideIcon } from 'lucide-react';
import { currentUser } from '@/lib/firebase/authClient';
import { getRow } from '@/lib/firebase/db';
import { getUpcomingEvents } from '@/lib/events';
import { getMemberProfile } from '@/lib/directory';
import { FEED_PAGE_SIZE, getActiveMembers, getFeed, getNewPostCount } from '@/lib/posts';
import { memberDisplayName } from '@/lib/memberName';
import type { Event, FeedPost } from '@/types/supabase';
import PostComposer from '@/components/feed/PostComposer';
import PostCard from '@/components/feed/PostCard';
import { Alert, LoadingSpinner } from '@/components/ui';

const LAST_VISITED_KEY = 'gic.stream.lastVisited';
// The Hub's own mark, read once so a member's first visit here still knows what is new.
const HUB_LAST_VISITED_KEY = 'gic.chat.lastVisited';
// With no mark at all, posts from the last 7 days count as new: the Hub's default.
const FIRST_VISIT_DAYS = 7;

type FilterId = 'all' | 'announcements' | 'recaps' | 'advice' | 'demos';

const FILTERS: { id: FilterId; label: string; icon?: LucideIcon; match: (post: FeedPost) => boolean }[] = [
  { id: 'all', label: 'All', match: () => true },
  { id: 'announcements', label: 'Announcements', icon: Megaphone, match: post => post.is_announcement },
  // A recap is a post about an event, as on the Community Feed.
  { id: 'recaps', label: 'Recaps', icon: Calendar, match: post => !!post.event_id },
  { id: 'advice', label: 'Asking for advice', icon: Lightbulb, match: post => !!post.wants_advice },
  { id: 'demos', label: 'Could demo', icon: Presentation, match: post => !!post.can_demo },
];

function asFilter(value: string | null): FilterId {
  return FILTERS.some(f => f.id === value) ? (value as FilterId) : 'all';
}

function readLastVisited(): string {
  const fallback = new Date(Date.now() - FIRST_VISIT_DAYS * 24 * 3600 * 1000).toISOString();
  try {
    return window.localStorage.getItem(LAST_VISITED_KEY) || window.localStorage.getItem(HUB_LAST_VISITED_KEY) || fallback;
  } catch {
    return fallback;
  }
}

function markVisited() {
  try {
    window.localStorage.setItem(LAST_VISITED_KEY, new Date().toISOString());
  } catch {
    // Storage can be off (private browsing); "new" then falls back to the last week.
  }
}

/** Distinct tools across posts, most used first, keeping the first spelling seen. */
function toolsInUse(posts: FeedPost[]): string[] {
  const byKey = new Map<string, { name: string; count: number }>();
  for (const post of posts) {
    for (const tool of post.tools ?? []) {
      const key = tool.toLowerCase();
      const entry = byKey.get(key) ?? { name: tool, count: 0 };
      entry.count += 1;
      byKey.set(key, entry);
    }
  }
  return Array.from(byKey.values()).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).map(e => e.name);
}

function ShowAndTell() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const filter = asFilter(params.get('filter'));
  const tool = params.get('tool')?.trim() || null;

  const [userId, setUserId] = useState<string | null>(null);
  const [userName, setUserName] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [signedOut, setSignedOut] = useState(false);
  const [loading, setLoading] = useState(true);
  const [posts, setPosts] = useState<FeedPost[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [upcomingEvents, setUpcomingEvents] = useState<Event[]>([]);
  const [lastVisited, setLastVisited] = useState<string | null>(null);
  const [newCount, setNewCount] = useState(0);
  const [active, setActive] = useState<{ user_id: string; full_name: string | null }[]>([]);

  const reload = useCallback(async (uid: string, atLeast: number) => {
    const size = Math.max(FEED_PAGE_SIZE, atLeast);
    const feed = await getFeed(uid, size);
    setPosts(feed);
    setHasMore(feed.length >= size);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const user = await currentUser();
      if (cancelled) return;
      if (!user) {
        setSignedOut(true);
        setLoading(false);
        return;
      }
      const since = readLastVisited();
      setUserId(user.uid);
      setLastVisited(since);
      const [admin, events, profile, count, recent] = await Promise.all([
        getRow('app_admins', user.uid).then(row => row !== null, () => false),
        getUpcomingEvents().catch(() => [] as Event[]),
        getMemberProfile(user.uid).catch(() => null),
        getNewPostCount(user.uid, since),
        getActiveMembers(),
        reload(user.uid, FEED_PAGE_SIZE),
      ]);
      if (cancelled) return;
      setIsAdmin(admin);
      setUpcomingEvents(events);
      setUserName(profile?.full_name ?? null);
      setNewCount(count);
      setActive(recent);
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [reload]);

  // What counts as new re-anchors when the member leaves, as the Hub's unread counts did.
  useEffect(() => {
    window.addEventListener('pagehide', markVisited);
    return () => {
      window.removeEventListener('pagehide', markVisited);
      markVisited();
    };
  }, []);

  const setView = (next: { filter?: FilterId; tool?: string | null }) => {
    const query = new URLSearchParams();
    const nextFilter = next.filter ?? filter;
    const nextTool = next.tool === undefined ? tool : next.tool;
    if (nextFilter !== 'all') query.set('filter', nextFilter);
    if (nextTool) query.set('tool', nextTool);
    const search = query.toString();
    router.replace(search ? `${pathname}?${search}` : pathname, { scroll: false });
  };

  const selectTool = (name: string) => {
    setView({ tool: name });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const loadMore = async () => {
    const last = posts[posts.length - 1];
    if (!userId || !last || loadingMore) return;
    setLoadingMore(true);
    const page = await getFeed(userId, FEED_PAGE_SIZE, { after: { is_pinned: last.is_pinned, created_at: last.created_at } });
    setPosts(current => {
      const seen = new Set(current.map(p => p.id));
      return [...current, ...page.filter(p => !seen.has(p.id))];
    });
    setHasMore(page.length >= FEED_PAGE_SIZE);
    setLoadingMore(false);
  };

  const tools = useMemo(() => toolsInUse(posts), [posts]);
  const toolChips = tool && !tools.some(t => t.toLowerCase() === tool.toLowerCase()) ? [tool, ...tools] : tools;
  const match = FILTERS.find(f => f.id === filter)!.match;
  const visible = posts.filter(post => match(post) && (!tool || (post.tools ?? []).some(t => t.toLowerCase() === tool.toLowerCase())));

  const isNew = (post: FeedPost) => !!lastVisited && post.author_user_id !== userId && post.created_at > lastVisited;
  const hasNewReplies = (post: FeedPost) =>
    !!lastVisited && !!post.latest_comment_at && post.latest_commenter_id !== userId && post.latest_comment_at > lastVisited;

  if (loading) return <LoadingSpinner text="Loading Show and tell..." className="py-12" />;

  if (signedOut || !userId) {
    return (
      <div className="max-w-3xl mx-auto animate-fade-in">
        <h1 className="page-heading mb-4">Show and tell</h1>
        <Alert variant="info">
          Please <Link href="/auth/sign-in?next=/show-and-tell" className="underline">sign in</Link> to see what members are sharing.
        </Alert>
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto space-y-5 animate-fade-in">
      <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="flex items-center gap-3">
          <h1 className="page-heading">Show and tell</h1>
          {newCount > 0 && (
            <span className="badge badge-primary">
              <span className="status-dot" aria-hidden="true" />
              {newCount} new
            </span>
          )}
        </div>
        {active.length > 0 && (
          <div className="flex items-center gap-3">
            <h2 id="active-this-week" className="eyebrow text-[11px]">Active this week</h2>
            <ul className="flex items-center gap-1.5" aria-labelledby="active-this-week">
              {active.map(member => {
                const name = memberDisplayName(member.full_name);
                return (
                  <li key={member.user_id}>
                    <Link
                      href={`/community/${encodeURIComponent(member.user_id)}`}
                      title={name}
                      aria-label={name}
                      className="flex w-8 h-8 items-center justify-center rounded-full border border-border bg-primary-subtle text-xs font-semibold text-primary hover:border-primary/50 transition-colors"
                    >
                      {(name.trim()[0] || 'M').toUpperCase()}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </header>

      <PostComposer
        userId={userId}
        authorName={userName}
        isAdmin={isAdmin}
        upcomingEvents={upcomingEvents}
        knownTools={tools}
        onPosted={() => reload(userId, posts.length)}
      />

      <div className="filter-row -mx-1 px-1 py-0.5" role="group" aria-label="Show">
        {FILTERS.map(({ id, label, icon: Icon }) => (
          <button key={id} type="button" className="filter-chip" aria-pressed={filter === id} onClick={() => setView({ filter: id })}>
            {Icon && <Icon className="w-3.5 h-3.5" aria-hidden="true" />}
            {label}
          </button>
        ))}
        {toolChips.length > 0 && <span className="w-px shrink-0 self-stretch bg-border mx-1" aria-hidden="true" />}
        {toolChips.map(name => {
          const on = !!tool && tool.toLowerCase() === name.toLowerCase();
          return (
            <button key={name.toLowerCase()} type="button" className="filter-chip font-mono" aria-pressed={on} onClick={() => setView({ tool: on ? null : name })}>
              #{name}
              {on && <X className="w-3.5 h-3.5" aria-hidden="true" />}
            </button>
          );
        })}
      </div>

      {visible.length === 0 ? (
        // Filters look at the posts loaded so far; older ones may still match.
        <div className="card p-10 text-center text-foreground-muted">{hasMore ? 'Nothing here in the newest posts.' : 'Nothing here yet.'}</div>
      ) : (
        <div className="space-y-4">
          {visible.map(post => (
            <PostCard
              key={post.id}
              post={post}
              currentUserId={userId}
              isAdmin={isAdmin}
              isNew={isNew(post)}
              hasNewReplies={hasNewReplies(post)}
              onToolSelect={selectTool}
              onChanged={() => reload(userId, posts.length)}
            />
          ))}
        </div>
      )}

      {hasMore && (
        <button type="button" onClick={loadMore} disabled={loadingMore} className="btn-secondary w-full disabled:opacity-60">
          {loadingMore && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
          Show older posts
        </button>
      )}
    </div>
  );
}

export default function ShowAndTellPage() {
  return (
    <Suspense fallback={<LoadingSpinner text="Loading Show and tell..." className="py-12" />}>
      <ShowAndTell />
    </Suspense>
  );
}
