import { useEffect, useState } from 'react'
import { ExternalLink, Globe, Loader2, RefreshCw } from 'lucide-react'
import { formatDistanceToNow } from 'date-fns'
import PostFeed from '@/components/PostFeed'

interface Article {
  title: string
  description: string
  url: string
  image: string | null
  publishedAt: string
  source: string
}

const GNEWS_API_KEY = import.meta.env.VITE_GNEWS_API_KEY as string | undefined

// MyJoyOnline RSS feeds (Ghana news — no API key needed)
const JOY_FEEDS = [
  { label: 'Top News', url: 'https://www.myjoyonline.com/news/feed/' },
  { label: 'Business', url: 'https://www.myjoyonline.com/business/feed/' },
]

// rss2json is a free CORS-friendly RSS-to-JSON proxy
const RSS2JSON = 'https://api.rss2json.com/v1/api.json?rss_url='

interface Rss2JsonItem {
  title: string
  link: string
  description: string
  pubDate: string
  thumbnail: string
  enclosure?: { link: string }
}

const TABS = [
  { id: 'campus', label: 'Campus', emoji: '🏫' },
  { id: 'ghana', label: 'Ghana', emoji: '🇬🇭' },
  { id: 'world', label: 'World', emoji: '🌍' },
] as const

type TabId = (typeof TABS)[number]['id']

// Strip HTML tags from RSS descriptions
function stripHtml(html: string): string {
  return html.replace(/<[^>]*>/g, '').trim()
}

export default function NewsPage() {
  const [activeTab, setActiveTab] = useState<TabId>('campus')
  const [articles, setArticles] = useState<Article[]>([])
  const [newsLoading, setNewsLoading] = useState(false)
  const [newsError, setNewsError] = useState<string | null>(null)
  const [activeFeed, setActiveFeed] = useState(0)

  const fetchGhanaNews = async (feedIndex: number) => {
    setNewsLoading(true)
    setNewsError(null)
    setArticles([])

    const feedUrl = JOY_FEEDS[feedIndex].url

    try {
      const res = await fetch(`${RSS2JSON}${encodeURIComponent(feedUrl)}&count=15`)
      if (!res.ok) throw new Error(`Request failed: ${res.status}`)
      const json = await res.json() as { status: string; items: Rss2JsonItem[] }

      if (json.status !== 'ok') throw new Error('RSS feed returned an error.')

      const mapped: Article[] = json.items.map((item) => ({
        title: item.title,
        description: stripHtml(item.description).slice(0, 200),
        url: item.link,
        image: item.thumbnail || item.enclosure?.link || null,
        publishedAt: item.pubDate,
        source: 'MyJoyOnline',
      }))

      setArticles(mapped)
    } catch (err) {
      setNewsError('Could not load MyJoyOnline news. Try refreshing.')
      console.error(err)
    } finally {
      setNewsLoading(false)
    }
  }

  const fetchWorldNews = async () => {
    if (!GNEWS_API_KEY) {
      setNewsError('GNews API key not configured. Add VITE_GNEWS_API_KEY to your .env file.')
      return
    }

    setNewsLoading(true)
    setNewsError(null)
    setArticles([])

    try {
      const res = await fetch(
        `https://gnews.io/api/v4/top-headlines?lang=en&max=15&apikey=${GNEWS_API_KEY}`
      )
      if (!res.ok) throw new Error(`API error: ${res.status}`)
      const json = await res.json() as {
        articles: { title: string; description: string; url: string; image: string | null; publishedAt: string; source: { name: string } }[]
      }

      const mapped: Article[] = (json.articles ?? []).map((a) => ({
        title: a.title,
        description: a.description,
        url: a.url,
        image: a.image,
        publishedAt: a.publishedAt,
        source: a.source.name,
      }))

      setArticles(mapped)
    } catch (err) {
      setNewsError('Could not load world news. Check your GNews API key or try again.')
      console.error(err)
    } finally {
      setNewsLoading(false)
    }
  }

  useEffect(() => {
    // Deferred start: no synchronous state updates inside the effect body.
    queueMicrotask(() => {
      if (activeTab === 'ghana') fetchGhanaNews(activeFeed)
      if (activeTab === 'world') fetchWorldNews()
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab])

  const handleFeedChange = (index: number) => {
    setActiveFeed(index)
    fetchGhanaNews(index)
  }

  return (
    <div className="max-w-2xl mx-auto px-4 py-6">
      {/* Header */}
      <div className="mb-6">
        <div className="flex items-center gap-3 mb-2">
          <span className="text-3xl">📰</span>
          <div>
            <h1 className="text-2xl font-bold text-gray-900">News</h1>
            <p className="text-sm text-brand-500">Campus, Ghana & the world 🌍</p>
          </div>
        </div>
        <div className="h-1 w-16 rounded-full bg-gradient-to-r from-green-400 to-brand-400" />
      </div>

      {/* Main tabs */}
      <div className="flex bg-brand-50 rounded-2xl p-1 mb-6 gap-1">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-sm font-semibold transition-all ${
              activeTab === tab.id
                ? 'bg-white shadow text-brand-700'
                : 'text-gray-500 hover:text-brand-500'
            }`}
          >
            <span>{tab.emoji}</span>
            {tab.label}
          </button>
        ))}
      </div>

      {/* Campus news = PostFeed */}
      {activeTab === 'campus' && (
        <PostFeed
          section="news"
          emptyMessage="No campus news yet. Posters will share updates here! 📰"
        />
      )}

      {/* Ghana = MyJoyOnline RSS */}
      {activeTab === 'ghana' && (
        <div>
          {/* Feed sub-tabs */}
          <div className="flex gap-2 mb-5 flex-wrap">
            {JOY_FEEDS.map((feed, i) => (
              <button
                key={feed.url}
                onClick={() => handleFeedChange(i)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all ${
                  activeFeed === i
                    ? 'bg-brand-500 text-white border-brand-500'
                    : 'bg-brand-50 text-gray-600 border-brand-200 hover:border-brand-400'
                }`}
              >
                {feed.label}
              </button>
            ))}
            <div className="ml-auto flex items-center gap-1 text-xs text-gray-400 font-medium">
              <span>Powered by</span>
              <a
                href="https://www.myjoyonline.com"
                target="_blank"
                rel="noopener noreferrer"
                className="text-brand-500 font-semibold hover:underline"
              >
                MyJoyOnline
              </a>
            </div>
          </div>

          <ArticleList
            articles={articles}
            loading={newsLoading}
            error={newsError}
            onRetry={() => fetchGhanaNews(activeFeed)}
          />
        </div>
      )}

      {/* World = GNews */}
      {activeTab === 'world' && (
        <div>
          <div className="flex justify-end mb-4">
            <button
              onClick={fetchWorldNews}
              className="flex items-center gap-1.5 text-xs font-semibold text-brand-500 hover:text-brand-700 transition"
            >
              <RefreshCw className="w-3 h-3" /> Refresh
            </button>
          </div>
          <ArticleList
            articles={articles}
            loading={newsLoading}
            error={newsError}
            onRetry={fetchWorldNews}
          />
        </div>
      )}
    </div>
  )
}

