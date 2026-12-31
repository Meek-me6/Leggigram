import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { formatDistanceToNow } from 'date-fns'
import type { RealtimeChannel } from '@supabase/supabase-js'
import {
  ChevronDown,
  Copy,
  Forward,
  Loader2,
  MessagesSquare,
  Pencil,
  Search,
  Send,
  Trash2,
  X,
} from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/contexts/auth'
import { cn } from '@/lib/utils'
import type { Message, Profile } from '@/lib/database.types'

interface Conversation {
  partner: Profile
  lastMessage: Message
  unread: number
}

// A message can only be edited this long after it was sent.
const EDIT_WINDOW_MS = 15 * 60 * 1000

const TYPING_BROADCAST_INTERVAL_MS = 1800
const TYPING_INDICATOR_TTL_MS = 3000

function requestNotificationPermission() {
  // Only meaningful inside a user gesture; browsers such as Chrome
  // silently ignore requests made during mount.
  if ('Notification' in window && Notification.permission === 'default') {
    void Notification.requestPermission()
  }
}

function sendNotification(senderName: string, content: string) {
  if ('Notification' in window && Notification.permission === 'granted') {
    new Notification(`💌 ${senderName}`, { body: content, icon: '/favicon.svg' })
  }
}

function pairChannelName(a: string, b: string) {
  return `typing:${[a, b].sort().join('_')}`
}

