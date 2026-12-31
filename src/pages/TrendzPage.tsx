import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ExternalLink, Flame, TrendingUp, Plus, Loader2, RefreshCw } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/contexts/auth'
import { cn } from '@/lib/utils'
import type { PostSection, TrendingPost, TrendzItem } from '@/lib/database.types'
import { formatDistanceToNow } from 'date-fns'
import AddTrendzModal from '@/components/AddTrendzModal'
import AutoTrends from '@/components/AutoTrends'

const WINDOWS: { key: string; label: string; hours: number }[] = [
  { key: 'now', label: 'Now', hours: 6 },
  { key: 'today', label: 'Today', hours: 24 },
  { key: 'week', label: 'This Week', hours: 168 },
]

const SECTION_META: Record<PostSection, { label: string; emoji: string; to: string }> = {
  campus_gist: { label: 'Campus Gist', emoji: '💬', to: '/campus-gist' },
  scoop: { label: 'Scoop', emoji: '✍️', to: '/scoop' },
  news: { label: 'News', emoji: '📰', to: '/news' },
}

const SOURCE_COLORS: Record<string, string> = {
  tiktok: 'bg-gray-900 text-white',
  instagram: 'bg-gradient-to-r from-purple-500 to-pink-500 text-white',
  facebook: 'bg-blue-600 text-white',
  twitter: 'bg-sky-500 text-white',
  x: 'bg-gray-900 text-white',
  youtube: 'bg-red-600 text-white',
  other: 'bg-brand-500 text-white',
}

const getSourceColor = (source: string | null) => {
  const key = source ? source.toLowerCase().split('/')[0].trim() : ''
  return SOURCE_COLORS[key] ?? SOURCE_COLORS.other
}

