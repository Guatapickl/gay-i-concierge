import { addDoc, deleteDoc, doc, getDoc, getDocs, limit as qLimit, orderBy, query, serverTimestamp, setDoc, startAfter, Timestamp, updateDoc, where, type QueryConstraint } from 'firebase/firestore';
import { chunk, col, getRow, listRows, nowIso, payloadOf, ref, rowOf, toIso } from './firebase/db';
import { getMemberProfile } from './directory';
import type { Post, PostComment, PostImage, PostKind, FeedPost, Event } from '@/types/supabase';

/** post_reactions doc id: mirrors the Postgres (post_id, user_id, emoji) unique key. */
export function reactionDocId(postId: string, userId: string, emoji: string) {
  return `${postId}_${userId}_${emoji}`;
}

// Tool tags follow GitHub's documented rules for repository topics, the
// closest published limit for tags on technical work: "Add no more than 20
// topics" and "Use 50 characters or less" (docs.github.com, "Classifying your
// repository with topics"). firestore.rules holds a post to the same count.
export const MAX_TOOLS_PER_POST = 20;
export const MAX_TOOL_LENGTH = 50;

/** Trimmed, single-spaced, at most MAX_TOOL_LENGTH characters, no repeats (ignoring case), at most MAX_TOOLS_PER_POST. */
export function normalizeTools(tools: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of tools) {
    const tool = Array.from(raw.replace(/\s+/g, ' ').trim()).slice(0, MAX_TOOL_LENGTH).join('').trim();
    const key = tool.toLowerCase();
    if (!tool || seen.has(key)) continue;
    seen.add(key);
    out.push(tool);
    if (out.length >= MAX_TOOLS_PER_POST) break;
  }
  return out;
}

/** user_profiles/{uid}.full_name for a set of uids. Never throws (rules may hide profiles). */
async function namesByIds(ids: string[]): Promise<Map<string, string | null>> {
  const out = new Map<string, string | null>();
  const unique = Array.from(new Set(ids.filter(Boolean)));
  await Promise.all(
    unique.map(async id => {
      try {
        const profile = await getMemberProfile(id);
        out.set(id, profile?.full_name ?? null);
      } catch {
        out.set(id, null);
      }
    }),
  );
  return out;
}

async function rowsByIn<T>(name: string, field: string, values: string[], ...rest: QueryConstraint[]): Promise<T[]> {
  const out: T[] = [];
  for (const part of chunk(Array.from(new Set(values)))) {
    const snap = await getDocs(query(col(name), where(field, 'in', part), ...rest));
    snap.docs.forEach(d => out.push(rowOf<T>(d)));
  }
  return out;
}

function isPostImage(value: unknown): value is PostImage {
  return !!value && typeof value === 'object' && typeof (value as PostImage).name === 'string';
}

