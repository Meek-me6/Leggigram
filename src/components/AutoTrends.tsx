import { useEffect, useState } from 'react'
import { ExternalLink, Loader2, RefreshCw, Globe } from 'lucide-react'
import { formatDistanceToNow } from 'date-fns'

const GNEWS_API_KEY = import.meta.env.VITE_GNEWS_API_KEY as string | undefined
const CACHE_KEY = 'leggigram:ghana-trends'
const CACHE_TTL_MS = 15 * 60 * 1000 // keeps us inside GNews' daily request quota
// Randomise the expiry per browser so many students don't all hit GNews at once
const TTL_JITTER_MS = 5 * 60 * 1000

interface AutoTrend {
  id: string
  title: string
  description: string | null
  url: string
  source: string
  publishedAt: string
  tag: 'Showbiz' | 'Sports' | 'Campus'
}

interface GNewsArticle {
  title: string
  description: string | null
  url: string
  image: string | null
  publishedAt: string
  source: { name: string }
}

const TAG_STYLES: Record<AutoTrend['tag'], string> = {
  Showbiz: 'bg-gradient-to-r from-purple-500 to-pink-500 text-white',
  Sports: 'bg-green-600 text-white',
  Campus: 'bg-brand-500 text-white',
}

function toTrend(a: GNewsArticle, tag: AutoTrend['tag']): AutoTrend {
  return {
    id: a.url,
    title: a.title,
    description: a.description ? a.description.slice(0, 180) : null,
    url: a.url,
    source: a.source?.name ?? 'Ghana',
    publishedAt: a.publishedAt,
    tag,
  }
}

async function gnews(path: string, params: Record<string, string>): Promise<GNewsArticle[]> {
  const query = new URLSearchParams({ ...params, lang: 'en', apikey: GNEWS_API_KEY ?? '' })
  const res = await fetch(`https://gnews.io/api/v4/${path}?${query.toString()}`)
  if (!res.ok) throw new Error(`GNews error ${res.status}`)
  const json = (await res.json()) as { articles?: GNewsArticle[] }
  return json.articles ?? []
}

async function fetchGhanaTrends(): Promise<AutoTrend[]> {
  // Three slices of Ghanaian internet that students actually talk about.
  // Each fetch fails independently so one bad topic never empties the band.
  const [showbiz, sports, campus] = await Promise.allSettled([
    gnews('top-headlines', { topic: 'entertainment', country: 'gh', max: '6' }),
    gnews('top-headlines', { topic: 'sports', country: 'gh', max: '4' }),
    gnews('search', {
      q: 'campus OR university OR "senior high school"',
      country: 'gh',
      max: '4',
    }),
  ])

  const collected: AutoTrend[] = []
  if (showbiz.status === 'fulfilled') collected.push(...showbiz.value.map((a) => toTrend(a, 'Showbiz')))
  if (sports.status === 'fulfilled') collected.push(...sports.value.map((a) => toTrend(a, 'Sports')))
  if (campus.status === 'fulfilled') collected.push(...campus.value.map((a) => toTrend(a, 'Campus')))

  // Drop duplicates (same story syndicated across outlets), newest first
  const seen = new Set<string>()
  const deduped = collected
    .sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime())
    .filter((t) => {
      const key = t.title.toLowerCase().slice(0, 60)
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })

  // Round-robin the tags so one topic can't monopolise the band
  const order: AutoTrend['tag'][] = ['Showbiz', 'Sports', 'Campus']
  const mixed: AutoTrend[] = []
  for (let round = 0; mixed.length < deduped.length; round++) {
    for (const tag of order) {
      const next = deduped.find((t) => t.tag === tag && !mixed.includes(t))
      if (next) mixed.push(next)
    }
    if (round > deduped.length) break
  }

  return mixed.slice(0, 10)
}

export default function AutoTrends() {
  const [items, setItems] = useState<AutoTrend[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = async (force = false) => {
    if (!GNEWS_API_KEY) {
      setLoading(false)
      return
    }

    const cached = localStorage.getItem(CACHE_KEY)
    let stale: { savedAt: number; items: AutoTrend[] } | null = null
    if (cached) {
      try {
        stale = JSON.parse(cached)
      } catch {
        localStorage.removeItem(CACHE_KEY)
      }
    }

    // Fresh cache (expiry jittered per browser) serves straight from storage.
    if (!force && stale && Date.now() - stale.savedAt < CACHE_TTL_MS + Math.random() * TTL_JITTER_MS) {
      setItems(stale.items)
      setLoading(false)
      return
    }

    // Background revalidation waits until the tab is visible again;
    // a forced refresh (user gesture) always proceeds.
    if (!force && document.visibilityState !== 'visible') {
      if (stale) setItems(stale.items)
      setLoading(false)
      return
    }

    // Expired cache: paint what we already have, then revalidate.
    if (stale && !force) {
      setItems(stale.items)
      setLoading(false)
    } else {
      setLoading(true)
    }

    setError(null)
    try {
      const fresh = await fetchGhanaTrends()
      if (fresh.length === 0) throw new Error('GNews returned no Ghana trends.')
      setItems(fresh)
      localStorage.setItem(CACHE_KEY, JSON.stringify({ savedAt: Date.now(), items: fresh }))
    } catch (err) {
      // Keep the cached items on screen; only surface an error when we had nothing.
      if (!stale) setError('Could not load Ghana trends right now.')
      console.error(err)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    // Deferred start: no synchronous state updates inside the effect body.
    queueMicrotask(load)
  }, [])

  if (!GNEWS_API_KEY) {
    return (
      <p className="text-[10px] text-gray-300 text-center">
        Auto trends are off — add VITE_GNEWS_API_KEY to .env to switch them on.
      </p>
    )
  }

  return (
    <div className="mb-8">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <span className="text-base">🇬🇭</span>
          <h2 className="text-sm font-bold text-gray-700 uppercase tracking-wide">Trending in Ghana</h2>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[10px] text-gray-400">auto-updated · via GNews</span>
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
          <Globe className="w-4 h-4 mx-auto mb-1 text-brand-200" />
          {error} Posters' hand-picked trends below still work.
        </div>
      ) : (
        <div className="space-y-2.5">
          {items.map((t) => (
            <a
              key={t.id}
              href={t.url}
              target="_blank"
              rel="noopener noreferrer"
              className="block bg-white rounded-2xl border border-brand-100 p-3.5 shadow-sm hover:shadow-md transition-shadow"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1">
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${TAG_STYLES[t.tag]}`}>
                      {t.tag}
                    </span>
                    <span className="text-[10px] text-gray-400 truncate">
                      {t.source} · {formatDistanceToNow(new Date(t.publishedAt), { addSuffix: false })} ago
                    </span>
                  </div>
                  <h3 className="font-semibold text-gray-800 text-sm leading-snug line-clamp-2">{t.title}</h3>
                  {t.description && (
                    <p className="text-xs text-gray-500 mt-0.5 truncate">{t.description}</p>
                  )}
                </div>
                <ExternalLink className="w-4 h-4 text-brand-400 flex-shrink-0 mt-1" />
              </div>
            </a>
          ))}
        </div>
      )}
    </div>
  )
}
