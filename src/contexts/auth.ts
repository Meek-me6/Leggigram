import { createContext, useContext } from 'react'
import type { Profile } from '@/lib/database.types'

export interface AuthContextValue {
  profile: Profile | null
  /** Server-issued session token; required for every write RPC. */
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

export const AuthContext = createContext<AuthContextValue | null>(null)

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
