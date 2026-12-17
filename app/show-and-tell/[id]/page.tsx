"use client";

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { currentUser } from '@/lib/firebase/authClient';
import { getRow } from '@/lib/firebase/db';
import { getPost } from '@/lib/posts';
import type { FeedPost } from '@/types/supabase';
import PostCard from '@/components/feed/PostCard';
import { LoadingSpinner } from '@/components/ui';

export default function ShowAndTellPostPage() {
  const params = useParams();
  const router = useRouter();
  const postId = typeof params?.id === 'string' ? params.id : '';
  const [userId, setUserId] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [post, setPost] = useState<FeedPost | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (uid: string) => {
    const found = postId ? await getPost(postId, uid) : null;
    setPost(found);
    return found;
  }, [postId]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const user = await currentUser();
      if (cancelled) return;
      if (!user) {
        router.replace(`/auth/sign-in?next=${encodeURIComponent(`/show-and-tell/${postId}`)}`);
        return;
      }
      setUserId(user.uid);
      const [admin] = await Promise.all([
        getRow('app_admins', user.uid).then(row => row !== null, () => false),
        load(user.uid),
      ]);
      if (cancelled) return;
      setIsAdmin(admin);
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [load, postId, router]);

  const back = (
    <Link href="/show-and-tell" className="inline-flex items-center gap-2 text-sm text-foreground-muted hover:text-foreground transition-colors">
      <ArrowLeft className="w-4 h-4" aria-hidden="true" />
      Show and tell
    </Link>
  );

  if (loading) return <LoadingSpinner text="Loading post..." className="py-12" />;

  return (
    <div className="max-w-3xl mx-auto space-y-5 animate-fade-in">
      {back}
      {post && userId ? (
        <PostCard
          post={post}
          currentUserId={userId}
          isAdmin={isAdmin}
          standalone
          onChanged={async () => {
            if (!(await load(userId))) router.replace('/show-and-tell');
          }}
        />
      ) : (
        <div className="card p-10 text-center">
          <h1 className="text-lg font-semibold text-foreground">Post not found</h1>
          <p className="mt-1 text-sm text-foreground-muted">It may have been deleted.</p>
        </div>
      )}
    </div>
  );
}
