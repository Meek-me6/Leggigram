import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { formatDistanceToNow } from 'date-fns'
import { Loader2, Search, Send, MessagesSquare } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/contexts/AuthContext'
import { cn } from '@/lib/utils'
import type { Message, Profile } from '@/lib/database.types'

interface Conversation {
  partner: Profile
  lastMessage: Message
  unread: number
}

function requestNotificationPermission() {
  if ('Notification' in window && Notification.permission === 'default') {
    Notification.requestPermission()
  }
}

function sendNotification(senderName: string, content: string) {
  if ('Notification' in window && Notification.permission === 'granted') {
    new Notification(`💌 ${senderName}`, { body: content, icon: '/favicon.ico' })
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
  const [loadingConvos, setLoadingConvos] = useState(true)
  const [loadingThread, setLoadingThread] = useState(false)
  const [sending, setSending] = useState(false)
  const [lookupError, setLookupError] = useState<string | null>(null)
  const [sendError, setSendError] = useState<string | null>(null)
  const bottomRef = useRef<HTMLDivElement>(null)
  const notifiedIds = useRef<Set<string>>(new Set())
  const activePartnerRef = useRef<Profile | null>(null)
  activePartnerRef.current = activePartner

  const me = profile

  useEffect(() => { requestNotificationPermission() }, [])

  // ----------------------------------------------------------------
  // Fetch conversation list
  // ----------------------------------------------------------------
  const fetchConversations = useCallback(async () => {
    if (!me) return
    const { data } = await supabase
      .from('messages')
      .select('*')
      .or(`sender_id.eq.${me.id},recipient_id.eq.${me.id}`)
      .order('created_at', { ascending: false })
      .limit(400)

    const messages = (data as Message[]) ?? []

    const partnerIds = Array.from(new Set(
      messages.map((m) => m.sender_id === me.id ? m.recipient_id : m.sender_id)
    ))

    if (partnerIds.length === 0) { setConversations([]); return }

    const { data: partnerRows } = await supabase
      .from('profiles').select('*').in('id', partnerIds)
    const partners = (partnerRows as Profile[]) ?? []

    const lastByPartner = new Map<string, Message>()
    const unreadByPartner = new Map<string, number>()

    for (const m of messages) {
      const pid = m.sender_id === me.id ? m.recipient_id : m.sender_id
      if (!lastByPartner.has(pid)) lastByPartner.set(pid, m)
      if (m.recipient_id === me.id && !m.read_at) {
        unreadByPartner.set(m.sender_id, (unreadByPartner.get(m.sender_id) ?? 0) + 1)
      }
    }

    // Browser notifications for new messages not yet seen
    for (const m of messages) {
      if (m.sender_id !== me.id && !m.read_at && !notifiedIds.current.has(m.id)) {
        notifiedIds.current.add(m.id)
        if (activePartnerRef.current?.id !== m.sender_id) {
          const sender = partners.find((p) => p.id === m.sender_id)
          sendNotification(sender?.display_name ?? sender?.username ?? 'Someone', m.content)
        }
      }
    }

    const list: Conversation[] = partners
      .map((partner) => {
        const lastMessage = lastByPartner.get(partner.id)
        return lastMessage ? { partner, lastMessage, unread: unreadByPartner.get(partner.id) ?? 0 } : null
      })
      .filter((c): c is Conversation => c !== null)
      .sort((a, b) =>
        new Date(b.lastMessage.created_at).getTime() - new Date(a.lastMessage.created_at).getTime()
      )

    setConversations(list)
  }, [me])

  // ----------------------------------------------------------------
  // Fetch + mark-as-read a thread
  // ----------------------------------------------------------------
  const fetchThread = useCallback(async (partner: Profile, showSpinner = false) => {
    if (!me) return
    if (showSpinner) setLoadingThread(true)

    const [sent, received] = await Promise.all([
      supabase.from('messages').select('*')
        .eq('sender_id', me.id).eq('recipient_id', partner.id)
        .order('created_at', { ascending: true }).limit(300),
      supabase.from('messages').select('*')
        .eq('sender_id', partner.id).eq('recipient_id', me.id)
        .order('created_at', { ascending: true }).limit(300),
    ])

    const merged = [
      ...((sent.data as Message[]) ?? []),
      ...((received.data as Message[]) ?? []),
    ].sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())

    setThread(merged)
    if (showSpinner) setLoadingThread(false)

    // Mark as read — this is what clears the badge
    await supabase.from('messages')
      .update({ read_at: new Date().toISOString() })
      .eq('sender_id', partner.id)
      .eq('recipient_id', me.id)
      .is('read_at', null)

    // Refresh counts only after the update is committed
    await Promise.all([refreshUnread(), fetchConversations()])
  }, [me, refreshUnread, fetchConversations])

  // Initial load
  useEffect(() => {
    if (!me) return
    fetchConversations().finally(() => setLoadingConvos(false))
  }, [me, fetchConversations])

  // Auto-fetch thread when active partner changes
  useEffect(() => {
    if (activePartner) fetchThread(activePartner, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePartner?.id])

  // Poll every 5 seconds
  useEffect(() => {
    if (!me) return
    const id = setInterval(() => {
      fetchConversations()
      if (activePartnerRef.current) fetchThread(activePartnerRef.current)
    }, 5000)
    return () => clearInterval(id)
  }, [me, fetchConversations, fetchThread])

  // Scroll to bottom when thread updates
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [thread])

  // Deep-link: /chat?u=username
  useEffect(() => {
    const u = searchParams.get('u')
    if (!u || !me) return
    supabase.from('profiles').select('*').eq('username', u.toLowerCase().trim()).single()
      .then(({ data }) => {
        if (data) {
          setActivePartner(data as Profile)
          setSearchParams({}, { replace: true })
        }
      })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, me])

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!lookup.trim()) return
    setLookupError(null)
    const clean = lookup.toLowerCase().trim()
    const { data } = await supabase.from('profiles').select('*').eq('username', clean).single()
    if (!data) { setLookupError(`No user found: "${clean}".`); return }
    setLookup('')
    setActivePartner(data as Profile)
  }

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!me || !activePartner || !text.trim() || sending) return
    setSendError(null)
    setSending(true)

    const { data, error } = await supabase.from('messages')
      .insert({ sender_id: me.id, recipient_id: activePartner.id, content: text.trim() })
      .select().single()

    if (!error && data) {
      setThread((prev) => [...prev, data as Message])
      setText('')
      fetchConversations()
    } else if (error) {
      setSendError(error.message)
    }
    setSending(false)
  }

  if (!me) return null

  const name = (p: Profile) => p.display_name ?? p.username

  return (
    <div className="absolute inset-0 flex overflow-hidden">

      {/* ── LEFT PANEL: conversation list ── */}
      <div className={cn(
        'flex flex-col bg-white border-r border-brand-100',
        // Mobile: full width when no thread open, hidden when thread open
        activePartner ? 'hidden md:flex md:w-80 lg:w-96' : 'flex w-full md:w-80 lg:w-96'
      )}>
        {/* Header */}
        <div className="px-5 pt-5 pb-3 border-b border-brand-50">
          <div className="flex items-center gap-3 mb-4">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-brand-400 to-accent-500 flex items-center justify-center shadow-sm">
              <MessagesSquare className="w-4 h-4 text-white" />
            </div>
            <h1 className="text-lg font-bold text-gray-900">Chats</h1>
          </div>
          {/* Search / new chat */}
          <form onSubmit={handleLookup}>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-brand-300" />
              <input
                type="text"
                value={lookup}
                onChange={(e) => { setLookup(e.target.value); setLookupError(null) }}
                placeholder="Search username to chat…"
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-brand-200 bg-brand-50/50 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400 focus:border-transparent"
              />
            </div>
            {lookupError && <p className="text-xs text-red-500 mt-1.5">{lookupError}</p>}
          </form>
        </div>

        {/* Conversation rows */}
        <div className="flex-1 overflow-y-auto divide-y divide-brand-50">
          {loadingConvos ? (
            <div className="flex items-center justify-center gap-2 py-10 text-brand-400 text-sm">
              <Loader2 className="w-4 h-4 animate-spin" /> Loading…
            </div>
          ) : conversations.length === 0 ? (
            <p className="text-center text-gray-400 text-xs py-10 px-5">
              No chats yet. Search a username above to start one. 💌
            </p>
          ) : (
            conversations.map(({ partner, lastMessage, unread }) => {
              const isActive = activePartner?.id === partner.id
              const hasUnread = unread > 0 && !isActive
              const mine = lastMessage.sender_id === me.id
              return (
                <button
                  key={partner.id}
                  onClick={() => setActivePartner(partner)}
                  className={cn(
                    'w-full flex items-center gap-3 px-4 py-3 text-left transition-colors',
                    isActive ? 'bg-brand-50' : 'hover:bg-brand-50/60'
                  )}
                >
                  {/* Avatar + unread dot */}
                  <div className="relative flex-shrink-0">
                    <div className="w-10 h-10 rounded-full bg-gradient-to-br from-brand-300 to-accent-400 flex items-center justify-center text-white font-bold text-sm">
                      {name(partner)[0]?.toUpperCase() ?? '?'}
                    </div>
                    {hasUnread && (
                      <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-brand-500 text-white text-[9px] font-bold flex items-center justify-center leading-none">
                        {unread > 9 ? '9+' : unread}
                      </span>
                    )}
                  </div>

                  {/* Name + preview */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-baseline justify-between gap-1">
                      <p className={cn('text-sm truncate', hasUnread ? 'font-bold text-gray-900' : 'font-semibold text-gray-700')}>
                        {name(partner)}
                      </p>
                      <span className="text-[10px] text-gray-300 flex-shrink-0 whitespace-nowrap">
                        {formatDistanceToNow(new Date(lastMessage.created_at), { addSuffix: false })}
                      </span>
                    </div>
                    <p className={cn('text-xs truncate', hasUnread ? 'text-gray-700 font-medium' : 'text-gray-400')}>
                      {mine ? 'You: ' : ''}{lastMessage.content}
                    </p>
                  </div>
                </button>
              )
            })
          )}
        </div>
      </div>

      {/* ── RIGHT PANEL: thread ── */}
      <div className={cn(
        'flex-1 flex flex-col bg-white',
        !activePartner && 'hidden md:flex'
      )}>
        {activePartner ? (
          <>
            {/* Thread header */}
            <div className="flex items-center gap-3 px-5 py-3.5 border-b border-brand-100 bg-white">
              <button
                onClick={() => setActivePartner(null)}
                className="md:hidden text-brand-500 mr-1"
                title="Back"
              >
                ←
              </button>
              <div className="w-9 h-9 rounded-full bg-gradient-to-br from-brand-300 to-accent-400 flex items-center justify-center text-white font-bold text-sm flex-shrink-0">
                {name(activePartner)[0]?.toUpperCase() ?? '?'}
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-gray-800 truncate">{name(activePartner)}</p>
                <p className="text-xs text-brand-400">@{activePartner.username}</p>
              </div>
            </div>

            {/* Messages */}
            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-2 bg-brand-50/30">
              {loadingThread ? (
                <div className="flex items-center justify-center gap-2 py-10 text-brand-400 text-sm">
                  <Loader2 className="w-4 h-4 animate-spin" />
                </div>
              ) : thread.length === 0 ? (
                <p className="text-center text-gray-400 text-xs py-10">
                  Say hi to @{activePartner.username} 👋
                </p>
              ) : (
                thread.map((m) => {
                  const mine = m.sender_id === me.id
                  return (
                    <div key={m.id} className={cn('flex', mine ? 'justify-end' : 'justify-start')}>
                      <div className={cn(
                        'max-w-[72%] px-4 py-2 rounded-2xl text-sm shadow-sm',
                        mine
                          ? 'bg-gradient-to-r from-brand-500 to-accent-500 text-white rounded-br-sm'
                          : 'bg-white text-gray-700 rounded-bl-sm border border-brand-100'
                      )}>
                        <p className="whitespace-pre-wrap break-words">{m.content}</p>
                        <p className={cn('text-[10px] mt-1', mine ? 'text-white/60 text-right' : 'text-gray-400')}>
                          {formatDistanceToNow(new Date(m.created_at), { addSuffix: false })} ago
                          {mine && m.read_at && <span className="ml-1">✓✓</span>}
                          {mine && !m.read_at && <span className="ml-1">✓</span>}
                        </p>
                      </div>
                    </div>
                  )
                })
              )}
              <div ref={bottomRef} />
            </div>

            {/* Send bar */}
            {sendError && (
              <p className="text-xs text-red-500 px-5 py-1">{sendError}</p>
            )}
            <form onSubmit={handleSend} className="flex items-center gap-3 px-5 py-3.5 border-t border-brand-100 bg-white">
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
                className="w-10 h-10 rounded-full bg-gradient-to-br from-brand-500 to-accent-500 text-white flex items-center justify-center shadow-md disabled:opacity-50 hover:shadow-lg transition flex-shrink-0"
              >
                {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              </button>
            </form>
          </>
        ) : (
          /* Empty state — desktop only */
          <div className="flex flex-col items-center justify-center h-full text-center px-10 gap-4">
            <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-brand-100 to-accent-100 flex items-center justify-center">
              <MessagesSquare className="w-8 h-8 text-brand-400" />
            </div>
            <p className="text-sm font-semibold text-gray-600">Select a chat to start messaging</p>
            <p className="text-xs text-gray-400 max-w-xs">
              Your conversations appear on the left. Search a username to start a new one.
            </p>
          </div>
        )}
      </div>
    </div>
  )
}