/** Author names, comment counts and newest comment, reactions and linked events for a set of posts. */
async function hydrate(posts: Post[], currentUserId: string | null): Promise<FeedPost[]> {
  if (posts.length === 0) return [];
  const postIds = posts.map(p => p.id);
  const authorIds = Array.from(new Set(posts.map(p => p.author_user_id)));
  const eventIds = Array.from(new Set(posts.map(p => p.event_id).filter((x): x is string => !!x)));

  const [nameById, comments, reactions, events] = await Promise.all([
    namesByIds(authorIds),
    rowsByIn<{ post_id: string; author_user_id: string; created_at: string }>('post_comments', 'post_id', postIds).catch(() => []),
    rowsByIn<{ post_id: string; user_id: string; emoji: string }>('post_reactions', 'post_id', postIds).catch(() => []),
    rowsByIn<Event>('events', '__name__', eventIds).catch(() => [] as Event[]),
  ]);

  const commentCounts = new Map<string, number>();
  const latestComment = new Map<string, { at: string; by: string }>();
  for (const row of comments) {
    commentCounts.set(row.post_id, (commentCounts.get(row.post_id) || 0) + 1);
    const latest = latestComment.get(row.post_id);
    if (row.created_at && (!latest || row.created_at > latest.at)) latestComment.set(row.post_id, { at: row.created_at, by: row.author_user_id });
  }

  // Aggregate reactions: { postId -> { emoji -> {count, mine} } }
  const reactionsByPost = new Map<string, Map<string, { count: number; mine: boolean }>>();
  for (const row of reactions) {
    if (!reactionsByPost.has(row.post_id)) reactionsByPost.set(row.post_id, new Map());
    const inner = reactionsByPost.get(row.post_id)!;
    const current = inner.get(row.emoji) || { count: 0, mine: false };
    current.count += 1;
    if (row.user_id === currentUserId) current.mine = true;
    inner.set(row.emoji, current);
  }

  const eventById = new Map(events.map(e => [e.id, e]));

  return posts.map(p => {
    const reactionMap = reactionsByPost.get(p.id) || new Map();
    const reactionList = Array.from(reactionMap.entries())
      .map(([emoji, v]) => ({ emoji, count: v.count, mine: v.mine }))
      .sort((a, b) => b.count - a.count);
    const ev = p.event_id ? eventById.get(p.event_id) : undefined;
    const latest = latestComment.get(p.id);
    const post: FeedPost = {
      id: p.id,
      author_user_id: p.author_user_id,
      title: p.title ?? null,
      body: typeof p.body === 'string' ? p.body : '',
      kind: p.kind === 'link' ? 'link' : 'write',
      link_url: typeof p.link_url === 'string' ? p.link_url : null,
      tools: Array.isArray(p.tools) ? p.tools.filter((t): t is string => typeof t === 'string') : [],
      wants_advice: p.wants_advice === true,
      can_demo: p.can_demo === true,
      images: Array.isArray(p.images) ? p.images.filter(isPostImage) : [],
      event_id: p.event_id ?? null,
      is_announcement: p.is_announcement === true,
      is_pinned: p.is_pinned === true,
      channel: p.channel ?? null,
      created_at: p.created_at,
      updated_at: p.updated_at,
      author_name: nameById.get(p.author_user_id) || null,
      comment_count: commentCounts.get(p.id) || 0,
      latest_comment_at: latest?.at ?? null,
      latest_commenter_id: latest?.by ?? null,
      reactions: reactionList,
      event: ev ? { id: ev.id, title: ev.title, event_datetime: ev.event_datetime } : null,
    };
    return post;
  });
}

/** Where the next page starts: the last post already shown. */
export type FeedCursor = { is_pinned: boolean; created_at: string };

// Posts per page: 50, the page size the Community Feed and every Hub channel already loaded.
export const FEED_PAGE_SIZE = 50;

/**
 * One page of the Show and tell stream: pinned posts first, then newest.
 * Every post is included whatever its old home (a Hub channel or the
 * channel-less Community Feed). Hydrated with author name, comment counts,
 * reactions and the linked event.
 */
export async function getFeed(
  currentUserId: string | null,
  limit = FEED_PAGE_SIZE,
  options: { after?: FeedCursor | null } = {},
): Promise<FeedPost[]> {
  const constraints: QueryConstraint[] = [orderBy('is_pinned', 'desc'), orderBy('created_at', 'desc')];
  if (options.after) {
    // created_at comes back as an ISO string, which keeps milliseconds (the
    // precision of a JavaScript Date), while a stored timestamp can be finer
    // (Firestore keeps microseconds). Starting one millisecond later never
    // skips a post that shares the cursor's millisecond; the stream drops
    // the few repeats by id.
    const after = new Date(options.after.created_at).getTime() + 1;
    constraints.push(startAfter(options.after.is_pinned, Timestamp.fromMillis(after)));
  }
  constraints.push(qLimit(limit));

  let posts: Post[];
  try {
    posts = await listRows<Post>('posts', ...constraints);
  } catch (err) {
    console.error('Failed to fetch feed:', (err as Error).message);
    return [];
  }
  return hydrate(posts, currentUserId);
}

