import { useCallback, useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/contexts/auth'
import { useNavigate } from 'react-router-dom'
import type { Profile, UserRole } from '@/lib/database.types'
import { Loader2, Shield, Users, ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils'

const ROLES: UserRole[] = ['viewer', 'poster', 'admin']

const ROLE_BADGES: Record<UserRole, string> = {
  viewer: 'bg-gray-100 text-gray-600',
  poster: 'bg-brand-100 text-brand-700',
  admin: 'bg-accent-100 text-accent-700',
}

export default function AdminPage() {
  const { isAdmin, profile: me, sessionToken } = useAuth()
  const navigate = useNavigate()
  const [users, setUsers] = useState<Profile[]>([])
  const [loading, setLoading] = useState(true)
  const [updating, setUpdating] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState('')

  // Declared above the effect that calls it, so hooks analysis is happy.
  const fetchUsers = useCallback(async () => {
    setLoading(true)
    const { data, error: fetchError } = await supabase
      .from('profiles')
      .select('id, username, display_name, avatar_url, role, created_at')
      .order('created_at', { ascending: false })
    if (fetchError) setError(fetchError.message)
    setUsers((data as Profile[]) ?? [])
    setLoading(false)
  }, [])

  useEffect(() => {
    // Deferred start: no synchronous state updates inside the effect body.
    queueMicrotask(() => {
      if (!isAdmin) {
        navigate('/')
        return
      }
      fetchUsers()
    })
  }, [isAdmin, navigate, fetchUsers])

  const updateRole = async (userId: string, role: UserRole) => {
    if (!sessionToken || updating) return
    setUpdating(userId)
    setError(null)

    // Session-verified: the RPC resolves the acting admin from the
    // token, so the role cannot be changed by an anon caller.
    const { data, error: rpcError } = await supabase.rpc('set_user_role', {
      p_session: sessionToken,
      p_user_id: userId,
      p_role: role,
    })

    setUpdating(null)
    if (rpcError || !data) {
      setError(rpcError?.message ?? 'Could not update that role.')
      return
    }
    setUsers((prev) => prev.map((u) => (u.id === userId ? { ...u, role } : u)))
  }

  const filtered = users.filter(
    (u) =>
      u.username.toLowerCase().includes(search.toLowerCase()) ||
      (u.display_name ?? '').toLowerCase().includes(search.toLowerCase())
  )

  const stats = {
    total: users.length,
    posters: users.filter((u) => u.role === 'poster').length,
    admins: users.filter((u) => u.role === 'admin').length,
  }

  return (
    <div className="max-w-3xl mx-auto px-4 py-6">
      {/* Header */}
      <div className="mb-6">
        <div className="flex items-center gap-3 mb-2">
          <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-accent-400 to-brand-500 flex items-center justify-center shadow-md">
            <Shield className="w-5 h-5 text-white" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-gray-900">Admin Panel</h1>
            <p className="text-sm text-accent-500">Manage users & roles ⚙️</p>
          </div>
        </div>
        <div className="h-1 w-16 rounded-full bg-gradient-to-r from-accent-400 to-brand-400" />
      </div>

      {/* Stats */}
      <div className="grid grid-cols-3 gap-3 mb-6">
        {[
          { label: 'Total Students', value: stats.total, icon: '👩‍🎓' },
          { label: 'Posters', value: stats.posters, icon: '✍️' },
          { label: 'Admins', value: stats.admins, icon: '🛡️' },
        ].map((s) => (
          <div key={s.label} className="bg-white rounded-2xl border border-brand-100 p-4 text-center shadow-sm">
            <p className="text-2xl mb-1">{s.icon}</p>
            <p className="text-xl font-bold text-gray-900">{s.value}</p>
            <p className="text-xs text-gray-500">{s.label}</p>
          </div>
        ))}
      </div>

      {/* Search */}
      <div className="mb-4">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by username or name…"
          className="w-full px-4 py-3 rounded-2xl border border-brand-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-brand-400 focus:border-transparent shadow-sm"
        />
      </div>

      {error && (
        <p className="text-sm text-red-500 bg-red-50 border border-red-200 rounded-xl px-4 py-2.5 mb-4">{error}</p>
      )}

      {/* Users table */}
      {loading ? (
        <div className="flex items-center justify-center py-20 text-brand-400 gap-3">
          <Loader2 className="w-6 h-6 animate-spin" />
          <span className="text-sm">Loading users…</span>
        </div>
      ) : (
        <div className="bg-white rounded-3xl border border-brand-100 shadow-sm overflow-hidden">
          <div className="flex items-center gap-2 px-5 py-3.5 border-b border-brand-50 bg-brand-50/50">
            <Users className="w-4 h-4 text-brand-500" />
            <span className="text-xs font-semibold text-gray-600 uppercase tracking-wide">
              {filtered.length} {filtered.length === 1 ? 'user' : 'users'}
            </span>
          </div>

          <div className="divide-y divide-brand-50">
            {filtered.map((user) => (
              <div key={user.id} className="flex items-center gap-4 px-5 py-3.5 hover:bg-brand-50/30 transition">
                {/* Avatar */}
                <div className="w-9 h-9 rounded-full bg-gradient-to-br from-brand-300 to-accent-400 flex items-center justify-center text-white font-bold text-sm flex-shrink-0">
                  {(user.display_name ?? user.username)[0]?.toUpperCase()}
                </div>

                {/* Info */}
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-gray-800 truncate">
                    {user.display_name ?? user.username}
                  </p>
                  <p className="text-xs text-gray-400 truncate">@{user.username}</p>
                </div>

                {/* Role badge */}
                <span className={cn('text-xs font-semibold px-2.5 py-1 rounded-full', ROLE_BADGES[user.role])}>
                  {user.role}
                </span>

                {/* Role selector — disabled for self */}
                {user.id !== me?.id ? (
                  <div className="relative">
                    <select
                      value={user.role}
                      onChange={(e) => updateRole(user.id, e.target.value as UserRole)}
                      disabled={updating === user.id}
                      className="appearance-none text-xs font-medium text-gray-600 bg-brand-50 border border-brand-200 rounded-xl px-3 py-1.5 pr-7 focus:outline-none focus:ring-2 focus:ring-brand-400 cursor-pointer hover:border-brand-400 transition disabled:opacity-50"
                    >
                      {ROLES.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                    {updating === user.id ? (
                      <Loader2 className="absolute right-2 top-1/2 -translate-y-1/2 w-3 h-3 animate-spin text-brand-400" />
                    ) : (
                      <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 w-3 h-3 text-gray-400 pointer-events-none" />
                    )}
                  </div>
                ) : (
                  <span className="text-xs text-gray-400 italic">you</span>
                )}
              </div>
            ))}

            {filtered.length === 0 && (
              <div className="text-center py-10 text-gray-400 text-sm">No users match your search.</div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
