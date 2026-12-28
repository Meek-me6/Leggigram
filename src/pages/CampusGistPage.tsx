import PostFeed from '@/components/PostFeed'

export default function CampusGistPage() {
  return (
    <div className="max-w-2xl mx-auto px-4 py-6">
      {/* Header */}
      <div className="mb-6">
        <div className="flex items-center gap-3 mb-2">
          <span className="text-3xl">💬</span>
          <div>
            <h1 className="text-2xl font-bold text-gray-900">Campus Gist</h1>
            <p className="text-sm text-brand-500">What's the tea on campus? ☕</p>
          </div>
        </div>
        <div className="h-1 w-16 rounded-full bg-gradient-to-r from-brand-400 to-accent-400" />
      </div>

      <PostFeed
        section="campus_gist"
        emptyMessage="No gist yet! The campus is suspiciously quiet… 👀"
      />
    </div>
  )
}
