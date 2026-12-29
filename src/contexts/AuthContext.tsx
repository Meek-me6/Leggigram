import { createContext, useContext, useEffect, useRef, useState, useCallback, type ReactNode } from 'react'
import { supabase } from '@/lib/supabase'
import type { Profile } from '@/lib/database.types'

interface AuthContextValue {
  profile: Profile | null
  /** Server-issued session token; required for chat RPC writes. */
  sessionToken: string | null
  loading: boolean
  signIn: (username: string, passkey: string) => Promise<{ error: string | null }>
  signUp: (username: string, passkey: string, displayName?: string) => Promise<{ error: string | null }>
  resetPasskey: (username: string, currentPasskey: string, newPasskey: string) => Promise<{ error: string | null }>
  signOut: () => Promise<void>
  isAdmin: boolean
  isPoster: boolean
  unreadTotal: number
  refreshUnread: () => void
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [profile, setProfile] = useState<Profile | null>(null)
  const [sessionToken, setSessionToken] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [unreadTotal, setUnreadTotal] = useState(0)

  const profileRef = useRef<Profile | null>(null)
  profileRef.current = profile

  const refreshUnread = useCallback(async () => {
    if (!profileRef.current) return
    // Count distinct senders (conversations), not individual messages
    const { data } = await supabase
      .from('messages')
      .select('sender_id')
      .eq('recipient_id', profileRef.current.id)
      .is('read_at', null)
    const distinctSenders = new Set((data ?? []).map((r: { sender_id: string }) => r.sender_id))
    setUnreadTotal(distinctSenders.size)
  }, [])

  useEffect(() => {
    // Check for persisted session (profile + server token).
    // Sessions stored before tokens existed are signed out — the
    // server now requires a token for message writes.
    const stored = localStorage.getItem('leggigram_session')
    if (stored) {
      try {
        const parsed = JSON.parse(stored) as { profile: Profile; token: string | null }
        if (parsed.profile && parsed.token) {
          setProfile(parsed.profile)
          setSessionToken(parsed.token)
        } else {
          localStorage.removeItem('leggigram_session')
        }
      } catch {
        localStorage.removeItem('leggigram_session')
      }
    }
    setLoading(false)
  }, [])

  // Poll for unread messages every 10 seconds, but only once profile is loaded
  useEffect(() => {
    if (!profile) return
    refreshUnread()
    const id = setInterval(refreshUnread, 10_000)
    return () => clearInterval(id)
  }, [profile, refreshUnread])

  const signIn = async (username: string, passkey: string): Promise<{ error: string | null }> => {
    const clean = username.toLowerCase().trim()

    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('username', clean)
      .single()

    if (error || !data) {
      return { error: 'Username not found.' }
    }

    // Verify the passkey server-side and mint a session token.
    // The token is the only accepted proof of identity for
    // message writes (send/edit/delete/read receipts).
    const { data: token, error: signInError } = await supabase.rpc('sign_in', {
      p_username: clean,
      p_passkey: passkey,
    })

    if (signInError || !token) {
      return { error: 'Incorrect passkey.' }
    }

    setProfile(data)
    setSessionToken(token as string)
    localStorage.setItem('leggigram_session', JSON.stringify({ profile: data, token }))
    return { error: null }
  }

  const signUp = async (username: string, passkey: string, displayName?: string): Promise<{ error: string | null }> => {
    const clean = username.toLowerCase().trim()

    // Check username availability
    const { data: existing } = await supabase
      .from('profiles')
      .select('id')
      .eq('username', clean)
      .single()

    if (existing) {
      return { error: 'That username is already taken.' }
    }

    if (passkey.length < 4) {
      return { error: 'Passkey must be at least 4 characters.' }
    }

    // Create profile + store hashed passkey via RPC
    const { data, error } = await supabase
      .rpc('create_user', {
        p_username: clean,
        p_passkey: passkey,
        p_display_name: displayName ?? null,
      })

    if (error || !data) {
      return { error: error?.message ?? 'Failed to create account.' }
    }

    const newProfile: Profile = {
      id: data as string,
      username: clean,
      display_name: displayName ?? null,
      avatar_url: null,
      role: 'viewer',
      created_at: new Date().toISOString(),
    }

    // Sign the brand-new account in so chat writes work immediately
    const { data: token, error: signInError } = await supabase.rpc('sign_in', {
      p_username: clean,
      p_passkey: passkey,
    })

    if (signInError || !token) {
      // Account was created, but the session could not be minted
      return { error: 'Account created — please sign in to continue.' }
    }

    setProfile(newProfile)
    setSessionToken(token as string)
    localStorage.setItem('leggigram_session', JSON.stringify({ profile: newProfile, token }))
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
    // Invalidate the server-side token best-effort
    if (sessionToken) {
      void supabase.rpc('sign_out', { p_session: sessionToken }).then(
        () => undefined,
        () => undefined
      )
    }
    setProfile(null)
    setSessionToken(null)
    localStorage.removeItem('leggigram_session')
  }

  return (
    <AuthContext.Provider
      value={{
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
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
