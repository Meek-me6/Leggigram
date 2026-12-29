// ============================================================
// Leggigram — Edge Function: trends
// Aggregates real trend signals for Ghana and serves ONE blended,
// cached payload to every student, so API keys stay server-side
// and the GNews/YouTube quotas are spent once per 15 minutes
// for the whole school, not once per browser.
//
// Sources:
//   - GNews        (GH entertainment, beauty/fashion search, campus, sports)
//   - Google Trends GH daily RSS (captures TikTok-origin searches: songs,
//                   challenges, personalities)
//   - YouTube GH trending (free Data API; TikTok sounds surface here fast)
//
// Blend policy for a girls-first platform: Showbiz and Beauty lead,
// Campus/Vibes follow, YouTube and Google searches fill the rest, and
// Sports is guaranteed a slice of every cycle (~1 in 6 slots ≈ 15-20%).
//
// Deploy:
//   supabase functions deploy trends
//   supabase secrets set GNEWS_API_KEY=... YOUTUBE_API_KEY=...
// ============================================================

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? ''
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
const GNEWS_API_KEY = Deno.env.get('GNEWS_API_KEY') ?? ''
const YOUTUBE_API_KEY = Deno.env.get('YOUTUBE_API_KEY') ?? ''

const CACHE_KEY = 'ghana-trends'
const CACHE_TTL_MS = 15 * 60 * 1000
const TARGET_ITEMS = 14

// Slot order per blend cycle — Sports is early enough that a full cycle
// always includes it, keeping the girls-first tilt without dropping it.
const TAG_ORDER = ['Showbiz', 'Beauty', 'Sports', 'Watch', 'Searches', 'Campus']

export interface TrendItem {
  id: string
  title: string
  description: string | null
  url: string | null
  image: string | null
  source: string
  published_at: string | null
  tag: string
}

interface GNewsArticle {
  title: string
  description: string | null
  url: string
  image: string | null
  publishedAt: string
  source: { name: string }
}

interface YouTubeItem {
  id: string
  snippet: {
    title: string
    description: string
    channelTitle: string
    publishedAt: string
    thumbnails: { high?: { url: string }; medium?: { url: string } }
  }
}

