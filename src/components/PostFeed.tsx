import { useCallback, useEffect, useState } from 'react'
import { Loader2, RefreshCw } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/contexts/auth'
import type { Post, PostSection, Profile, ReactionSummary, ReactionType } from '@/lib/database.types'
import PostCard from './PostCard'

interface Props {
  section: PostSection
  emptyMessage?: string
}

export default function PostFeed({ section, emptyMessage = 'Nothing posted here yet. Check back soon! 🌸' }: Props) {
  const { profile } = useAuth()
  const [posts, setPosts] = useState<Post[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const fetchPosts = useCallback(async () => {
    setLoading(true)
    setError(null)

    const { data, error: fetchError } = await supabase
      .from('posts')
      .select(`
        id, author_id, section, title, content, image_url, image_path, is_pinned, created_at, updated_at,
        author:profiles(id, username, display_name, avatar_url, role, created_at),
        likes:likes(count),
        comments:comments(count),
        reactions(emoji)
      `)
      .eq('section', section)
      .order('is_pinned', { ascending: false })
      .order('created_at', { ascending: false })

    if (fetchError || !data) {
      setError(fetchError?.message ?? 'Could not load posts.')
      setLoading(false)
      return
    }

    // PostgREST embeds may arrive typed loosely; normalize them here.
    type RawPost = {
      id: string
      author_id: string
      section: PostSection
      title: string | null
      content: string
      image_url: string | null
      image_path: string | null
      is_pinned: boolean
      created_at: string
      updated_at: string
      author?: Profile | Profile[] | null
      likes?: { count: number }[] | null
      comments?: { count: number }[] | null
      reactions?: { emoji: string }[] | null
    }

    const rows = (data as RawPost[]).map((p) => ({
      id: p.id,
      post: p,
      authorIds: Array.isArray(p.author) ? p.author : p.author ? [p.author] : [],
      likes: Array.isArray(p.likes) ? p.likes : [],
      comments: Array.isArray(p.comments) ? p.comments : [],
      reactions: Array.isArray(p.reactions) ? p.reactions : [],
    }))

    // Which of these posts the current user already liked / reacted to
    let userLikes: string[] = []
    let userReactions: Record<string, ReactionType> = {}

    if (profile) {
      const postIds = rows.map((r) => r.post.id)

      const [{ data: likeData }, { data: reactionData }] = await Promise.all([
        supabase.from('likes').select('post_id').eq('user_id', profile.id).in('post_id', postIds),
        supabase.from('reactions').select('post_id, emoji').eq('user_id', profile.id).in('post_id', postIds),
      ])

      userLikes = likeData?.map((l: { post_id: string }) => l.post_id) ?? []
      userReactions = Object.fromEntries(
        (reactionData ?? []).map((r: { post_id: string; emoji: ReactionType }) => [r.post_id, r.emoji])
      )
    }

    const enriched: Post[] = rows.map(({ post: p, authorIds, likes, comments, reactions }) => {
      // Aggregate reactions per emoji
      const reactionMap: Record<string, number> = {}
      for (const r of reactions) {
        reactionMap[r.emoji] = (reactionMap[r.emoji] ?? 0) + 1
      }

      const reactionSummaries: ReactionSummary[] = Object.entries(reactionMap).map(([emoji, count]) => ({
        emoji: emoji as ReactionType,
        count,
      }))

      return {
        id: p.id,
        author_id: p.author_id,
        section: p.section,
        title: p.title,
        content: p.content,
        image_url: p.image_url,
        image_path: p.image_path,
        is_pinned: p.is_pinned,
        created_at: p.created_at,
        updated_at: p.updated_at,
        author: authorIds[0],
        likes_count: likes[0]?.count ?? 0,
        comments_count: comments[0]?.count ?? 0,
        reactions: reactionSummaries,
        user_liked: userLikes.includes(p.id),
        user_reaction: userReactions[p.id] ?? null,
      }
    })

    setPosts(enriched)
    setLoading(false)
  }, [section, profile])

  useEffect(() => {
    // Deferred start: no synchronous state updates inside the effect body.
    queueMicrotask(fetchPosts)
  }, [fetchPosts])

  // Listen for new posts from CreatePostModal
  useEffect(() => {
    const handler = (e: Event) => {
      const ce = e as CustomEvent<{ section: PostSection }>
      if (ce.detail.section === section) fetchPosts()
    }
    window.addEventListener('leggigram:post-created', handler)
    return () => window.removeEventListener('leggigram:post-created', handler)
  }, [section, fetchPosts])

  const handleUpdate = (updated: Post) => {
    setPosts((prev) => prev.map((p) => (p.id === updated.id ? updated : p)))
  }

  const handleRemove = (postId: string) => {
    setPosts((prev) => prev.filter((p) => p.id !== postId))
  }

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-brand-400 gap-3">
        <Loader2 className="w-8 h-8 animate-spin" />
        <p className="text-sm">Loading posts…</p>
      </div>
    )
  }

  // Errors are surfaced instead of quietly rendering the empty state,
  // which used to hide network/RLS failures behind "nothing posted yet".
  if (error) {
    return (
      <div className="bg-red-50 border border-red-200 rounded-2xl p-5 text-center">
        <p className="text-sm text-red-500 mb-3">Couldn't load posts: {error}</p>
        <button
          onClick={() => fetchPosts()}
          className="flex items-center gap-2 mx-auto text-xs font-semibold text-brand-600 bg-brand-50 hover:bg-brand-100 border border-brand-200 px-4 py-2 rounded-xl transition"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Retry
        </button>
      </div>
    )
  }

  if (posts.length === 0) {
    return (
      <div className="text-center py-20 text-gray-400">
        <p className="text-4xl mb-3">🌸</p>
        <p className="text-sm">{emptyMessage}</p>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {posts.map((post) => (
        <PostCard key={post.id} post={post} onUpdate={handleUpdate} onRemove={handleRemove} />
      ))}
    </div>
  )
}
