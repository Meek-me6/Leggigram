import { useEffect, useState } from 'react'
import { ExternalLink, TrendingUp, Plus } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/contexts/AuthContext'
import type { TrendzItem } from '@/lib/database.types'
import { formatDistanceToNow } from 'date-fns'
import PostFeed from '@/components/PostFeed'
import AddTrendzModal from '@/components/AddTrendzModal'

export default function TrendzPage() {
  const { isPoster } = useAuth()
  const [items, setItems] = useState<TrendzItem[]>([])
  const [loading, setLoading] = useState(true)
  const [showAdd, setShowAdd] = useState(false)

  const fetchItems = async () => {
    setLoading(true)
    const { data } = await supabase
      .from('trendz_items')
      .select('*, author:profiles(*)')
      .order('created_at', { ascending: false })
      .limit(10)
    setItems((data as TrendzItem[]) ?? [])
    setLoading(false)
  }

  useEffect(() => {
    fetchItems()
  }, [])

  const SOURCE_COLORS: Record<string, string> = {
    tiktok: 'bg-gray-900 text-white',
    instagram: 'bg-gradient-to-r from-purple-500 to-pink-500 text-white',
    facebook: 'bg-blue-600 text-white',
    twitter: 'bg-sky-500 text-white',
    x: 'bg-gray-900 text-white',
    youtube: 'bg-red-600 text-white',
    other: 'bg-brand-500 text-white',
  }

  // "Twitter/X" → "twitter", "TikTok" → "tiktok", unknown → "other"
  const getSourceColor = (source: string | null) => {
    const key = source ? source.toLowerCase().split('/')[0].trim() : ''
    return SOURCE_COLORS[key] ?? SOURCE_COLORS.other
  }

  return (
    <div className="max-w-2xl mx-auto px-4 py-6">
      {/* Header */}
      <div className="flex items-start justify-between mb-6">
        <div>
          <div className="flex items-center gap-3 mb-2">
            <span className="text-3xl">🔥</span>
            <div>
              <h1 className="text-2xl font-bold text-gray-900">Trendz</h1>
              <p className="text-sm text-brand-500">What's popping on the internet 🌐</p>
            </div>
          </div>
          <div className="h-1 w-16 rounded-full bg-gradient-to-r from-orange-400 to-brand-400" />
        </div>
        {isPoster && (
          <button
            onClick={() => setShowAdd(true)}
            className="flex items-center gap-1.5 text-xs font-semibold text-brand-600 bg-brand-50 hover:bg-brand-100 border border-brand-200 px-3 py-2 rounded-xl transition"
          >
            <Plus className="w-3.5 h-3.5" /> Add Trend
          </button>
        )}
      </div>

      {/* Curated trends */}
      {loading ? (
        <div className="text-center text-brand-400 text-sm py-8">Loading trends…</div>
      ) : items.length === 0 ? (
        <div className="text-center text-gray-400 text-sm py-6 mb-6">
          No curated trends yet. Posters can add some! 🔥
        </div>
      ) : (
        <div className="space-y-3 mb-8">
          <div className="flex items-center gap-2 mb-4">
            <TrendingUp className="w-4 h-4 text-orange-500" />
            <h2 className="text-sm font-bold text-gray-700 uppercase tracking-wide">Curated Trends</h2>
          </div>
          {items.map((item) => (
            <div key={item.id} className="bg-white rounded-2xl border border-brand-100 p-4 shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <div className="flex-1">
                  <div className="flex items-center gap-2 mb-1.5">
                    {item.source && (
                      <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${getSourceColor(item.source)}`}>
                        {item.source}
                      </span>
                    )}
                    <span className="text-xs text-gray-400">
                      {formatDistanceToNow(new Date(item.created_at), { addSuffix: true })}
                    </span>
                  </div>
                  <h3 className="font-semibold text-gray-800 text-sm">{item.title}</h3>
                  {item.description && (
                    <p className="text-xs text-gray-500 mt-1 leading-relaxed">{item.description}</p>
                  )}
                </div>
                {item.embed_url && (
                  <a
                    href={item.embed_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-shrink-0 text-brand-400 hover:text-brand-600 transition-colors"
                  >
                    <ExternalLink className="w-4 h-4" />
                  </a>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Posts tagged as trendz */}
      <div className="flex items-center gap-2 mb-4">
        <span className="text-sm font-bold text-gray-700 uppercase tracking-wide">Trendz Posts</span>
      </div>
      <PostFeed
        section="trendz"
        emptyMessage="No trendz posts yet. Posters can share what's trending! 🔥"
      />

      {showAdd && <AddTrendzModal onClose={() => setShowAdd(false)} onAdded={fetchItems} />}
    </div>
  )
}
