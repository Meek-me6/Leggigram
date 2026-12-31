import { useState } from 'react'
import { formatDistanceToNow } from 'date-fns'
import { Heart, MessageCircle, SmilePlus, Pin, Trash2, Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/contexts/auth'
import type { Post, ReactionSummary, ReactionType } from '@/lib/database.types'
import CommentDrawer from './CommentDrawer'

const REACTIONS: ReactionType[] = ['❤️', '😂', '😮', '😢', '🔥', '👏']

interface PostCardProps {
  post: Post
  onUpdate: (updated: Post) => void
  onRemove: (postId: string) => void
}

export default function PostCard({ post, onUpdate, onRemove }: PostCardProps) {
  const { profile, sessionToken, isAdmin } = useAuth()
  const [showReactions, setShowReactions] = useState(false)
  const [showComments, setShowComments] = useState(false)
  const [likeLoading, setLikeLoading] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [pinning, setPinning] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)

  const canDelete =
    !!profile && (profile.id === post.author_id || profile.role === 'admin')

  const handleDelete = async () => {
    if (!sessionToken || deleting) return
    if (!window.confirm('Delete this post? This cannot be undone.')) return
    setDeleting(true)
    setActionError(null)

    // Session-verified delete; the server also removes the stored image.
    const { data, error } = await supabase.rpc('delete_post', {
      p_session: sessionToken,
      p_post_id: post.id,
    })

    setDeleting(false)
    if (error || !data) {
      setActionError(error?.message ?? 'Could not delete that post.')
      return
    }
    onRemove(post.id)
  }

  const handlePin = async () => {
    if (!sessionToken || pinning) return
    setPinning(true)
    setActionError(null)

    const { data, error } = await supabase.rpc('pin_post', {
      p_session: sessionToken,
      p_post_id: post.id,
      p_pinned: !post.is_pinned,
    })

    setPinning(false)
    if (error || !data) {
      setActionError(error?.message ?? 'Could not pin that post.')
      return
    }
    onUpdate({ ...post, is_pinned: !post.is_pinned })
  }

  const handleLike = async () => {
    if (!sessionToken || likeLoading) return
    setLikeLoading(true)
    setActionError(null)

    const { data, error } = await supabase.rpc('toggle_like', {
      p_session: sessionToken,
      p_post_id: post.id,
    })

    setLikeLoading(false)
    if (error || !data) {
      setActionError(error?.message ?? 'Could not update your like.')
      return
    }

    // Server-returned truth, so the count never drifts on races/retries.
    const result = data as { liked: boolean; likes_count: number }
    onUpdate({ ...post, user_liked: result.liked, likes_count: result.likes_count })
  }

  const handleReact = async (emoji: ReactionType) => {
    if (!sessionToken) return
    setShowReactions(false)
    setActionError(null)

    // Clicking the emoji you already reacted with clears the reaction.
    const next = post.user_reaction === emoji ? null : emoji

    const { data, error } = await supabase.rpc('set_reaction', {
      p_session: sessionToken,
      p_post_id: post.id,
      p_emoji: next,
    })

    if (error || !data) {
      setActionError(error?.message ?? 'Could not save that reaction.')
      return
    }

    const result = data as { emoji: ReactionType | null; reactions: ReactionSummary[] }
    onUpdate({ ...post, user_reaction: result.emoji, reactions: result.reactions })
  }

  const displayName = post.author?.display_name ?? post.author?.username ?? 'Anonymous'
  const initials = displayName[0]?.toUpperCase() ?? '?'
  const timeAgo = formatDistanceToNow(new Date(post.created_at), { addSuffix: true })

  return (
    <>
      <article className="bg-white rounded-3xl border border-brand-100 shadow-sm hover:shadow-md transition-shadow overflow-hidden">
        {/* Image */}
        {post.image_url && (
          <div className="w-full h-52 overflow-hidden">
            <img src={post.image_url} alt="" className="w-full h-full object-cover" />
          </div>
        )}

        <div className="p-5">
          {/* Header */}
          <div className="flex items-start justify-between mb-3">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-full bg-gradient-to-br from-brand-300 to-accent-400 flex items-center justify-center text-white font-bold text-sm shadow-sm flex-shrink-0">
                {post.author?.avatar_url ? (
                  <img src={post.author.avatar_url} alt="" className="w-full h-full rounded-full object-cover" />
                ) : (
                  initials
                )}
              </div>
              <div>
                <p className="text-sm font-semibold text-gray-800">{displayName}</p>
                <p className="text-xs text-gray-400">{timeAgo}</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {post.is_pinned && (
                <div className="flex items-center gap-1 text-brand-400 bg-brand-50 px-2 py-1 rounded-full text-xs font-medium">
                  <Pin className="w-3 h-3" />
                  Pinned
                </div>
              )}
              {isAdmin && (
                <button
                  onClick={handlePin}
                  disabled={pinning}
                  title={post.is_pinned ? 'Unpin this post' : 'Pin this post'}
                  className={cn(
                    'flex items-center justify-center w-7 h-7 rounded-full transition disabled:opacity-50',
                    post.is_pinned
                      ? 'text-brand-500 hover:bg-brand-100'
                      : 'text-gray-400 hover:text-brand-500 hover:bg-brand-50'
                  )}
                >
                  {pinning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Pin className="w-3.5 h-3.5" />}
                </button>
              )}
              {canDelete && (
                <button
                  onClick={handleDelete}
                  disabled={deleting}
                  title="Delete post"
                  className="flex items-center justify-center w-7 h-7 rounded-full text-gray-400 hover:text-red-500 hover:bg-red-50 transition disabled:opacity-50"
                >
                  {deleting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                </button>
              )}
            </div>
          </div>

          {/* Title */}
          {post.title && (
            <h2 className="font-bold text-gray-900 text-base mb-1">{post.title}</h2>
          )}

          {/* Content */}
          <p className="text-gray-700 text-sm leading-relaxed whitespace-pre-wrap">{post.content}</p>

          {actionError && (
            <p className="text-xs text-red-500 mt-2">{actionError}</p>
          )}

          {/* Reaction summary */}
          {post.reactions && post.reactions.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mt-3">
              {post.reactions.map((r) => (
                <button
                  key={r.emoji}
                  onClick={() => handleReact(r.emoji)}
                  className={cn(
                    'flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium border transition-all',
                    post.user_reaction === r.emoji
                      ? 'bg-brand-100 border-brand-300 text-brand-700'
                      : 'bg-gray-50 border-gray-200 text-gray-600 hover:bg-brand-50 hover:border-brand-200'
                  )}
                >
                  <span>{r.emoji}</span>
                  <span>{r.count}</span>
                </button>
              ))}
            </div>
          )}

          {/* Action bar */}
          <div className="flex items-center gap-4 mt-4 pt-3 border-t border-brand-50">
            {/* Like */}
            <button
              onClick={handleLike}
              disabled={!sessionToken}
              className={cn(
                'flex items-center gap-1.5 text-sm font-medium transition-all',
                post.user_liked ? 'text-brand-500' : 'text-gray-400 hover:text-brand-400'
              )}
            >
              <Heart className={cn('w-4 h-4', post.user_liked && 'fill-brand-500')} />
              <span>{post.likes_count ?? 0}</span>
            </button>

            {/* Comment */}
            <button
              onClick={() => setShowComments(true)}
              className="flex items-center gap-1.5 text-sm font-medium text-gray-400 hover:text-brand-400 transition-all"
            >
              <MessageCircle className="w-4 h-4" />
              <span>{post.comments_count ?? 0}</span>
            </button>

            {/* React */}
            <div className="relative ml-auto">
              <button
                onClick={() => setShowReactions(!showReactions)}
                disabled={!sessionToken}
                className="flex items-center gap-1.5 text-sm font-medium text-gray-400 hover:text-accent-500 transition-all"
              >
                {post.user_reaction ?? <SmilePlus className="w-4 h-4" />}
              </button>

              {showReactions && (
                <div className="absolute bottom-8 right-0 flex items-center gap-1 bg-white rounded-2xl shadow-xl border border-brand-100 px-3 py-2 z-20">
                  {REACTIONS.map((emoji) => (
                    <button
                      key={emoji}
                      onClick={() => handleReact(emoji)}
                      className="text-xl hover:scale-125 transition-transform"
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </article>

      {showComments && (
        <CommentDrawer
          post={post}
          onClose={() => setShowComments(false)}
          onCommentAdded={() => onUpdate({ ...post, comments_count: (post.comments_count ?? 0) + 1 })}
        />
      )}
    </>
  )
}