// Shared article list renderer
function ArticleList({
  articles,
  loading,
  error,
  onRetry,
}: {
  articles: Article[]
  loading: boolean
  error: string | null
  onRetry: () => void
}) {
  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-brand-400 gap-3">
        <Loader2 className="w-8 h-8 animate-spin" />
        <p className="text-sm">Fetching latest news…</p>
      </div>
    )
  }

  if (error) {
    return (
      <div className="bg-red-50 border border-red-200 rounded-2xl p-5 text-center">
        <p className="text-sm text-red-500 mb-3">{error}</p>
        <button
          onClick={onRetry}
          className="flex items-center gap-2 mx-auto text-xs font-semibold text-brand-600 bg-brand-50 hover:bg-brand-100 border border-brand-200 px-4 py-2 rounded-xl transition"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Retry
        </button>
      </div>
    )
  }

  if (articles.length === 0) {
    return (
      <div className="text-center py-20 text-gray-400">
        <Globe className="w-10 h-10 mx-auto mb-3 text-brand-200" />
        <p className="text-sm">No articles found.</p>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <span className="text-xs text-gray-400 font-medium">{articles.length} articles</span>
      {articles.map((article, i) => (
        <a
          key={i}
          href={article.url}
          target="_blank"
          rel="noopener noreferrer"
          className="block bg-white rounded-3xl border border-brand-100 shadow-sm hover:shadow-md transition-shadow overflow-hidden group"
        >
          {article.image && (
            <div className="w-full h-40 overflow-hidden">
              <img
                src={article.image}
                alt=""
                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                onError={(e) => { (e.target as HTMLImageElement).style.display = 'none' }}
              />
            </div>
          )}
          <div className="p-4">
            <div className="flex items-center gap-2 mb-2">
              <span className="text-xs font-semibold text-brand-600 bg-brand-50 px-2 py-0.5 rounded-full">
                {article.source}
              </span>
              <span className="text-xs text-gray-400">
                {formatDistanceToNow(new Date(article.publishedAt), { addSuffix: true })}
              </span>
            </div>
            <h3 className="font-bold text-gray-900 text-sm leading-snug mb-1 group-hover:text-brand-700 transition-colors">
              {article.title}
            </h3>
            {article.description && (
              <p className="text-xs text-gray-500 leading-relaxed line-clamp-2">{article.description}</p>
            )}
            <div className="flex items-center gap-1 mt-2 text-brand-400 text-xs font-medium">
              <ExternalLink className="w-3 h-3" />
              Read full article
            </div>
          </div>
        </a>
      ))}
    </div>
  )
}