/** One post by id, hydrated, or null when it does not exist or cannot be read. */
export async function getPost(postId: string, currentUserId: string | null): Promise<FeedPost | null> {
  try {
    const row = await getRow<Post>('posts', postId);
    if (!row) return null;
    return (await hydrate([row], currentUserId))[0] ?? null;
  } catch (err) {
    console.error('Failed to fetch post:', (err as Error).message);
    return null;
  }
}

/** Every post by one member, newest first (an equality query, so no extra index). */
export async function getPostsByAuthor(authorId: string, currentUserId: string | null): Promise<FeedPost[]> {
  let posts: Post[];
  try {
    posts = await listRows<Post>('posts', where('author_user_id', '==', authorId));
  } catch (err) {
    console.error('Failed to fetch member posts:', (err as Error).message);
    return [];
  }
  posts.sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
  return hydrate(posts, currentUserId);
}

/**
 * Posts by other members since `sinceIso`, across the whole stream (the Hub
 * counted the same thing per channel). One range query on created_at, which
 * Firestore's automatic single-field index serves.
 */
export async function getNewPostCount(userId: string, sinceIso: string): Promise<number> {
  const since = new Date(sinceIso);
  if (Number.isNaN(since.getTime())) return 0;
  try {
    const rows = await listRows<Post>('posts', where('created_at', '>', Timestamp.fromDate(since)));
    return rows.filter(row => row.author_user_id !== userId).length;
  } catch {
    return 0;
  }
}

// "Active this week" keeps the Hub's figures: a 7 day window (24 * 7 hours),
// up to 5 names, from the newest 50 rows (getRecentlyActiveAuthors).
export const ACTIVE_WINDOW_DAYS = 7;
const ACTIVE_NAMES = 5;
const ACTIVE_ROWS = 50;

/** Members who posted or commented in the last week, most recent first. */
export async function getActiveMembers(): Promise<{ user_id: string; full_name: string | null }[]> {
  const since = Timestamp.fromDate(new Date(Date.now() - ACTIVE_WINDOW_DAYS * 24 * 3600 * 1000));
  const recent = (name: string) =>
    listRows<{ author_user_id: string; created_at: string }>(name, where('created_at', '>', since), orderBy('created_at', 'desc'), qLimit(ACTIVE_ROWS))
      .catch(() => [] as { author_user_id: string; created_at: string }[]);
  const [posts, comments] = await Promise.all([recent('posts'), recent('post_comments')]);
  const ordered: string[] = [];
  for (const row of [...posts, ...comments].sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''))) {
    if (row.author_user_id && !ordered.includes(row.author_user_id)) ordered.push(row.author_user_id);
    if (ordered.length >= ACTIVE_NAMES) break;
  }
  if (ordered.length === 0) return [];
  const nameById = await namesByIds(ordered);
  return ordered.map(id => ({ user_id: id, full_name: nameById.get(id) ?? null }));
}

/** A new post id, made on this device, so pictures can be uploaded under it before the post is saved. */
export function newPostId(): string {
  return doc(col('posts')).id;
}

export async function createPost(args: {
  id?: string;
  authorUserId: string;
  title?: string | null;
  body: string;
  kind?: PostKind;
  linkUrl?: string | null;
  tools?: string[];
  wantsAdvice?: boolean;
  canDemo?: boolean;
  images?: PostImage[];
  eventId?: string | null;
  isAnnouncement?: boolean;
  isPinned?: boolean;
}): Promise<Post | null> {
  const now = nowIso();
  const kind: PostKind = args.kind === 'link' ? 'link' : 'write';
  const row: Omit<Post, 'id'> = {
    author_user_id: args.authorUserId,
    title: args.title?.trim() || null,
    body: args.body.trim(),
    kind,
    link_url: kind === 'link' ? args.linkUrl?.trim() || null : null,
    tools: normalizeTools(args.tools ?? []),
    wants_advice: args.wantsAdvice === true,
    can_demo: args.canDemo === true,
    images: args.images ?? [],
    event_id: args.eventId || null,
    is_announcement: args.isAnnouncement || false,
    is_pinned: args.isPinned || false,
    created_at: now,
    updated_at: now,
  };
  try {
    const id = args.id || newPostId();
    // The server's clock dates the post; firestore.rules refuses any other time.
    // The row handed back keeps this device's time until the stream reloads.
    await setDoc(ref('posts', id), { ...payloadOf(row), created_at: serverTimestamp(), updated_at: serverTimestamp() });
    return { id, ...row };
  } catch (err) {
    console.error('Failed to create post:', (err as Error).message);
    return null;
  }
}