export default function ChatPage() {
  const { profile, sessionToken, refreshUnread } = useAuth()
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

  // Message actions
  const [menuForId, setMenuForId] = useState<string | null>(null)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [forwardMsg, setForwardMsg] = useState<Message | null>(null)
  const [forwardTarget, setForwardTarget] = useState<Profile | null>(null)
  const [forwardLookup, setForwardLookup] = useState('')
  const [forwardError, setForwardError] = useState<string | null>(null)
  const [forwarding, setForwarding] = useState(false)

  // Typing indicator
  const [partnerTyping, setPartnerTyping] = useState(false)

  // Edit-window clock: checked during render, so it must come from state
  const [now, setNow] = useState(() => Date.now())

  const bottomRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const nearBottomRef = useRef(true)
  const notifiedIds = useRef<Set<string>>(new Set())
  const activePartnerRef = useRef<Profile | null>(null)
  const typingChannelRef = useRef<RealtimeChannel | null>(null)
  const typingSentAtRef = useRef(0)
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const me = profile

  // Ref mirrors are written from effects only, never during render.
  useEffect(() => {
    activePartnerRef.current = activePartner
  }, [activePartner])

  // Ask for notification permission on the first real user gesture —
  // requests fired during mount are ignored by most browsers.
  useEffect(() => {
    const askOnce = () => requestNotificationPermission()
    window.addEventListener('pointerdown', askOnce, { once: true })
    return () => window.removeEventListener('pointerdown', askOnce)
  }, [])

  // Keep the edit-window clock moving so the Edit option expires visibly
  useEffect(() => {
    const clock = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(clock)
  }, [])

  // Close menus / drafts when switching partners — done in the
  // selection handlers themselves rather than via a reset effect.
  const selectPartner = (partner: Profile | null) => {
    setMenuForId(null)
    setEditingId(null)
    setText('')
    setActivePartner(partner)
  }

  // ----------------------------------------------------------------
  // Fetch conversation list
  // ----------------------------------------------------------------
  const fetchConversations = useCallback(async () => {
    if (!me || !sessionToken) return
    // Session-verified read: the messages table has no SELECT policy,
    // so threads and conversation history are only reachable via RPC.
    const { data } = await supabase.rpc('list_my_messages', { p_session: sessionToken })
    const messages = ((data as Message[]) ?? []).slice().reverse()

    const partnerIds = Array.from(new Set(
      messages.map((m) => m.sender_id === me.id ? m.recipient_id : m.sender_id)
    ))

    if (partnerIds.length === 0) { setConversations([]); return }

    const { data: partnerRows } = await supabase
      .from('profiles')
      .select('id, username, display_name, avatar_url, role, created_at')
      .in('id', partnerIds)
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
  }, [me, sessionToken])

  // ----------------------------------------------------------------
  // Fetch + mark-as-read a thread
  // ----------------------------------------------------------------
  const fetchThread = useCallback(async (partner: Profile, showSpinner = false) => {
    if (!sessionToken) return
    if (showSpinner) setLoadingThread(true)

    const { data } = await supabase.rpc('get_thread', {
      p_session: sessionToken,
      p_partner_id: partner.id,
    })
    const merged = (data as Message[]) ?? []

    setThread(merged)
    if (showSpinner) setLoadingThread(false)

    // Mark as read — server verifies we are the actual recipient
    await supabase.rpc('mark_thread_read', {
      p_session: sessionToken,
      p_partner_id: partner.id,
    })

    // Refresh counts only after the update is committed
    await Promise.all([refreshUnread(), fetchConversations()])
  }, [sessionToken, refreshUnread, fetchConversations])

  // Initial load — deferred to a microtask so the effect body itself
  // performs no synchronous state updates.
  useEffect(() => {
    if (!me) return
    queueMicrotask(() => fetchConversations().finally(() => setLoadingConvos(false)))
  }, [me, fetchConversations])

  // Auto-fetch thread when active partner changes; each new thread starts pinned to the bottom
  useEffect(() => {
    if (!activePartner) return
    nearBottomRef.current = true
    queueMicrotask(() => fetchThread(activePartner, true))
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

  // ----------------------------------------------------------------
  // Typing indicator — Supabase Realtime broadcast on a per-pair channel
  // ----------------------------------------------------------------
  useEffect(() => {
    if (!me || !activePartner) return

    const channel = supabase.channel(pairChannelName(me.id, activePartner.id), {
      config: { broadcast: { self: false } },
    })

    channel.on('broadcast', { event: 'typing' }, (msg) => {
      if ((msg.payload as { from?: string } | null)?.from !== activePartner.id) return
      setPartnerTyping(true)
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current)
      typingTimeoutRef.current = setTimeout(() => setPartnerTyping(false), TYPING_INDICATOR_TTL_MS)
    })

    channel.subscribe()
    typingChannelRef.current = channel

    return () => {
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current)
      setPartnerTyping(false)
      typingSentAtRef.current = 0
      supabase.removeChannel(channel)
      typingChannelRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me?.id, activePartner?.id])

  const broadcastTyping = () => {
    if (!me) return
    const now = Date.now()
    if (now - typingSentAtRef.current < TYPING_BROADCAST_INTERVAL_MS) return
    typingSentAtRef.current = now
    typingChannelRef.current?.send({
      type: 'broadcast',
      event: 'typing',
      payload: { from: me.id },
    })
  }

  // ----------------------------------------------------------------
  // Scrolling: jump to bottom ONLY when the user is already there.
  // If they scrolled up into history, their position is preserved.
  // ----------------------------------------------------------------
  const handleThreadScroll = () => {
    const el = scrollRef.current
    if (!el) return
    // The action menu is fixed-positioned, so it would stay glued to
    // the viewport while its message scrolls away — close it instead.
    setMenuForId(null)
    nearBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 130
  }

  useEffect(() => {
    if (nearBottomRef.current) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
    }
  }, [thread.length, activePartner?.id, loadingThread])

  // Deep-link: /chat?u=username
  useEffect(() => {
    const u = searchParams.get('u')
    if (!u || !me) return
    supabase.from('profiles').select('id, username, display_name, avatar_url, role, created_at').eq('username', u.toLowerCase().trim()).single()
      .then(({ data }) => {
        if (data) {
          selectPartner(data as Profile)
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
    const { data } = await supabase.from('profiles').select('id, username, display_name, avatar_url, role, created_at').eq('username', clean).single()
    if (!data) { setLookupError(`No user found: "${clean}".`); return }
    setLookup('')
    selectPartner(data as Profile)
  }

  // ----------------------------------------------------------------
  // Message actions
  // ----------------------------------------------------------------
  const canEdit = (m: Message) =>
    !!me && m.sender_id === me.id &&
    now - new Date(m.created_at).getTime() < EDIT_WINDOW_MS

  const handleCopy = async (m: Message) => {
    try {
      await navigator.clipboard.writeText(m.content)
      setCopiedId(m.id)
      setTimeout(() => setCopiedId((id) => (id === m.id ? null : id)), 1500)
    } catch {
      // Clipboard API unavailable (e.g. insecure context) — silently skip
    }
    setMenuForId(null)
  }

  const handleDelete = async (m: Message) => {
    setMenuForId(null)
    if (!sessionToken) { setSendError('Session expired — please sign in again.'); return }
    const { data, error } = await supabase.rpc('delete_message', {
      p_session: sessionToken,
      p_message_id: m.id,
    })
    if (error || !data) {
      setSendError(error?.message ?? 'Could not delete that message.')
      return
    }
    setThread((prev) => prev.filter((t) => t.id !== m.id))
    fetchConversations()
  }

  const startEdit = (m: Message) => {
    setMenuForId(null)
    setEditingId(m.id)
    setText(m.content)
  }

  const cancelEdit = () => {
    setEditingId(null)
    setText('')
    setSendError(null)
  }

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!me || !activePartner || !text.trim() || sending) return
    setSendError(null)

    // ---- Edit mode ----
    if (editingId) {
      const target = thread.find((m) => m.id === editingId)
      if (target && !canEdit(target)) {
        cancelEdit()
        setSendError('The 15-minute edit window for that message has passed.')
        return
      }
      if (!sessionToken) { setSendError('Session expired — please sign in again.'); return }
      setSending(true)
      const { data, error } = await supabase.rpc('edit_message', {
        p_session: sessionToken,
        p_message_id: editingId,
        p_content: text.trim(),
      })
      setSending(false)
      if (error || !data) { setSendError(error?.message ?? 'Edit failed.'); return }
      setThread((prev) => prev.map((m) => (m.id === editingId ? (data as Message) : m)))
      fetchConversations()
      cancelEdit()
      return
    }

    // ---- Normal send ----
    if (!sessionToken) { setSendError('Session expired — please sign in again.'); return }
    setSending(true)
    const { data, error } = await supabase.rpc('send_message', {
      p_session: sessionToken,
      p_recipient_id: activePartner.id,
      p_content: text.trim(),
    })

    if (!error && data) {
      nearBottomRef.current = true // your own message should always snap into view
      setThread((prev) => [...prev, data as Message])
      setText('')
      fetchConversations()
    } else if (error) {
      setSendError(error.message)
    }
    setSending(false)
  }

  const handleForwardLookup = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!forwardLookup.trim()) return
    setForwardError(null)
    const clean = forwardLookup.toLowerCase().trim()
    const { data } = await supabase.from('profiles').select('id, username, display_name, avatar_url, role, created_at').eq('username', clean).single()
    if (!data) { setForwardError(`No user found: "${clean}".`); return }
    setForwardTarget(data as Profile)
    setForwardLookup('')
  }

  const closeForward = () => {
    setForwardMsg(null)
    setForwardTarget(null)
    setForwardLookup('')
    setForwardError(null)
  }

  const handleForwardSend = async () => {
    if (!me || !forwardMsg || !forwardTarget || forwarding) return
    if (!sessionToken) { setForwardError('Session expired — please sign in again.'); return }
    setForwarding(true)
    const { data, error } = await supabase.rpc('send_message', {
      p_session: sessionToken,
      p_recipient_id: forwardTarget.id,
      p_content: forwardMsg.content,
    })
    setForwarding(false)
    if (error) { setForwardError(error.message); return }
    if (activePartner?.id === forwardTarget.id && data) {
      nearBottomRef.current = true
      setThread((prev) => [...prev, data as Message])
    }
    fetchConversations()
    closeForward()
  }

  if (!me) return null

  const name = (p: Profile) => p.display_name ?? p.username

  return (
    <div className="flex h-full overflow-hidden">

      {/* ── LEFT PANEL: conversation list ── */}
      <div className={cn(
        'flex flex-col bg-white border-r border-brand-100',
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
              <Loader2 className="w-4 h-4 animate-spin" /> Loading… </div>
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
                  onClick={() => selectPartner(partner)}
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
                onClick={() => selectPartner(null)}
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
                <p className="text-xs text-brand-400">
                  {partnerTyping ? (
                    <span className="text-green-500 font-medium">typing…</span>
                  ) : (
                    <>@{activePartner.username}</>
                  )}
                </p>
              </div>
            </div>

            {/* Messages */}
            <div
              ref={scrollRef}
              onScroll={handleThreadScroll}
              className="flex-1 overflow-y-auto px-5 py-4 space-y-2 bg-brand-50/30"
            >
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
                  const menuOpen = menuForId === m.id
                  return (
                    <div key={m.id} className={cn('flex items-start gap-1', mine ? 'justify-end' : 'justify-start')}>
                      {/* Dropdown trigger sits beside the bubble */}
                      <div className="relative flex items-start gap-1 max-w-[78%]">
                        {!mine && (
                          <MessageActions
                            open={menuOpen}
                            onToggle={() => setMenuForId(menuOpen ? null : m.id)}
                            mine={mine}
                            canEdit={canEdit(m)}
                            copied={copiedId === m.id}
                            onCopy={() => handleCopy(m)}
                            onEdit={() => startEdit(m)}
                            onForward={() => { setMenuForId(null); setForwardMsg(m) }}
                            onDelete={() => handleDelete(m)}
                          />
                        )}
                        <div className={cn(
                          'px-4 py-2 rounded-2xl text-sm shadow-sm',
                          mine
                            ? 'bg-gradient-to-r from-brand-500 to-accent-500 text-white rounded-br-sm'
                            : 'bg-white text-gray-700 rounded-bl-sm border border-brand-100'
                        )}>
                          <p className="whitespace-pre-wrap break-words">{m.content}</p>
                          <p className={cn('text-[10px] mt-1', mine ? 'text-white/60 text-right' : 'text-gray-400')}>
                            {formatDistanceToNow(new Date(m.created_at), { addSuffix: false })} ago
                            {m.edited_at && <span className="ml-1 italic">(edited)</span>}
                            {mine && m.read_at && <span className="ml-1">✓✓</span>}
                            {mine && !m.read_at && <span className="ml-1">✓</span>}
                          </p>
                        </div>
                        {mine && (
                          <MessageActions
                            open={menuOpen}
                            onToggle={() => setMenuForId(menuOpen ? null : m.id)}
                            mine={mine}
                            canEdit={canEdit(m)}
                            copied={copiedId === m.id}
                            onCopy={() => handleCopy(m)}
                            onEdit={() => startEdit(m)}
                            onForward={() => { setMenuForId(null); setForwardMsg(m) }}
                            onDelete={() => handleDelete(m)}
                          />
                        )}
                      </div>
                    </div>
                  )
                })
              )}
              <div ref={bottomRef} />
            </div>

            {/* Typing indicator above the input */}
            {partnerTyping && (
              <div className="px-5 pt-1 bg-white">
                <span className="inline-flex items-center gap-1 text-[11px] text-gray-400 bg-brand-50 rounded-full px-3 py-1">
                  <span className="flex gap-0.5">
                    <span className="w-1 h-1 rounded-full bg-brand-400 animate-bounce" style={{ animationDelay: '0ms' }} />
                    <span className="w-1 h-1 rounded-full bg-brand-400 animate-bounce" style={{ animationDelay: '150ms' }} />
                    <span className="w-1 h-1 rounded-full bg-brand-400 animate-bounce" style={{ animationDelay: '300ms' }} />
                  </span>
                  {name(activePartner)} is typing…
                </span>
              </div>
            )}

            {/* Send bar */}
            {sendError && (
              <p className="text-xs text-red-500 px-5 py-1">{sendError}</p>
            )}
            <form onSubmit={handleSend} className="flex items-center gap-3 px-5 py-3.5 border-t border-brand-100 bg-white">
              <input
                type="text"
                value={text}
                onChange={(e) => { setText(e.target.value); broadcastTyping() }}
                placeholder={
                  editingId
                    ? 'Edit your message…'
                    : `Message @${activePartner.username}…`
                }
                className={cn(
                  'flex-1 px-4 py-2.5 rounded-2xl border text-sm bg-brand-50 focus:outline-none focus:ring-2 focus:ring-brand-400 focus:border-transparent',
                  editingId ? 'border-accent-300 ring-1 ring-accent-200' : 'border-brand-200'
                )}
              />
              {editingId && (
                <button
                  type="button"
                  onClick={cancelEdit}
                  className="w-10 h-10 rounded-full border border-brand-200 text-gray-400 hover:text-red-500 hover:border-red-200 flex items-center justify-center transition flex-shrink-0"
                  title="Cancel edit"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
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

      {/* ── Forward modal ── */}
      {forwardMsg && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
          <div className="absolute inset-0 bg-black/30 backdrop-blur-sm" onClick={closeForward} />
          <div className="relative w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl z-10 flex flex-col max-h-[70vh]">
            <div className="flex items-center justify-between px-6 py-4 border-b border-brand-100">
              <div className="min-w-0">
                <h3 className="font-bold text-gray-800">Forward message</h3>
                <p className="text-xs text-gray-400 truncate">“{forwardMsg.content.slice(0, 60)}”</p>
              </div>
              <button onClick={closeForward} className="text-gray-400 hover:text-brand-500">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="px-6 py-4 overflow-y-auto space-y-4">
              {/* Pick from existing conversations */}
              {conversations.length > 0 && (
                <div>
                  <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Your chats</p>
                  <div className="space-y-1">
                    {conversations.map(({ partner }) => (
                      <button
                        key={partner.id}
                        onClick={() => setForwardTarget(partner)}
                        className={cn(
                          'w-full flex items-center gap-3 px-3 py-2 rounded-xl text-left transition',
                          forwardTarget?.id === partner.id ? 'bg-brand-100' : 'hover:bg-brand-50'
                        )}
                      >
                        <div className="w-8 h-8 rounded-full bg-gradient-to-br from-brand-300 to-accent-400 flex items-center justify-center text-white text-xs font-bold flex-shrink-0">
                          {name(partner)[0]?.toUpperCase() ?? '?'}
                        </div>
                        <span className="text-sm font-medium text-gray-700 truncate">{name(partner)}</span>
                        <span className="text-xs text-gray-400 ml-auto truncate">@{partner.username}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Or look up any username */}
              <form onSubmit={handleForwardLookup}>
                <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Send to username</p>
                <input
                  type="text"
                  value={forwardLookup}
                  onChange={(e) => { setForwardLookup(e.target.value); setForwardError(null) }}
                  placeholder="e.g. ama_bbs"
                  className="w-full px-4 py-2.5 rounded-xl border border-brand-200 bg-brand-50/50 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400 focus:border-transparent"
                />
                {forwardError && <p className="text-xs text-red-500 mt-1.5">{forwardError}</p>}
              </form>
            </div>

            <div className="px-6 py-4 border-t border-brand-100">
              <button
                onClick={handleForwardSend}
                disabled={!forwardTarget || forwarding}
                className="w-full py-3 rounded-2xl bg-gradient-to-r from-brand-500 to-accent-500 text-white font-semibold text-sm shadow-md hover:shadow-lg transition disabled:opacity-50 flex items-center justify-center gap-2"
              >
                {forwarding ? <><Loader2 className="w-4 h-4 animate-spin" /> Forwarding…</> : (
                  <><Forward className="w-4 h-4" /> Forward to {forwardTarget ? `@${forwardTarget.username}` : '…'}</>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// Per-message action dropdown rendered beside each bubble.
function MessageActions({
  open,
  onToggle,
  mine,
  canEdit,
  copied,
  onCopy,
  onEdit,
  onForward,
  onDelete,
}: {
  open: boolean
  onToggle: () => void
  mine: boolean
  canEdit: boolean
  copied: boolean
  onCopy: () => void
  onEdit: () => void
  onForward: () => void
  onDelete: () => void
}) {
  const btnRef = useRef<HTMLButtonElement>(null)
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)

  // The menu is rendered position:fixed so the thread's scroll
  // container can never clip it; coordinates come from the trigger's
  // live bounding rect (measured on click) and are clamped inside the
  // viewport, flipping above the trigger when space below runs out.
  const handleToggle = () => {
    if (open) {
      setPos(null)
      onToggle()
      return
    }

    const rect = btnRef.current?.getBoundingClientRect()
    if (rect) {
      const MENU_W = 144 // w-36
      const MENU_H = mine ? 190 : 100 // worst-case height incl. edit/delete rows

      const left = Math.max(
        8,
        Math.min(rect.left, window.innerWidth - MENU_W - 8)
      )

      let top = rect.bottom + 4
      if (top + MENU_H > window.innerHeight - 8) {
        top = Math.max(8, rect.top - MENU_H - 4)
      }

      setPos({ top, left })
    }
    onToggle()
  }

  return (
    <div className="relative flex-shrink-0">
      <button
        ref={btnRef}
        onClick={handleToggle}
        title="Message options"
        className={cn(
          'w-5 h-6 rounded-md flex items-center justify-center text-gray-300 hover:text-brand-500 transition-colors',
          open && 'text-brand-500'
        )}
      >
        <ChevronDown className="w-3.5 h-3.5" />
      </button>

      {open && pos && (
        <>
          <div className="fixed inset-0 z-10" onClick={onToggle} />
          <div
            style={{ top: pos.top, left: pos.left }}
            className="fixed z-50 w-36 bg-white rounded-xl shadow-xl border border-brand-100 py-1 text-xs"
          >
            {copied ? (
              <div className="px-3 py-2 text-green-600 font-semibold">Copied ✓</div>
            ) : (
              <button
                onClick={onCopy}
                className="w-full text-left px-3 py-2 text-gray-700 hover:bg-brand-50 flex items-center gap-2"
              >
                <Copy className="w-3.5 h-3.5" /> Copy
              </button>
            )}
            <button
              onClick={onForward}
              className="w-full text-left px-3 py-2 text-gray-700 hover:bg-brand-50 flex items-center gap-2"
            >
              <Forward className="w-3.5 h-3.5" /> Forward
            </button>
            {mine && (
              <>
                <button
                  onClick={canEdit ? onEdit : undefined}
                  disabled={!canEdit}
                  title={canEdit ? 'Edit this message' : 'Edits are only possible within 15 minutes of sending'}
                  className={cn(
                    'w-full text-left px-3 py-2 flex items-center gap-2',
                    canEdit ? 'text-gray-700 hover:bg-brand-50' : 'text-gray-300 cursor-not-allowed'
                  )}
                >
                  <Pencil className="w-3.5 h-3.5" /> Edit
                </button>
                <button
                  onClick={onDelete}
                  className="w-full text-left px-3 py-2 text-red-500 hover:bg-red-50 flex items-center gap-2"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Delete
                </button>
              </>
            )}
          </div>
        </>
      )}
    </div>
  )
}
