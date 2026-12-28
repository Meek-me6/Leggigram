import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '@/contexts/AuthContext'
import { cn } from '@/lib/utils'
import { Eye, EyeOff, Sparkles } from 'lucide-react'

type Mode = 'login' | 'register' | 'reset'

export default function AuthPage() {
  const [mode, setMode] = useState<Mode>('login')
  const [username, setUsername] = useState('')
  const [passkey, setPasskey] = useState('')
  const [newPasskey, setNewPasskey] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [showPasskey, setShowPasskey] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  const { signIn, signUp, resetPasskey } = useAuth()
  const navigate = useNavigate()

  const switchMode = (m: Mode) => {
    setMode(m)
    setError(null)
    setNotice(null)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setNotice(null)
    setLoading(true)

    if (mode === 'reset') {
      const result = await resetPasskey(username, passkey, newPasskey)
      setLoading(false)
      if (result.error) {
        setError(result.error)
      } else {
        setNotice('Passkey updated. Sign in with your new passkey. ✨')
        setPasskey('')
        setNewPasskey('')
        setMode('login')
      }
      return
    }

    const result =
      mode === 'login'
        ? await signIn(username, passkey)
        : await signUp(username, passkey, displayName || undefined)

    setLoading(false)

    if (result.error) {
      setError(result.error)
    } else {
      navigate('/')
    }
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-brand-50 via-accent-50 to-brand-100 flex items-center justify-center p-4">
      {/* Decorative blobs */}
      <div className="fixed top-0 left-0 w-72 h-72 bg-brand-200 rounded-full mix-blend-multiply filter blur-3xl opacity-30 -translate-x-1/2 -translate-y-1/2" />
      <div className="fixed bottom-0 right-0 w-96 h-96 bg-accent-200 rounded-full mix-blend-multiply filter blur-3xl opacity-30 translate-x-1/3 translate-y-1/3" />

      <div className="relative w-full max-w-md">
        {/* Logo / branding */}
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-gradient-to-br from-brand-400 to-accent-500 shadow-lg mb-4">
            <Sparkles className="w-8 h-8 text-white" />
          </div>
          <h1 className="text-4xl font-bold bg-gradient-to-r from-brand-600 to-accent-600 bg-clip-text text-transparent">
            Leggigram
          </h1>
          <p className="text-sm text-brand-500 mt-1 font-medium">Your campus, your vibe ✨</p>
        </div>

        {/* Card */}
        <div className="bg-white/80 backdrop-blur-sm rounded-3xl shadow-xl border border-brand-100 p-8">
          {/* Tab switcher */}
          {mode !== 'reset' && (
            <div className="flex rounded-2xl bg-brand-50 p-1 mb-6">
              {(['login', 'register'] as Mode[]).map((m) => (
                <button
                  key={m}
                  onClick={() => switchMode(m)}
                  className={cn(
                    'flex-1 py-2 text-sm font-semibold rounded-xl transition-all duration-200',
                    mode === m
                      ? 'bg-white shadow text-brand-600'
                      : 'text-gray-500 hover:text-brand-500'
                  )}
                >
                  {m === 'login' ? 'Sign In' : 'Join Up'}
                </button>
              ))}
            </div>
          )}
          {mode === 'reset' && (
            <div className="mb-6 text-center">
              <h2 className="text-lg font-bold text-brand-600">Reset your passkey</h2>
              <p className="text-xs text-gray-400 mt-1">
                Confirm your current passkey, then choose a new one.
              </p>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-1.5 uppercase tracking-wide">
                  Display Name
                </label>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="e.g. Ama Boateng"
                  className="w-full px-4 py-3 rounded-xl border border-brand-200 bg-brand-50/50 focus:outline-none focus:ring-2 focus:ring-brand-400 focus:border-transparent text-sm transition"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1.5 uppercase tracking-wide">
                Username
              </label>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="e.g. ama_bbs"
                required
                autoComplete="username"
                className="w-full px-4 py-3 rounded-xl border border-brand-200 bg-brand-50/50 focus:outline-none focus:ring-2 focus:ring-brand-400 focus:border-transparent text-sm transition"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1.5 uppercase tracking-wide">
                {mode === 'reset' ? 'Current Passkey' : 'Passkey'}
              </label>
              <div className="relative">
                <input
                  type={showPasskey ? 'text' : 'password'}
                  value={passkey}
                  onChange={(e) => setPasskey(e.target.value)}
                  placeholder={
                    mode === 'reset'
                      ? 'Your current passkey'
                      : mode === 'register'
                        ? 'Choose a secret passkey'
                        : 'Your secret passkey'
                  }
                  required
                  autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                  className="w-full px-4 py-3 pr-12 rounded-xl border border-brand-200 bg-brand-50/50 focus:outline-none focus:ring-2 focus:ring-brand-400 focus:border-transparent text-sm transition"
                />
                <button
                  type="button"
                  onClick={() => setShowPasskey(!showPasskey)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-brand-400 hover:text-brand-600"
                >
                  {showPasskey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {mode === 'reset' && (
              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-1.5 uppercase tracking-wide">
                  New Passkey
                </label>
                <input
                  type={showPasskey ? 'text' : 'password'}
                  value={newPasskey}
                  onChange={(e) => setNewPasskey(e.target.value)}
                  placeholder="At least 4 characters"
                  required
                  minLength={4}
                  autoComplete="new-password"
                  className="w-full px-4 py-3 rounded-xl border border-brand-200 bg-brand-50/50 focus:outline-none focus:ring-2 focus:ring-brand-400 focus:border-transparent text-sm transition"
                />
              </div>
            )}

            {mode === 'login' && (
              <div className="text-right">
                <button
                  type="button"
                  onClick={() => switchMode('reset')}
                  className="text-xs text-brand-500 font-semibold hover:underline"
                >
                  Forgot passkey?
                </button>
              </div>
            )}

            {notice && (
              <div className="text-sm text-green-600 bg-green-50 border border-green-200 rounded-xl px-4 py-2.5">
                {notice}
              </div>
            )}

            {error && (
              <div className="text-sm text-red-500 bg-red-50 border border-red-200 rounded-xl px-4 py-2.5">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 rounded-xl bg-gradient-to-r from-brand-500 to-accent-500 text-white font-semibold text-sm shadow-md hover:shadow-lg hover:from-brand-600 hover:to-accent-600 transition-all duration-200 disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {loading
                ? 'Please wait…'
                : mode === 'login'
                  ? 'Sign In ✨'
                  : mode === 'register'
                    ? 'Create Account 🌸'
                    : 'Update Passkey 🔑'}
            </button>
          </form>

          {mode === 'reset' ? (
            <p className="text-center text-xs text-gray-400 mt-6">
              <button
                onClick={() => switchMode('login')}
                className="text-brand-500 font-semibold hover:underline"
              >
                Back to sign in ✨
              </button>
            </p>
          ) : (
            <p className="text-center text-xs text-gray-400 mt-6">
              {mode === 'login' ? 'New here? ' : 'Already have an account? '}
              <button
                onClick={() => switchMode(mode === 'login' ? 'register' : 'login')}
                className="text-brand-500 font-semibold hover:underline"
              >
                {mode === 'login' ? 'Join up 🌸' : 'Sign in ✨'}
              </button>
            </p>
          )}
        </div>
      </div>
    </div>
  )
}
