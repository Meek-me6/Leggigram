import { useState } from 'react'
import { X, Loader2 } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/contexts/auth'

interface Props {
  onClose: () => void
  onAdded: () => void
}

const SOURCES = ['TikTok', 'Instagram', 'Facebook', 'Twitter/X', 'YouTube', 'Other']

export default function AddTrendzModal({ onClose, onAdded }: Props) {
  const { profile, sessionToken } = useAuth()
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [embedUrl, setEmbedUrl] = useState('')
  const [source, setSource] = useState('TikTok')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!profile || !sessionToken || !title.trim()) return
    setError(null)
    setSubmitting(true)

    // Session-verified write; server validates title/link and role.
    const { error: rpcError } = await supabase.rpc('add_trend_item', {
      p_session: sessionToken,
      p_title: title.trim(),
      p_description: description.trim() || null,
      p_embed_url: embedUrl.trim() || null,
      p_source: source,
    })

    setSubmitting(false)
    if (rpcError) {
      setError(rpcError.message)
      return
    }

    onAdded()
    onClose()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
      <div className="absolute inset-0 bg-black/30 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl z-10">
        <div className="flex items-center justify-between px-6 py-4 border-b border-brand-100">
          <h3 className="font-bold text-gray-800">Add a Trend 🔥</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-brand-500">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="px-6 py-5 space-y-4">
          <div>
            <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1.5">Source</label>
            <div className="flex flex-wrap gap-2">
              {SOURCES.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setSource(s)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all ${
                    source === s
                      ? 'bg-brand-500 text-white border-brand-500'
                      : 'bg-brand-50 text-gray-600 border-brand-200 hover:border-brand-400'
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1.5">Title *</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. #GhanaTok is taking over"
              required
              className="w-full px-4 py-3 rounded-xl border border-brand-200 bg-brand-50/50 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400 focus:border-transparent"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1.5">Short description</label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={2}
              placeholder="What's the trend about?"
              className="w-full px-4 py-3 rounded-xl border border-brand-200 bg-brand-50/50 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400 focus:border-transparent resize-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1.5">Link (optional)</label>
            <input
              type="url"
              value={embedUrl}
              onChange={(e) => setEmbedUrl(e.target.value)}
              placeholder="https://…"
              className="w-full px-4 py-3 rounded-xl border border-brand-200 bg-brand-50/50 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400 focus:border-transparent"
            />
          </div>

          {error && <p className="text-sm text-red-500 bg-red-50 border border-red-200 rounded-xl px-4 py-2.5">{error}</p>}

          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-3 rounded-2xl border border-brand-200 text-gray-600 font-semibold text-sm hover:bg-brand-50 transition"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!title.trim() || submitting}
              className="flex-1 py-3 rounded-2xl bg-gradient-to-r from-brand-500 to-accent-500 text-white font-semibold text-sm shadow-md hover:shadow-lg transition disabled:opacity-50 flex items-center justify-center gap-2"
            >
              {submitting ? <><Loader2 className="w-4 h-4 animate-spin" /> Adding…</> : 'Add Trend 🔥'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
