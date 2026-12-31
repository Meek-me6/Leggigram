import { useState } from 'react'
import { NavLink, Outlet, useNavigate, useLocation } from 'react-router-dom'
import { useAuth } from '@/contexts/auth'
import { cn } from '@/lib/utils'
import {
  MessageCircle,
  Zap,
  TrendingUp,
  Newspaper,
  Settings,
  LogOut,
  Sparkles,
  Menu,
  X,
  PlusCircle,
  MessagesSquare,
} from 'lucide-react'
import type { Profile } from '@/lib/database.types'
import CreatePostModal from '@/components/CreatePostModal'

const navItems = [
  { to: '/campus-gist', label: 'Campus Gist', icon: MessageCircle, emoji: '💬', description: 'Gists & gossip' },
  { to: '/scoop', label: 'Scoop', icon: Zap, emoji: '✍️', description: 'Admin in verse' },
  { to: '/trendz', label: 'Trendz', icon: TrendingUp, emoji: '🔥', description: 'What\'s popping' },
  { to: '/news', label: 'News', icon: Newspaper, emoji: '📰', description: 'Ghana & the world' },
  { to: '/chat', label: 'Chats', icon: MessagesSquare, emoji: '💌', description: 'Message by username' },
]

interface SidebarContentProps {
  profile: Profile | null
  isPoster: boolean
  isAdmin: boolean
  unreadTotal: number
  onSignOut: () => void
  onCreatePost: () => void
  /** Closes the mobile drawer after any navigation action. */
  onNavigate: () => void
}

// Declared at module level: components created inside render are
// remounted on every pass, which resets their state and defeats
// React Compiler memoization.
function SidebarContent({
  profile,
  isPoster,
  isAdmin,
  unreadTotal,
  onSignOut,
  onCreatePost,
  onNavigate,
}: SidebarContentProps) {
  return (
    <div className="flex flex-col h-full">
      {/* Logo */}
      <div className="px-6 pt-8 pb-6">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-brand-400 to-accent-500 flex items-center justify-center shadow-md">
            <Sparkles className="w-5 h-5 text-white" />
          </div>
          <div>
            <h1 className="text-xl font-bold bg-gradient-to-r from-brand-600 to-accent-600 bg-clip-text text-transparent">
              Leggigram
            </h1>
            <p className="text-xs text-brand-400">Your campus vibe ✨</p>
          </div>
        </div>
      </div>

      {/* Nav */}
      <nav className="flex-1 px-4 space-y-1">
        {navItems.map(({ to, label, emoji, description }) => (
          <NavLink
            key={to}
            to={to}
            onClick={onNavigate}
            className={({ isActive }) =>
              cn(
                'flex items-center gap-3 px-4 py-3 rounded-2xl transition-all duration-200 group',
                isActive
                  ? 'bg-gradient-to-r from-brand-100 to-accent-100 text-brand-700 shadow-sm'
                  : 'text-gray-500 hover:bg-brand-50 hover:text-brand-600'
              )
            }
          >
            {({ isActive }) => (
              <>
                <span className="text-xl">{emoji}</span>
                <div className="flex-1">
                  <p className={cn('text-sm font-semibold', isActive ? 'text-brand-700' : '')}>{label}</p>
                  <p className="text-xs text-gray-400 group-hover:text-brand-400">{description}</p>
                </div>
                {to === '/chat' && unreadTotal > 0 && (
                  <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-brand-500 text-white text-[10px] font-bold flex items-center justify-center">
                    {unreadTotal > 99 ? '99+' : unreadTotal}
                  </span>
                )}
              </>
            )}
          </NavLink>
        ))}
      </nav>

      {/* Post button for posters */}
      {isPoster && (
        <div className="px-4 py-3">
          <button
            onClick={onCreatePost}
            className="w-full flex items-center justify-center gap-2 py-3 rounded-2xl bg-gradient-to-r from-brand-500 to-accent-500 text-white font-semibold text-sm shadow-md hover:shadow-lg transition-all"
          >
            <PlusCircle className="w-4 h-4" />
            New Post
          </button>
        </div>
      )}

      {/* Admin link */}
      {isAdmin && (
        <div className="px-4 pb-2">
          <NavLink
            to="/admin"
            onClick={onNavigate}
            className={({ isActive }) =>
              cn(
                'flex items-center gap-3 px-4 py-3 rounded-2xl text-sm font-medium transition-all',
                isActive ? 'bg-brand-100 text-brand-700' : 'text-gray-500 hover:bg-brand-50 hover:text-brand-600'
              )
            }
          >
            <Settings className="w-4 h-4" />
            Admin Panel
          </NavLink>
        </div>
      )}

      {/* Profile + sign out */}
      <div className="px-4 py-4 border-t border-brand-100 mt-2">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-full bg-gradient-to-br from-brand-300 to-accent-400 flex items-center justify-center text-white font-bold text-sm shadow-sm">
            {profile?.display_name?.[0]?.toUpperCase() ?? profile?.username?.[0]?.toUpperCase() ?? '?'}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold text-gray-800 truncate">
              {profile?.display_name ?? profile?.username}
            </p>
            <p className="text-xs text-brand-400 capitalize">{profile?.role}</p>
          </div>
          <button
            onClick={onSignOut}
            className="text-gray-400 hover:text-brand-500 transition-colors"
            title="Sign out"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  )
}

