import PostFeed from '@/components/PostFeed'

export default function ScoopPage() {
  return (
    <div className="max-w-2xl mx-auto px-4 py-6">
      {/* Header */}
      <div className="mb-6">
        <div className="flex items-center gap-3 mb-2">
          <span className="text-3xl">✍️</span>
          <div>
            <h1 className="text-2xl font-bold text-gray-900">The Scoop</h1>
            <p className="text-sm text-accent-500">Admin gist, served in verse 🖊️</p>
          </div>
        </div>
        <div className="h-1 w-16 rounded-full bg-gradient-to-r from-accent-400 to-brand-400" />
      </div>

      {/* Flavour card */}
      <div className="bg-gradient-to-br from-accent-50 to-brand-50 border border-accent-200 rounded-3xl p-5 mb-6 text-sm text-gray-600 leading-relaxed italic">
        "Here, administration is wrapped in poetry. Every announcement, every rule,
        every memo — dressed up in rhymes and rhythm for the girlies." ✨
      </div>

      <PostFeed
        section="scoop"
        emptyMessage="No scoop yet. The administration is being… mysterious 🤭"
      />
    </div>
  )
}
