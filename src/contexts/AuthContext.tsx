import { useEffect, useRef, useState, useCallback, type ReactNode } from 'react'
import { supabase } from '@/lib/supabase'
import type { Profile } from '@/lib/database.types'
import { AuthContext, type AuthContextValue } from '@/contexts/auth'

// Client-side username rule mirrors the one enforced in create_user().
const USERNAME_PATTERN = /^[a-z0-9_]{3,24}$/

interface StoredSession {
  profile: Profile
  token: string
}

function readStoredSession(): StoredSession | null {
  const stored = localStorage.getItem('leggigram_session')
  if (!stored) return null
  try {
    const parsed = JSON.parse(stored) as Partial<StoredSession>
    if (parsed.profile && parsed.token) {
      return { profile: parsed.profile, token: parsed.token }
    }
  } catch {
    // fall through to removal
  }
  localStorage.removeItem('leggigram_session')
  return null
}

function persistSession(profile: Profile, token: string) {
  localStorage.setItem('leggigram_session', JSON.stringify({ profile, token }))
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [profile, setProfile] = useState<Profile | null>(null)
  const [sessionToken, setSessionToken] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [unreadTotal, setUnreadTotal] = useState(0)

  // Latest values for the polling callbacks, kept in refs that are
  // only written from effects (never during render).
  const profileRef = useRef<Profile | null>(null)
  const tokenRef = useRef<string | null>(null)

  useEffect(() => {
    profileRef.current = profile
  }, [profile])

  useEffect(() => {
    tokenRef.current = sessionToken
  }, [sessionToken])

  const refreshUnread = useCallback(async () => {
    const token = tokenRef.current
    if (!token) return
    // Count distinct senders (conversations), not individual messages.
    const { data } = await supabase.rpc('list_unread', { p_session: token })
    const rows = (data as { sender_id?: string }[] | null) ?? []
    const distinctSenders = new Set(rows.map((r) => r.sender_id))
    setUnreadTotal(distinctSenders.size)
  }, [])

  // Boot: re-verify the stored token server-side. This refreshes the
  // profile (so role changes propagate to already-signed-in clients)
  // and signs out expired or tampered sessions instead of trusting
  // whatever is sitting in localStorage.
  useEffect(() => {
    let cancelled = false

    const boot = async () => {
      const stored = readStoredSession()
      if (!stored) return

      const { data } = await supabase.rpc('current_profile', { p_session: stored.token })
      if (cancelled) return

      const row = Array.isArray(data) ? data[0] : data
      if (!row) {
        localStorage.removeItem('leggigram_session')
        return
      }
      const fresh: Profile = {
        id: row.id,
        username: row.username,
        display_name: row.display_name,
        avatar_url: row.avatar_url,
        role: row.role,
        created_at: row.created_at,
      }
      setProfile(fresh)
      setSessionToken(stored.token)
      persistSession(fresh, stored.token)
    }

    boot().finally(() => {
      if (!cancelled) setLoading(false)
    })

    return () => {
      cancelled = true
    }
  }, [])

  // Poll for unread conversations every 10 seconds once signed in.
  useEffect(() => {
    if (!profile) return
    refreshUnread()
    const id = setInterval(refreshUnread, 10_000)
    return () => clearInterval(id)
  }, [profile, refreshUnread])

  const signIn = async (username: string, passkey: string): Promise<{ error: string | null }> => {
    const clean = username.toLowerCase().trim()

    // Mint a session token; the RPC resolves the profile itself, so
    // no password material or hash ever crosses the wire.
    const { data: token, error: signInError } = await supabase.rpc('sign_in', {
      p_username: clean,
      p_passkey: passkey,
    })

    if (signInError || !token) {
      return { error: 'Incorrect username or passkey.' }
    }

    const { data: profileRows } = await supabase
      .from('profiles')
      .select('id, username, display_name, avatar_url, role, created_at')
      .eq('username', clean)
      .single()

    if (!profileRows) {
      return { error: 'Could not load your profile. Try signing in again.' }
    }

    setProfile(profileRows as Profile)
    setSessionToken(token as string)
    persistSession(profileRows as Profile, token as string)
    return { error: null }
  }

  const signUp = async (
    username: string,
    passkey: string,
    displayName?: string
  ): Promise<{ error: string | null }> => {
    const clean = username.toLowerCase().trim()

    if (!USERNAME_PATTERN.test(clean)) {
      return { error: 'Usernames must be 3–24 characters: letters, numbers or underscores.' }
    }
    if (passkey.length < 4) {
      return { error: 'Passkey must be at least 4 characters.' }
    }

    // Create the profile; create_user() validates everything again
    // server-side and turns duplicate usernames into a friendly error.
    const { data: newId, error } = await supabase.rpc('create_user', {
      p_username: clean,
      p_passkey: passkey,
      p_display_name: displayName?.trim() || null,
    })

    if (error || !newId) {
      return { error: error?.message ?? 'Failed to create account.' }
    }

    const newProfile: Profile = {
      id: newId as string,
      username: clean,
      display_name: displayName?.trim() || null,
      avatar_url: null,
      role: 'viewer',
      created_at: new Date().toISOString(),
    }

    // Sign the brand-new account in so write RPCs work immediately
    const { data: token, error: signInError } = await supabase.rpc('sign_in', {
      p_username: clean,
      p_passkey: passkey,
    })

    if (signInError || !token) {
      return { error: 'Account created — please sign in to continue.' }
    }

    setProfile(newProfile)
    setSessionToken(token as string)
    persistSession(newProfile, token as string)
    return { error: null }
  }

  const resetPasskey = async (
    username: string,
    currentPasskey: string,
    newPasskey: string
  ): Promise<{ error: string | null }> => {
    if (newPasskey.length < 4) {
      return { error: 'New passkey must be at least 4 characters.' }
    }

    const { data, error } = await supabase.rpc('reset_passkey', {
      p_username: username.toLowerCase().trim(),
      p_current_passkey: currentPasskey,
      p_new_passkey: newPasskey,
    })

    if (error) {
      return { error: error.message }
    }
    if (!data) {
      return { error: 'Username or current passkey is incorrect.' }
    }
    return { error: null }
  }

  const signOut = async () => {
    // Invalidate the server-side token best-effort (it also reaps
    // every expired session).
    if (tokenRef.current) {
      void supabase.rpc('sign_out', { p_session: tokenRef.current }).then(
        () => undefined,
        () => undefined
      )
    }
    setProfile(null)
    setSessionToken(null)
    setUnreadTotal(0)
    localStorage.removeItem('leggigram_session')
  }

  const value: AuthContextValue = {
    profile,
    sessionToken,
    loading,
    signIn,
    signUp,
    resetPasskey,
    signOut,
    isAdmin: profile?.role === 'admin',
    isPoster: profile?.role === 'poster' || profile?.role === 'admin',
    unreadTotal,
    refreshUnread,
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