/** Storage paths of a post's own pictures: files in its author's folder for this post, nothing else. */
export function postImagePaths(post: Pick<Post, 'id' | 'author_user_id' | 'images'>): string[] {
  if (!post.author_user_id || post.author_user_id.includes('/') || post.id.includes('/')) return [];
  return (post.images ?? [])
    .map(image => image.name)
    .filter(name => /^[A-Za-z0-9_-]+\.(?:jpg|png|gif|webp)$/.test(name))
    .map(name => `post-images/${post.author_user_id}/${post.id}/${name}`);
}

/**
 * Delete a post. The author's own pictures go with it; an organizer removing
 * someone else's post cannot delete that member's files (storage.rules).
 */
export async function deletePost(post: Pick<Post, 'id' | 'author_user_id' | 'images'>, currentUserId: string): Promise<boolean> {
  try {
    await deleteDoc(ref('posts', post.id));
  } catch (err) {
    console.error('Failed to delete post:', (err as Error).message);
    return false;
  }
  if (post.author_user_id === currentUserId && post.images?.length) {
    const { removePictures } = await import('./post-pictures');
    await removePictures(postImagePaths(post));
  }
  return true;
}

/** Organizers pin or unpin a post (firestore.rules allows changing is_pinned only for app_admins). */
export async function setPostPinned(postId: string, pinned: boolean): Promise<boolean> {
  try {
    await updateDoc(ref('posts', postId), payloadOf({ is_pinned: pinned, updated_at: nowIso() }));
    return true;
  } catch (err) {
    console.error('Failed to pin post:', (err as Error).message);
    return false;
  }
}

export async function getComments(postId: string): Promise<(PostComment & { author_name: string | null })[]> {
  let data: PostComment[];
  try {
    data = await listRows<PostComment>('post_comments', where('post_id', '==', postId), orderBy('created_at', 'asc'));
  } catch (err) {
    console.error('Failed to fetch comments:', (err as Error).message);
    return [];
  }
  if (data.length === 0) return [];

  const nameById = await namesByIds(data.map(c => c.author_user_id));
  return data.map(c => ({
    ...c,
    author_name: nameById.get(c.author_user_id) || null,
  }));
}

export async function createComment(args: {
  postId: string;
  authorUserId: string;
  body: string;
}): Promise<PostComment | null> {
  const row: Omit<PostComment, 'id'> = {
    post_id: args.postId,
    author_user_id: args.authorUserId,
    body: args.body.trim(),
    created_at: nowIso(),
  };
  try {
    // The server's clock dates the comment, as it does a post (firestore.rules).
    const d = await addDoc(col('post_comments'), { ...payloadOf(row), created_at: serverTimestamp() });
    return { id: d.id, ...row };
  } catch (err) {
    console.error('Failed to create comment:', (err as Error).message);
    return null;
  }
}

export async function toggleReaction(args: {
  postId: string;
  userId: string;
  emoji: string;
}): Promise<boolean> {
  // Delete if present (toggle off); otherwise create.
  const r = ref('post_reactions', reactionDocId(args.postId, args.userId, args.emoji));
  try {
    const snap = await getDoc(r);
    if (snap.exists()) {
      await deleteDoc(r);
      return true;
    }
    await setDoc(r, payloadOf({
      post_id: args.postId,
      user_id: args.userId,
      emoji: args.emoji,
      created_at: nowIso(),
    }));
    return true;
  } catch (err) {
    console.error('Failed to toggle reaction:', (err as Error).message);
    return false;
  }
}

// Re-exported for callers that need to normalise raw Firestore timestamps.
export { toIso };