const stripTags = (s: string) =>
  s
    .replace(/<!\[CDATA\[|\]\]>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .trim()

function fromGNews(a: GNewsArticle, tag: string): TrendItem {
  return {
    id: a.url,
    title: stripTags(a.title),
    description: a.description ? a.description.slice(0, 180) : null,
    url: a.url,
    image: a.image ?? null,
    source: a.source?.name ?? 'Ghana',
    published_at: a.publishedAt ?? null,
    tag,
  }
}

async function gnews(path: string, params: Record<string, string>, tag: string): Promise<TrendItem[]> {
  if (!GNEWS_API_KEY) return []
  const query = new URLSearchParams({ ...params, lang: 'en', apikey: GNEWS_API_KEY })
  const res = await fetch(`https://gnews.io/api/v4/${path}?${query.toString()}`)
  if (!res.ok) throw new Error(`GNews ${res.status}`)
  const json = await res.json() as { articles?: GNewsArticle[] }
  return (json.articles ?? []).map((a) => fromGNews(a, tag))
}

async function googleTrendsGh(): Promise<TrendItem[]> {
  const res = await fetch('https://trends.google.com/trending/rss?geo=GH', {
    headers: { 'User-Agent': 'Leggigram/1.0 (+https://leggigram.app)' },
  })
  if (!res.ok) throw new Error(`GoogleTrends ${res.status}`)
  const xml = await res.text()

  const items: TrendItem[] = []
  const blocks = xml.match(/<item>[\s\S]*?<\/item>/g) ?? []
  for (const block of blocks) {
    const title = block.match(/<title>([\s\S]*?)<\/title>/)?.[1]
    const link = block.match(/<link>([\s\S]*?)<\/link>/)?.[1]
    const traffic = block.match(/<ht:approx_traffic>([\s\S]*?)<\/ht:approx_traffic>/)?.[1]
    if (!title) continue
    items.push({
      id: `gtrends:${stripTags(title)}`,
      title: stripTags(title),
      description: traffic ? `${traffic.replace(/\+/g, '')}+ Google searches today` : null,
      url: link ? stripTags(link) : null,
      image: null,
      source: 'Google Trends',
      published_at: null,
      tag: 'Searches',
    })
  }
  return items
}

async function youtubeGh(): Promise<TrendItem[]> {
  if (!YOUTUBE_API_KEY) return []
  const url =
    `https://www.googleapis.com/youtube/v3/videos?part=snippet&chart=mostPopular` +
    `&regionCode=GH&maxResults=10&key=${encodeURIComponent(YOUTUBE_API_KEY)}`
  const res = await fetch(url)
  if (!res.ok) throw new Error(`YouTube ${res.status}`)
  const json = await res.json() as { items?: YouTubeItem[] }
  return (json.items ?? []).map((v) => ({
    id: v.id,
    title: v.snippet.title,
    description: v.snippet.description ? v.snippet.description.slice(0, 180) : null,
    url: `https://www.youtube.com/watch?v=${v.id}`,
    image: v.snippet.thumbnails.high?.url ?? v.snippet.thumbnails.medium?.url ?? null,
    source: v.snippet.channelTitle ?? 'YouTube',
    published_at: v.snippet.publishedAt ?? null,
    tag: 'Watch',
  }))
}

async function collectTrends(): Promise<TrendItem[]> {
  const [showbiz, beauty, campus, sports, searches, watch] = await Promise.allSettled([
    gnews('top-headlines', { topic: 'entertainment', country: 'gh', max: '8' }, 'Showbiz'),
    gnews(
      'search',
      {
        q: 'fashion OR beauty OR makeup OR hairstyle OR nails OR skincare OR "prom dress"',
        country: 'gh',
        max: '8',
      },
      'Beauty',
    ),
    gnews('search', { q: '"senior high school" OR campus OR university OR students', country: 'gh', max: '6' }, 'Campus'),
    gnews('top-headlines', { topic: 'sports', country: 'gh', max: '6' }, 'Sports'),
    googleTrendsGh(),
    youtubeGh(),
  ])

  const byTag = new Map<string, TrendItem[]>()
  const push = (tag: string, items: TrendItem[]) => {
    if (!byTag.has(tag)) byTag.set(tag, [])
    byTag.get(tag)!.push(...items)
  }
  if (showbiz.status === 'fulfilled') push('Showbiz', showbiz.value)
  if (beauty.status === 'fulfilled') push('Beauty', beauty.value)
  if (campus.status === 'fulfilled') push('Campus', campus.value)
  if (sports.status === 'fulfilled') push('Sports', sports.value)
  if (searches.status === 'fulfilled') push('Searches', searches.value)
  if (watch.status === 'fulfilled') push('Watch', watch.value)

  // Newest first inside each tag, then drop duplicates across sources.
  for (const list of byTag.values()) {
    list.sort((a, b) =>
      new Date(b.published_at ?? 0).getTime() - new Date(a.published_at ?? 0).getTime()
    )
  }
  const seenTitle = new Set<string>()
  const seenUrl = new Set<string>()
  const unique = (t: TrendItem) => {
    const titleKey = t.title.toLowerCase().replace(/[^a-z0-9 ]/g, '').slice(0, 60)
    if (t.url && seenUrl.has(t.url)) return false
    if (titleKey && seenTitle.has(titleKey)) return false
    if (t.url) seenUrl.add(t.url)
    if (titleKey) seenTitle.add(titleKey)
    return true
  }
  for (const [tag, list] of byTag) byTag.set(tag, list.filter(unique))

  // Round-robin TAG_ORDER so the mix keeps its shape (and sports its share)
  // even when some sources come back thin or empty.
  const cursors = new Map<string, number>()
  const blended: TrendItem[] = []
  for (let cycle = 0; blended.length < TARGET_ITEMS; cycle++) {
    let progressed = false
    for (const tag of TAG_ORDER) {
      const list = byTag.get(tag) ?? []
      const cursor = cursors.get(tag) ?? 0
      if (cursor < list.length) {
        blended.push(list[cursor])
        cursors.set(tag, cursor + 1)
        progressed = true
        if (blended.length >= TARGET_ITEMS) break
      }
    }
    if (!progressed) break
  }
  return blended
}

Deno.serve(async () => {
  const headers = { 'Content-Type': 'application/json' }

  try {
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY)
    const { data: cached } = await admin
      .from('trends_cache')
      .select('payload, fetched_at')
      .eq('key', CACHE_KEY)
      .maybeSingle()

    if (cached && Date.now() - new Date(cached.fetched_at as string).getTime() < CACHE_TTL_MS) {
      return new Response(JSON.stringify(cached.payload), { headers })
    }

    const items = await collectTrends()
    const payload = { updated_at: new Date().toISOString(), items }

    // Only stamp the cache on a non-empty result: a blip in one source should
    // not freeze an empty band on every student's screen for 15 minutes.
    if (items.length > 0) {
      await admin.from('trends_cache').upsert({
        key: CACHE_KEY,
        payload,
        fetched_at: new Date().toISOString(),
      })
    }

    return new Response(JSON.stringify(payload), { headers })
  } catch (err) {
    return new Response(JSON.stringify({ updated_at: new Date().toISOString(), items: [], error: String(err) }), {
      status: 200,
      headers,
    })
  }
})