export default function TrendzPage() {
  const { isPoster } = useAuth()
  const [windowKey, setWindowKey] = useState('now')
  const [rows, setRows] = useState<TrendingPost[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const lastUpdated = useRef<Date | null>(null)
  const [stamp, setStamp] = useState<string | null>(null)

  const [items, setItems] = useState<TrendzItem[]>([])
  const [itemsLoading, setItemsLoading] = useState(true)
  const [showAdd, setShowAdd] = useState(false)

  const activeHours = WINDOWS.find((w) => w.key === windowKey)?.hours ?? 24

  const fetchTrending = async (hours: number) => {
    setLoading(true)
    const { data, error: rpcError } = await supabase.rpc('trending_posts', {
      p_hours: hours,
      p_limit: 10,
    })
    if (rpcError) {
      setError(rpcError.message)
    } else {
      setError(null)
      setRows((data as TrendingPost[]) ?? [])
      lastUpdated.current = new Date()
      setStamp('just now')
    }
    setLoading(false)
  }

  const fetchItems = async () => {
    setItemsLoading(true)
    const { data } = await supabase
      .from('trendz_items')
      .select('*, author:profiles(*)')
      .order('created_at', { ascending: false })
      .limit(12)
    setItems((data as TrendzItem[]) ?? [])
    setItemsLoading(false)
  }

  useEffect(() => {
    // Deferred start: no synchronous state updates inside the effect body.
    queueMicrotask(() => {
      fetchTrending(activeHours)
      fetchItems()
    })
  }, [activeHours])

  // Keep the ranking fresh only while the student is actually looking at the
  // tab: poll every minute when visible, stop entirely when hidden, and fetch
  // immediately on return if the data is older than a minute.
  useEffect(() => {
    const refetch = setInterval(() => {
      if (document.visibilityState === 'visible') fetchTrending(activeHours)
    }, 60_000)
    const ticker = setInterval(() => {
      const stampDate = lastUpdated.current
      if (!stampDate) return
      const seconds = Math.max(0, Math.round((Date.now() - stampDate.getTime()) / 1000))
      setStamp(seconds < 60 ? `${seconds}s ago` : `${Math.round(seconds / 60)}m ago`)
    }, 15_000)
    const onVisibility = () => {
      if (document.visibilityState !== 'visible') return
      const stampDate = lastUpdated.current
      if (!stampDate || Date.now() - stampDate.getTime() > 60_000) fetchTrending(activeHours)
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      clearInterval(refetch)
      clearInterval(ticker)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [activeHours])

  const updatedLabel = stamp

  return (
    <div className="max-w-2xl mx-auto px-4 py-6">
      {/* Header */}
      <div className="flex items-start justify-between mb-6">
        <div>
          <div className="flex items-center gap-3 mb-2">
            <span className="text-3xl">🔥</span>
            <div>
              <h1 className="text-2xl font-bold text-gray-900">Trendz</h1>
              <p className="text-sm text-brand-500">What's popping on campus right now</p>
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

      {/* Time window tabs */}
      <div className="flex items-center justify-between mb-4">
        <div className="flex rounded-2xl bg-brand-50 p-1">
          {WINDOWS.map((w) => (
            <button
              key={w.key}
              onClick={() => setWindowKey(w.key)}
              className={cn(
                'px-4 py-1.5 rounded-xl text-xs font-semibold transition-all',
                windowKey === w.key
                  ? 'bg-white shadow text-brand-600'
                  : 'text-gray-500 hover:text-brand-500'
              )}
            >
              {w.label}
            </button>
          ))}
        </div>
        {updatedLabel && (
          <span className="flex items-center gap-1 text-[10px] text-gray-400">
            <RefreshCw className="w-3 h-3" />
            Updated {updatedLabel}
          </span>
        )}
      </div>

      {/* Layer 1: internal leaderboard */}
      <div className="flex items-center gap-2 mb-3">
        <Flame className="w-4 h-4 text-orange-500" />
        <h2 className="text-sm font-bold text-gray-700 uppercase tracking-wide">Hot on Leggigram</h2>
      </div>

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-10 text-brand-400 text-sm">
          <Loader2 className="w-4 h-4 animate-spin" /> Heating up the ranking…
        </div>
      ) : error ? (
        <div className="text-sm text-red-500 bg-red-50 border border-red-200 rounded-2xl px-4 py-3 mb-6">
          Couldn't load the ranking: {error}
          <span className="block text-xs text-red-400 mt-1">
            If this mentions a missing function, run supabase/trendz.sql in the Supabase SQL Editor.
          </span>
        </div>
      ) : rows.length === 0 ? (
        <div className="text-center text-gray-400 text-sm py-8 mb-6">
          Nothing is heating up in this window yet. React to posts elsewhere and watch them climb. 🔥
        </div>
      ) : (
        <div className="space-y-2.5 mb-8">
          {rows.map((row, i) => {
            const meta = SECTION_META[row.section] ?? SECTION_META.campus_gist
            return (
              <div
                key={row.id}
                className="flex items-center gap-3 bg-white rounded-2xl border border-brand-100 p-3 shadow-sm hover:shadow-md transition-shadow"
              >
                <span
                  className={cn(
                    'w-8 h-8 rounded-xl flex items-center justify-center font-bold text-sm flex-shrink-0',
                    i === 0
                      ? 'bg-gradient-to-br from-orange-400 to-brand-500 text-white'
                      : i === 1
                        ? 'bg-brand-100 text-brand-700'
                        : 'bg-brand-50 text-brand-500'
                  )}
                >
                  {i + 1}
                </span>

                {row.image_url ? (
                  <img
                    src={row.image_url}
                    alt=""
                    className="w-14 h-14 rounded-xl object-cover flex-shrink-0"
                  />
                ) : (
                  <div className="w-14 h-14 rounded-xl bg-brand-50 flex items-center justify-center text-2xl flex-shrink-0">
                    {meta.emoji}
                  </div>
                )}

                <div className="flex-1 min-w-0">
                  <Link
                    to={meta.to}
                    className="inline-flex items-center gap-1 text-[10px] font-bold text-brand-500 bg-brand-50 hover:bg-brand-100 px-2 py-0.5 rounded-full transition"
                  >
                    {meta.emoji} {meta.label}
                  </Link>
                  <p className="text-sm font-semibold text-gray-800 truncate mt-1">
                    {row.title ?? row.content}
                  </p>
                  <p className="text-[11px] text-gray-400 truncate">
                    by @{row.author_username} · {formatDistanceToNow(new Date(row.created_at), { addSuffix: false })} ago
                  </p>
                </div>

                <div className="text-right flex-shrink-0">
                  <p className="text-xs font-bold text-orange-500">🔥 {row.score ?? '—'}</p>
                  <p className="text-[10px] text-gray-400">
                    ❤️ {row.likes_count} · 💬 {row.comments_count} · 😮 {row.reactions_count}
                  </p>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Layer 2: auto-pulled Ghana trends */}
      <AutoTrends />

      {/* Layer 3: curated external trends */}
      <div className="flex items-center gap-2 mb-3">
        <TrendingUp className="w-4 h-4 text-brand-500" />
        <h2 className="text-sm font-bold text-gray-700 uppercase tracking-wide">Hand-picked by posters</h2>
      </div>

      {itemsLoading ? (
        <div className="flex items-center justify-center gap-2 py-8 text-brand-400 text-sm">
          <Loader2 className="w-4 h-4 animate-spin" /> Loading curated trends…
        </div>
      ) : items.length === 0 ? (
        <div className="text-center text-gray-400 text-sm py-6">
          No curated trends yet. Posters can add some! 🔥
        </div>
      ) : (
        <div className="space-y-2.5">
          {items.map((item) => {
            const cardBody = (
              <div className="flex items-start justify-between gap-3">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1">
                    {item.source && (
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${getSourceColor(item.source)}`}>
                        {item.source}
                      </span>
                    )}
                    <span className="text-[10px] text-gray-400">
                      {formatDistanceToNow(new Date(item.created_at), { addSuffix: false })} ago
                    </span>
                  </div>
                  <h3 className="font-semibold text-gray-800 text-sm truncate">{item.title}</h3>
                  {item.description && (
                    <p className="text-xs text-gray-500 mt-0.5 truncate">{item.description}</p>
                  )}
                </div>
                {item.embed_url && (
                  <ExternalLink className="w-4 h-4 text-brand-400 flex-shrink-0 mt-1" />
                )}
              </div>
            )

            // Linkless items render as a plain card — an anchor without
            // href used to look clickable while doing nothing.
            return item.embed_url ? (
              <a
                key={item.id}
                href={item.embed_url}
                target="_blank"
                rel="noopener noreferrer"
                className="block bg-white rounded-2xl border border-brand-100 p-3.5 shadow-sm hover:shadow-md transition-shadow"
              >
                {cardBody}
              </a>
            ) : (
              <div
                key={item.id}
                className="block bg-white rounded-2xl border border-brand-100 p-3.5 shadow-sm"
              >
                {cardBody}
              </div>
            )
          })}
        </div>
      )}

      {showAdd && <AddTrendzModal onClose={() => setShowAdd(false)} onAdded={fetchItems} />}
    </div>
  )
}
