import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { formatDistanceToNow } from 'date-fns'
import { ArrowLeft, Loader2, Search, Send, MessagesSquare } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/contexts/AuthContext'
import { cn } from '@/lib/utils'
import type { Message, Profile } from '@/lib/database.types'

interface Conversation {
  partner: Profile
  lastMessage: Message
  unread: number
}

// Ask for browser notification permission once
function requestNotificationPermission() {
  if ('Notification' in window && Notification.permission === 'default') {
    Notification.requestPermission()
  }
}

function sendNotification(senderName: string, content: string) {
  if ('Notification' in window && Notification.permission === 'granted') {
    new Notification(`💌 ${senderName}`, {
      body: content,
      icon: '/favicon.ico',
    })
  }
}

export default function ChatPage() {
  const { profile, refreshUnread } = useAuth()
  const [searchParams, setSearchParams] = useSearchParams()
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [activePartner, setActivePartner] = useState<Profile | null>(null)
  const [thread, setThread] = useState<Message[]>([])
  const [lookup, setLookup] = useState('')
  const [text, setText] = useState('')
  const [loading, setLoading] = useState(true)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const bottomRef = useRef<HTMLDivElement>(null)
  // Track message ids we've already notified about to avoid duplicate notifications
  const notifiedIds = useRef<Set<string>>(new Set())

  const me = profile

  useEffect(() => {
    requestNotificationPermission()
  }, [])

  // ---- Conversations: everyone the current user has exchanged messages with
  const fetchConversations = useCallback(async () => {
    if (!me) return
    const { data } = await supabase
      .from('messages')
      .select('*')
      .or(`sender_id.eq.${me.id},recipient_id.eq.${me.id}`)
      .order('created_at', { ascending: false })
      .limit(400)

    const messages = (data as Message[]) ?? []
    const partnerIds = Array.from(
      new Set(
        messages.map((m) => (m.sender_id === me.id ? m.recipient_id : m.sender_id))
      )
    )

    if (partnerIds.length === 0) {
      setConversations([])
      return
    }

    const { data: partnerRows } = await supabase
      .from('profiles')
      .select('*')
      .in('id', partnerIds)
    const partners = (partnerRows as Profile[]) ?? []

    // newest message + unread count per partner
    const lastByPartner = new Map<string, Message>()
    const unreadByPartner = new Map<string, number>()

    for (const m of messages) {
      const partnerId = m.sender_id === me.id ? m.recipient_id : m.sender_id
      if (!lastByPartner.has(partnerId)) lastByPartner.set(partnerId, m)

      // Count unread: messages sent TO me by this partner that haven't been read
      if (m.sender_id === partnerId && m.recipient_id === me.id && !m.read_at) {
        unreadByPartner.set(partnerId, (unreadByPartner.get(partnerId) ?? 0) + 1)
      }
    }

    // Fire notifications for new incoming messages we haven't seen yet
    for (const m of messages) {
      if (
        m.sender_id !== me.id &&
        !m.read_at &&
        !notifiedIds.current.has(m.id)
      ) {
        notifiedIds.current.add(m.id)
        const sender = partners.find((p) => p.id === m.sender_id)
        const senderName = sender?.display_name ?? sender?.username ?? 'Someone'
        // Don't notify if we're already looking at that thread
        setActivePartner((current) => {
          if (current?.id !== m.sender_id) {
            sendNotification(senderName, m.content)
          }
          return current
        })
      }
    }

    const list: Conversation[] = partners
      .map((partner) => {
        const lastMessage = lastByPartner.get(partner.id)
        return lastMessage
          ? { partner, lastMessage, unread: unreadByPartner.get(partner.id) ?? 0 }
          : null
      })
      .filter((c): c is Conversation => c !== null)
      .sort(
        (a, b) =>
          new Date(b.lastMessage.created_at).getTime() -
          new Date(a.lastMessage.created_at).getTime()
      )

    setConversations(list)
  }, [me])

  // ---- Thread with one partner
  const fetchThread = useCallback(async () => {
    if (!me || !activePartner) return
    const [sent, received] = await Promise.all([
      supabase
        .from('messages')
        .select('*')
        .eq('sender_id', me.id)
        .eq('recipient_id', activePartner.id)
        .order('created_at', { ascending: true })
        .limit(300),
      supabase
        .from('messages')
        .select('*')
        .eq('sender_id', activePartner.id)
        .eq('recipient_id', me.id)
        .order('created_at', { ascending: true })
        .limit(300),
    ])

    const merged = [...((sent.data as Message[]) ?? []), ...((received.data as Message[]) ?? [])]
    merged.sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
    setThread(merged)

    // Mark incoming messages as read
    await supabase
      .from('messages')
      .update({ read_at: new Date().toISOString() })
      .eq('sender_id', activePartner.id)
      .eq('recipient_id', me.id)
      .is('read_at', null)

    // Update nav badge and conversation list AFTER the read_at update completes
    await refreshUnread()
    await fetchConversations()
  }, [me, activePartner, refreshUnread, fetchConversations])

  useEffect(() => {
    if (!me) return
    fetchConversations().finally(() => setLoading(false))
  }, [me, fetchConversations])

  useEffect(() => {
    fetchThread()
  }, [fetchThread])

  // Poll every 5 seconds to keep things fresh
  useEffect(() => {
    if (!me) return
    const id = setInterval(() => {
      fetchConversations()
      if (activePartner) fetchThread()
    }, 5000)
    return () => clearInterval(id)
  }, [me, activePartner, fetchConversations, fetchThread])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [thread])

  // Deep link support: /chat?u=username opens that thread directly
  const openThread = (partner: Profile) => {
    setActivePartner(partner)
    setThread([])
    setError(null)
    if (searchParams.get('u')) setSearchParams({}, { replace: true })
  }

  useEffect(() => {
    const u = searchParams.get('u')
    if (!u || !me || activePartner) return
    supabase
      .from('profiles')
      .select('*')
      .eq('username', u.toLowerCase().trim())
      .single()
      .then(({ data }) => {
        if (data) openThread(data as Profile)
      })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, me])

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!lookup.trim()) return
    setError(null)
    const clean = lookup.toLowerCase().trim()
    const { data } = await supabase
      .from('profiles')
      .select('*')
      .eq('username', clean)
      .single()

    if (!data) {
      setError(`No user found with the username "${clean}".`)
      return
    }
    setLookup('')
    openThread(data as Profile)
  }

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!me || !activePartner || !text.trim() || sending) return
    setSending(true)

    const { data, error: insertError } = await supabase
      .from('messages')
      .insert({
        sender_id: me.id,
        recipient_id: activePartner.id,
        content: text.trim(),
      })
      .select()
      .single()

    if (!insertError && data) {
      setThread((prev) => [...prev, data as Message])
      setText('')
      fetchConversations()
    } else if (insertError) {
      setError(insertError.message)
    }
    setSending(false)
  }

  if (!me) return null

  const partnerName = (p: Profile) => p.display_name ?? p.username

  return (
    <div className="max-w-4xl mx-auto px-4 py-6">
      {/* Header */}
      <div className="flex items-center gap-3 mb-6">
        <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-brand-400 to-accent-500 flex items-center justify-center shadow-md">
          <MessagesSquare className="w-5 h-5 text-white" />
        </div>
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Chats</h1>
          <p className="text-sm text-brand-500">Message people by their username 💌</p>
        </div>
      </div>

      <div className="grid md:grid-cols-[300px,1fr] gap-4">
        {/* Left: conversations + username lookup */}
        <div className={cn('bg-white rounded-3xl border border-brand-100 shadow-sm overflow-hidden', activePartner && 'hidden md:block')}>
          {/* Search bar */}
          <form onSubmit={handleLookup} className="p-4 border-b border-brand-50">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-brand-300" />
              <input
                type="text"
                value={lookup}
                onChange={(e) => setLookup(e.target.value)}
                placeholder="Start chat: username…"
                className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-brand-200 bg-brand-50/50 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400 focus:border-transparent"
              />
            </div>
            {error && <p className="text-xs text-red-500 mt-2">{error}</p>}
          </form>

          {/* Previous conversations */}
          <div className="max-h-[60vh] overflow-y-auto divide-y divide-brand-50">
            {loading ? (
              <div className="flex items-center justify-center gap-2 py-8 text-brand-400 text-sm">
                <Loader2 className="w-4 h-4 animate-spin" /> Loading chats…
              </div>
            ) : conversations.length === 0 ? (
              <p className="text-center text-gray-400 text-xs py-8 px-4">
                No chats yet. Look someone up by their username above. 💌
              </p>
            ) : (
              conversations.map(({ partner, lastMessage, unread }) => {
                const mine = lastMessage.sender_id === me.id
                const hasUnread = unread > 0 && activePartner?.id !== partner.id
                return (
                  <button
                    key={partner.id}
                    onClick={() => openThread(partner)}
                    className={cn(
                      'w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-brand-50/50 transition',
                      activePartner?.id === partner.id && 'bg-brand-50'
                    )}
                  >
                    {/* Avatar */}
                    <div className="relative flex-shrink-0">
                      <div className="w-9 h-9 rounded-full bg-gradient-to-br from-brand-300 to-accent-400 flex items-center justify-center text-white font-bold text-sm">
                        {partnerName(partner)[0]?.toUpperCase() ?? '?'}
                      </div>
                      {hasUnread && (
                        <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-brand-500 text-white text-[9px] font-bold flex items-center justify-center">
                          {unread > 9 ? '9+' : unread}
                        </span>
                      )}
                    </div>

                    {/* Name + preview */}
                    <div className="flex-1 min-w-0">
                      <p className={cn('text-sm truncate', hasUnread ? 'font-bold text-gray-900' : 'font-semibold text-gray-800')}>
                        {partnerName(partner)}
                      </p>
                      <p className={cn('text-xs truncate', hasUnread ? 'text-gray-700 font-medium' : 'text-gray-400')}>
                        {mine ? 'You: ' : ''}{lastMessage.content}
                      </p>
                    </div>

                    {/* Time */}
                    <span className="text-[10px] text-gray-300 flex-shrink-0">
                      {formatDistanceToNow(new Date(lastMessage.created_at), { addSuffix: false })}
                    </span>
                  </button>
                )
              })
            )}
          </div>
        </div>

        {/* Right: thread */}
        <div className="bg-white rounded-3xl border border-brand-100 shadow-sm flex flex-col h-[70vh]">
          {activePartner ? (
            <>
              <div className="flex items-center gap-3 px-5 py-3.5 border-b border-brand-100">
                <button
                  onClick={() => setActivePartner(null)}
                  className="md:hidden text-brand-500"
                  title="Back to chats"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <div className="w-9 h-9 rounded-full bg-gradient-to-br from-brand-300 to-accent-400 flex items-center justify-center text-white font-bold text-sm">
                  {partnerName(activePartner)[0]?.toUpperCase() ?? '?'}
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-gray-800 truncate">{partnerName(activePartner)}</p>
                  <p className="text-xs text-brand-400 truncate">@{activePartner.username}</p>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto px-5 py-4 space-y-2">
                {thread.length === 0 ? (
                  <p className="text-center text-gray-400 text-xs py-8">
                    Say hi to @{activePartner.username} 👋
                  </p>
                ) : (
                  thread.map((m) => {
                    const mine = m.sender_id === me.id
                    return (
                      <div key={m.id} className={cn('flex', mine ? 'justify-end' : 'justify-start')}>
                        <div
                          className={cn(
                            'max-w-[75%] px-4 py-2 rounded-2xl text-sm',
                            mine
                              ? 'bg-gradient-to-r from-brand-500 to-accent-500 text-white rounded-br-sm'
                              : 'bg-brand-50 text-gray-700 rounded-bl-sm'
                          )}
                        >
                          <p className="whitespace-pre-wrap break-words">{m.content}</p>
                          <p className={cn('text-[10px] mt-0.5', mine ? 'text-white/70' : 'text-gray-400')}>
                            {formatDistanceToNow(new Date(m.created_at), { addSuffix: false })} ago
                          </p>
                        </div>
                      </div>
                    )
                  })
                )}
                <div ref={bottomRef} />
              </div>

              <form onSubmit={handleSend} className="px-5 py-4 border-t border-brand-100 flex gap-3 items-center">
                <input
                  type="text"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder={`Message @${activePartner.username}…`}
                  className="flex-1 px-4 py-2.5 rounded-2xl border border-brand-200 bg-brand-50 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400 focus:border-transparent"
                />
                <button
                  type="submit"
                  disabled={!text.trim() || sending}
                  className="w-10 h-10 rounded-full bg-gradient-to-br from-brand-500 to-accent-500 text-white flex items-center justify-center shadow-md disabled:opacity-50 hover:shadow-lg transition"
                >
                  {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                </button>
              </form>
            </>
          ) : (
            <div className="hidden md:flex flex-col items-center justify-center h-full text-center px-8 gap-3">
              <span className="text-4xl">💌</span>
              <p className="text-sm font-semibold text-gray-600">Pick a chat to start messaging</p>
              <p className="text-xs text-gray-400">
                Or search any username on the left to start a brand-new conversation.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
