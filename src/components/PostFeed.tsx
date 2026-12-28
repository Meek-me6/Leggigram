import { useEffect, useState, useCallback } from 'react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/contexts/AuthContext'
import type { Post, PostSection } from '@/lib/database.types'
import PostCard from './PostCard'
import { Loader2 } from 'lucide-react'

interface Props {
  section: PostSection
  emptyMessage?: string
}

export default function PostFeed({ section, emptyMessage = 'Nothing posted here yet. Check back soon! 🌸' }: Props) {
  const { profile } = useAuth()
  const [posts, setPosts] = useState<Post[]>([])
  const [loading, setLoading] = useState(true)

  const fetchPosts = useCallback(async () => {
    setLoading(true)

    const { data, error } = await supabase
      .from('posts')
      .select(`
        *,
        author:profiles(*),
        likes:likes(count),
        comments:comments(count),
        reactions(emoji)
      `)
      .eq('section', section)
      .order('is_pinned', { ascending: false })
      .order('created_at', { ascending: false })

    if (error || !data) {
      setLoading(false)
      return
    }

    // Also check which posts the current user liked / reacted to
    let userLikes: string[] = []
    let userReactions: Record<string, string> = {}

    if (profile) {
      const postIds = data.map((p) => p.id)

      const [{ data: likeData }, { data: reactionData }] = await Promise.all([
        supabase.from('likes').select('post_id').eq('user_id', profile.id).in('post_id', postIds),
        supabase.from('reactions').select('post_id, emoji').eq('user_id', profile.id).in('post_id', postIds),
      ])

      userLikes = likeData?.map((l: { post_id: string }) => l.post_id) ?? []
      userReactions = Object.fromEntries(
        (reactionData ?? []).map((r: { post_id: string; emoji: string }) => [r.post_id, r.emoji])
      )
    }

    const enriched: Post[] = data.map((p) => {
      // Aggregate reactions
      const reactionMap: Record<string, number> = {}
      if (Array.isArray(p.reactions)) {
        for (const r of p.reactions as { emoji: string }[]) {
          reactionMap[r.emoji] = (reactionMap[r.emoji] ?? 0) + 1
        }
      }

      return {
        ...p,
        likes_count: Array.isArray(p.likes) ? (p.likes[0] as { count: number })?.count ?? 0 : 0,
        comments_count: Array.isArray(p.comments) ? (p.comments[0] as { count: number })?.count ?? 0 : 0,
        reactions: Object.entries(reactionMap).map(([emoji, count]) => ({ emoji: emoji as never, count })),
        user_liked: userLikes.includes(p.id),
        user_reaction: (userReactions[p.id] as never) ?? null,
      }
    })

    setPosts(enriched)
    setLoading(false)
  }, [section, profile])

  useEffect(() => {
    fetchPosts()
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
