import { useEffect, useState } from 'react'
import { ExternalLink, Loader2, RefreshCw } from 'lucide-react'
import { formatDistanceToNow } from 'date-fns'
import { supabase } from '@/lib/supabase'

// One blended band, built server-side by the `trends` edge function from
// GNews (showbiz, beauty, campus, sports), Google Trends GH and YouTube GH.
// The browser keeps a localStorage copy purely as an offline fallback — the
// edge function caches for everyone, so quota is spent once per 15 minutes.

const CACHE_KEY = 'leggigram:ghana-trends-v2'
const CACHE_TTL_MS = 15 * 60 * 1000
const TTL_JITTER_MS = 5 * 60 * 1000

interface TrendItem {
  id: string
  title: string
  description: string | null
  url: string | null
  image: string | null
  source: string
  published_at: string | null
  tag: string
}

interface TrendsPayload {
  updated_at: string
  items: TrendItem[]
}

const TAG_META: Record<string, { label: string; emoji: string; chip: string; icon: string }> = {
  Showbiz: { label: 'Showbiz', emoji: '✨', chip: 'bg-gradient-to-r from-purple-500 to-pink-500 text-white', icon: '🎬' },
  Beauty: { label: 'Beauty & Fashion', emoji: '💄', chip: 'bg-gradient-to-r from-brand-400 to-accent-500 text-white', icon: '💅' },
  Campus: { label: 'Campus', emoji: '🏫', chip: 'bg-brand-500 text-white', icon: '🎒' },
  Sports: { label: 'Sports', emoji: '⚽', chip: 'bg-green-600 text-white', icon: '🏅' },
  Watch: { label: 'Watch', emoji: '📺', chip: 'bg-red-600 text-white', icon: '▶️' },
  Searches: { label: 'Hot Search', emoji: '🔎', chip: 'bg-gray-900 text-white', icon: '📈' },
}

const tagMeta = (tag: string) => TAG_META[tag] ?? TAG_META.Campus

export default function AutoTrends() {
  const [payload, setPayload] = useState<TrendsPayload | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = async (force = false) => {
    const cached = localStorage.getItem(CACHE_KEY)
    let stale: TrendsPayload | null = null
    if (cached) {
      try {
        stale = JSON.parse(cached) as TrendsPayload
      } catch {
        localStorage.removeItem(CACHE_KEY)
      }
    }

    const cachedAt = stale ? new Date(stale.updated_at).getTime() : 0
    if (!force && stale && Date.now() - cachedAt < CACHE_TTL_MS + Math.random() * TTL_JITTER_MS) {
      setPayload(stale)
      setLoading(false)
      return
    }

    // Paint the fallback immediately, then ask the edge function (which
    // shares one cache across all students) for a fresh blend. Skip the
    // network entirely while the tab is hidden.
    if (stale && !force) {
      setPayload(stale)
      setLoading(false)
    } else {
      setLoading(true)
    }
    if (document.visibilityState !== 'visible') return

    try {
      const { data, error: fnError } = await supabase.functions.invoke<TrendsPayload>('trends')
      if (fnError) throw fnError
      if (!data || !Array.isArray(data.items)) throw new Error('Unexpected trends payload.')
      if (data.items.length === 0) throw new Error('No trends came back.')
      setPayload(data)
      localStorage.setItem(CACHE_KEY, JSON.stringify(data))
      setError(null)
    } catch (err) {
      // Keep whatever we already have on screen; only complain from cold.
      if (!stale) setError('Could not load Ghana trends right now.')
      console.error(err)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  const items = payload?.items ?? []

  return (
    <div className="mb-8">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <span className="text-base">🇬🇭</span>
          <h2 className="text-sm font-bold text-gray-700 uppercase tracking-wide">Trending in Ghana</h2>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[10px] text-gray-400 hidden sm:inline">GNews · Google Trends · YouTube</span>
          <button
            onClick={() => load(true)}
            className="text-brand-400 hover:text-brand-600 transition-colors"
            title="Refresh"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-8 text-brand-400 text-sm">
          <Loader2 className="w-4 h-4 animate-spin" /> Pulling Ghana's hottest stories…
        </div>
      ) : error ? (
        <div className="text-center text-xs text-gray-400 py-4">
          <span className="text-brand-200 text-lg">📡</span>
          <p>{error}</p>
          <p className="mt-1">
            Posters' hand-picked trends below still work. If this keeps happening, make sure the{' '}
            <code className="text-[10px] bg-brand-50 px-1 py-0.5 rounded">trends</code> edge function is deployed and{' '}
            <code className="text-[10px] bg-brand-50 px-1 py-0.5 rounded">supabase/trends-cache.sql</code> has been run.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {items.map((t) => {
            const meta = tagMeta(t.tag)
            const Wrapper = t.url ? 'a' : 'div'
            return (
              <Wrapper
                key={t.id}
                {...(t.url ? { href: t.url, target: '_blank', rel: 'noopener noreferrer' } : {})}
                className="group block bg-white rounded-2xl border border-brand-100 shadow-sm hover:shadow-md transition-shadow overflow-hidden"
              >
                {t.image && (
                  <div className="h-24 w-full overflow-hidden bg-brand-50">
                    <img
                      src={t.image}
                      alt=""
                      loading="lazy"
                      className="h-full w-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                    />
                  </div>
                )}
                <div className="p-3.5">
                  <div className="flex items-center gap-2 mb-1.5">
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${meta.chip}`}>
                      {meta.emoji} {meta.label}
                    </span>
                    {t.published_at && (
                      <span className="text-[10px] text-gray-400 truncate">
                        {formatDistanceToNow(new Date(t.published_at), { addSuffix: false })} ago
                      </span>
                    )}
                  </div>
                  <h3 className="font-semibold text-gray-800 text-sm leading-snug line-clamp-2">{t.title}</h3>
                  {t.description && <p className="text-xs text-gray-500 mt-1 line-clamp-2">{t.description}</p>}
                  <div className="flex items-center justify-between mt-2">
                    <span className="text-[10px] text-gray-400 truncate">via {t.source}</span>
                    {t.url && <ExternalLink className="w-3.5 h-3.5 text-brand-400 flex-shrink-0" />}
                  </div>
                </div>
              </Wrapper>
            )
          })}
        </div>
      )}
    </div>
  )
}