export default function AppLayout() {
  const { profile, signOut, isPoster, isAdmin, unreadTotal } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const isChat = location.pathname.startsWith('/chat')
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [createPostOpen, setCreatePostOpen] = useState(false)

  const handleSignOut = async () => {
    await signOut()
    navigate('/auth')
  }

  const openCreatePost = () => {
    setCreatePostOpen(true)
    setSidebarOpen(false)
  }

  const sidebarProps = {
    profile,
    isPoster,
    isAdmin,
    unreadTotal,
    onSignOut: handleSignOut,
    onCreatePost: openCreatePost,
    onNavigate: () => setSidebarOpen(false),
  }

  return (
    <div className="flex h-screen overflow-hidden bg-brand-50">
      {/* Desktop sidebar */}
      <aside className="hidden lg:flex flex-col w-72 bg-white/90 backdrop-blur-sm border-r border-brand-100 shadow-sm">
        <SidebarContent {...sidebarProps} />
      </aside>

      {/* Mobile sidebar overlay */}
      {sidebarOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div className="fixed inset-0 bg-black/30 backdrop-blur-sm" onClick={() => setSidebarOpen(false)} />
          <aside className="relative w-72 bg-white shadow-2xl z-50">
            <button
              onClick={() => setSidebarOpen(false)}
              className="absolute top-4 right-4 text-gray-400 hover:text-brand-500"
            >
              <X className="w-5 h-5" />
            </button>
            <SidebarContent {...sidebarProps} />
          </aside>
        </div>
      )}

      {/* Main content */}
      <div className="flex-1 flex flex-col overflow-hidden">
        {/* Mobile topbar */}
        <header className="lg:hidden flex items-center justify-between px-4 py-3 bg-white/90 backdrop-blur-sm border-b border-brand-100 shadow-sm">
          <button onClick={() => setSidebarOpen(true)} className="text-brand-500">
            <Menu className="w-5 h-5" />
          </button>
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-brand-500" />
            <span className="font-bold text-brand-600">Leggigram</span>
          </div>
          {isPoster && (
            <button onClick={openCreatePost} className="text-brand-500">
              <PlusCircle className="w-5 h-5" />
            </button>
          )}
        </header>

        <main className={cn('flex-1', isChat ? 'overflow-hidden flex flex-col' : 'overflow-y-auto')}>
          <Outlet />
        </main>
      </div>

      {/* Create post modal */}
      {createPostOpen && (
        <CreatePostModal onClose={() => setCreatePostOpen(false)} />
      )}
    </div>
  )
}
