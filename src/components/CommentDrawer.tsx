import { useEffect, useState, useRef } from 'react'
import { X, Send } from 'lucide-react'
import { formatDistanceToNow } from 'date-fns'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/contexts/auth'
import type { Comment, Post } from '@/lib/database.types'

interface Props {
  post: Post
  onClose: () => void
  onCommentAdded: () => void
}

export default function CommentDrawer({ post, onClose, onCommentAdded }: Props) {
  const { profile, sessionToken } = useAuth()
  const [comments, setComments] = useState<Comment[]>([])
  const [text, setText] = useState('')
  const [loading, setLoading] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const bottomRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const fetchComments = async () => {
      setLoading(true)
      const { data } = await supabase
        .from('comments')
        .select('*, author:profiles(*)')
        .eq('post_id', post.id)
        .order('created_at', { ascending: true })
      setComments((data as Comment[]) ?? [])
      setLoading(false)
    }
    fetchComments()
  }, [post.id])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [comments])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!profile || !sessionToken || !text.trim() || submitting) return
    setSubmitting(true)
    setError(null)

    // Session-verified write; the RPC returns the comment with its author.
    const { data, error: rpcError } = await supabase.rpc('add_comment', {
      p_session: sessionToken,
      p_post_id: post.id,
      p_content: text.trim(),
    })

    setSubmitting(false)
    if (rpcError || !data) {
      setError(rpcError?.message ?? 'Could not post that comment.')
      return
    }

    setComments((prev) => [...prev, data as Comment])
    onCommentAdded()
    setText('')
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
      <div className="absolute inset-0 bg-black/30 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full sm:max-w-lg bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl z-10 flex flex-col max-h-[80vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-brand-100">
          <h3 className="font-bold text-gray-800">Comments</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-brand-500 transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Comments list */}
        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
          {loading && (
            <div className="text-center text-brand-400 text-sm py-8">Loading comments…</div>
          )}
          {!loading && comments.length === 0 && (
            <div className="text-center text-gray-400 text-sm py-8">
              No comments yet. Be the first! 🌸
            </div>
          )}
          {comments.map((c) => {
            const name = c.author?.display_name ?? c.author?.username ?? 'Someone'
            const initials = name[0]?.toUpperCase() ?? '?'
            return (
              <div key={c.id} className="flex gap-3">
                <div className="w-8 h-8 rounded-full bg-gradient-to-br from-brand-300 to-accent-400 flex items-center justify-center text-white text-xs font-bold flex-shrink-0">
                  {initials}
                </div>
                <div className="flex-1">
                  <div className="bg-brand-50 rounded-2xl rounded-tl-sm px-4 py-2.5">
                    <p className="text-xs font-semibold text-brand-600 mb-0.5">{name}</p>
                    <p className="text-sm text-gray-700">{c.content}</p>
                  </div>
                  <p className="text-xs text-gray-400 mt-1 ml-2">
                    {formatDistanceToNow(new Date(c.created_at), { addSuffix: true })}
                  </p>
                </div>
              </div>
            )
          })}
          <div ref={bottomRef} />
        </div>

        {/* Input */}
        {profile ? (
          <form onSubmit={handleSubmit} className="px-6 py-4 border-t border-brand-100 flex flex-col gap-1">
            {error && <p className="text-xs text-red-500">{error}</p>}
            <div className="flex gap-3 items-center">
            <input
              type="text"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Write a comment…"
              className="flex-1 px-4 py-2.5 rounded-2xl border border-brand-200 bg-brand-50 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400 focus:border-transparent"
            />
            <button
              type="submit"
              disabled={!text.trim() || submitting}
              className="w-10 h-10 rounded-full bg-gradient-to-br from-brand-500 to-accent-500 text-white flex items-center justify-center shadow-md disabled:opacity-50 hover:shadow-lg transition"
            >
              <Send className="w-4 h-4" />
            </button>
            </div>
          </form>
        ) : (
          <p className="text-center text-xs text-gray-400 px-6 py-4">Sign in to comment.</p>
        )}
      </div>
    </div>
  )
}
