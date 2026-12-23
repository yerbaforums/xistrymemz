'use client'

import { useSession } from 'next-auth/react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useEffect, useState, useRef, Suspense, Fragment } from 'react'
import Link from 'next/link'
import styles from '../../messages/messages.module.css'
import { getUserProfileUrl } from '@/lib/utils'
import TranslateButton from '@/components/TranslateButton'
import { SkeletonList } from '@/components/Skeleton'
import Loading from '@/components/Loading'
import { EmptyState } from '@/components/EmptyState'
import Avatar from '@/components/Avatar'
import { useNotificationSSE } from '@/hooks/useNotificationSSE'
import { queuedFetch } from '@/lib/offlineQueue'

import InboxView from '@/components/InboxView'

interface User {
  id: string
  name: string | null
  email: string
  image: string | null
}

interface Message {
  id: string
  senderId: string
  receiverId: string
  content: string
  createdAt: string
  read?: boolean
  /** Optimistic bubble waiting in the offline outbox (not yet on the server). */
  queued?: boolean
  sender?: User
  receiver?: User
}

interface Conversation {
  userId: string
  user: User
  lastMessage: Message
  unreadCount: number
}

function DashboardMessagesContent() {
  const { data: session, status } = useSession()
  const router = useRouter()
  const searchParams = useSearchParams()
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [selectedUser, setSelectedUser] = useState<User | null>(null)
  const [messages, setMessages] = useState<Message[]>([])
  const [newMessage, setNewMessage] = useState('')
  const [loading, setLoading] = useState(true)
  const [mode, setMode] = useState<'chat' | 'inbox'>('inbox')
  const [fetchError, setFetchError] = useState<string | null>(null)
  const [sendError, setSendError] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const [convQuery, setConvQuery] = useState('')
  const [peerTyping, setPeerTyping] = useState(false)
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastTypingSentRef = useRef(0)
  const messagesEndRef = useRef<HTMLDivElement>(null)

  const userParam = searchParams.get('user')
  const inquiryParam = searchParams.get('inquiry')
  const [inquiryService, setInquiryService] = useState<{ id: string; title: string; price: number | null } | null>(null)

  useEffect(() => {
    if (session?.user) {
      fetchConversations()
      if (userParam) {
        fetchUser(userParam)
        setMode('chat')
      }
    }
  }, [session, userParam])

  // Prefill a service inquiry into the composer (once per inquiry param).
  // Reads newMessage via ref to avoid re-running after the user starts typing.
  const inquiryPrefilledRef = useRef<string | null>(null)
  const newMessageRef = useRef(newMessage)
  newMessageRef.current = newMessage
  useEffect(() => {
    if (!userParam || !inquiryParam) return
    if (inquiryPrefilledRef.current === inquiryParam) return
    if (newMessageRef.current.trim()) return
    inquiryPrefilledRef.current = inquiryParam
    fetch(`/api/services/${inquiryParam}`)
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        const svc = data?.data?.service || data?.service
        const title = svc?.title || 'your service'
        if (svc) setInquiryService({ id: inquiryParam, title: svc.title, price: svc.price ?? null })
        const url = `${window.location.origin}/services/${inquiryParam}`
        setNewMessage(`Hi! I'm interested in "${title}" (${url}). Here's what I'm looking for: `)
      })
      .catch(() => {
        setNewMessage(`Hi! I'm interested in your service (${window.location.origin}/services/${inquiryParam}). Here's what I'm looking for: `)
      })
  }, [userParam, inquiryParam])

  useEffect(() => {
    if (selectedUser) {
      fetchMessages(selectedUser.id)
    }
  }, [selectedUser])

  // Safety-net poll (SSE below handles the instant path): 30s, paused while hidden.
  useEffect(() => {
    if (!selectedUser) return
    const refresh = () => {
      if (document.visibilityState === 'hidden') return
      fetchMessages(selectedUser.id, { silent: true })
      fetchConversations()
    }
    const interval = setInterval(refresh, 30000)
    const onVisible = () => { if (document.visibilityState === 'visible') refresh() }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(interval)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [selectedUser])

  // Instant updates: new messages/notifications arrive over the notification
  // SSE stream; typing signals ride the same channel.
  useNotificationSSE((event) => {
    if (event.type === 'typing') {
      setPeerTyping(true)
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current)
      typingTimeoutRef.current = setTimeout(() => setPeerTyping(false), 4000)
      return
    }
    if (event.type === 'message' || event.type === 'notification') {
      void fetchConversations()
      if (selectedUser) void fetchMessages(selectedUser.id, { silent: true })
    }
  })

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  const fetchConversations = async () => {
    try {
      const res = await fetch('/api/messages/conversations')
      if (res.ok) {
        const data = await res.json()
        setConversations(data?.data?.conversations || data?.conversations || [])
      }
    } catch {
      // silent — empty state covers failure
    } finally {
      setLoading(false)
    }
  }

  const fetchUser = async (userId: string) => {
    setFetchError(null)
    try {
      const res = await fetch(`/api/users/${userId}`)
      if (res.ok) {
        const data = await res.json()
        setSelectedUser(data.user)
      } else {
        setFetchError('User not found')
      }
    } catch {
      setFetchError('Failed to load user')
    }
  }

  const fetchMessages = async (userId: string, opts?: { silent?: boolean }) => {
    if (!opts?.silent) setFetchError(null)
    try {
      const res = await fetch(`/api/messages?user=${userId}`)
      if (res.ok) {
        const data = await res.json()
        const serverMessages: Message[] = data?.data?.messages || data?.messages || []
        // Preserve still-queued offline bubbles the server doesn't know yet.
        setMessages(prev => {
          const queued = prev.filter(m => m.queued && !serverMessages.some(s => s.senderId === m.senderId && s.content === m.content))
          return queued.length > 0 ? [...serverMessages, ...queued] : serverMessages
        })
      } else if (!opts?.silent) {
        setFetchError('Failed to load messages')
      }
    } catch {
      if (!opts?.silent) setFetchError('Failed to load messages')
    }
  }

  const sendMessage = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newMessage.trim() || !selectedUser || sending) return

    const content = newMessage.trim()
    const tempId = `temp-${Date.now()}`
    const optimistic: Message = {
      id: tempId,
      senderId: session?.user?.id || '',
      receiverId: selectedUser.id,
      content,
      createdAt: new Date().toISOString(),
      read: false,
    }
    setMessages(prev => [...prev, optimistic])
    setNewMessage('')
    setSendError(null)
    setSending(true)

    try {
      const res = await queuedFetch('/api/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          receiverId: selectedUser.id,
          content
        })
      }, { userId: session?.user?.id })

      if (res.ok) {
        fetchMessages(selectedUser.id)
        fetchConversations()
      } else {
        setMessages(prev => prev.filter(m => m.id !== tempId))
        setNewMessage(content)
        setSendError('Failed to send. Tap Send to retry.')
      }
    } catch {
      // queuedFetch already stored the request in the offline outbox when
      // the network failed — keep the bubble marked queued instead of
      // dropping the message on the floor.
      setMessages(prev => prev.map(m => (m.id === tempId ? { ...m, queued: true } : m)))
      setSendError('Offline — message queued and will send when you reconnect.')
    } finally {
      setSending(false)
    }
  }

  if (status === 'loading' || loading) {
    return <SkeletonList count={3} />
  }

  return (
    <>

      <div className={styles.modeTabs}>
        <button
          className={`${styles.modeTab} ${mode === 'inbox' ? styles.modeTabActive : ''}`}
          onClick={() => setMode('inbox')}
        >
          📬 Inbox
        </button>
        <button
          className={`${styles.modeTab} ${mode === 'chat' ? styles.modeTabActive : ''}`}
          onClick={() => setMode('chat')}
        >
          💬 Chat
        </button>
      </div>

      {mode === 'inbox' ? (
        <InboxView onChatUser={(userId) => {
          setMode('chat')
          fetchUser(userId)
        }} />
      ) : (
      <div className={styles.messagesLayout}>
        <div className={styles.conversationsList}>
          <div className={styles.conversationsHeader}>
            <h2>Conversations</h2>
            <Link href="/community?ref=messages" className={styles.newMessageBtn}>+ Find People</Link>
          </div>
          <input
            type="search"
            value={convQuery}
            onChange={(e) => setConvQuery(e.target.value)}
            placeholder="Search conversations…"
            aria-label="Search conversations"
            style={{ width: '100%', minHeight: 44, marginBottom: 8, borderRadius: 10, border: '1px solid var(--border-color)', background: 'var(--bg-secondary)', color: 'var(--text-primary)', padding: '0 12px', fontSize: '0.9rem' }}
          />

          {conversations.length > 0 ? (
            <div className={styles.conversations}>
              {conversations.filter(conv => !convQuery.trim() || (conv.user.name || '').toLowerCase().includes(convQuery.trim().toLowerCase()) || conv.user.email.toLowerCase().includes(convQuery.trim().toLowerCase())).map((conv) => (
                <button
                  key={conv.userId}
                  className={`${styles.conversationItem} ${selectedUser?.id === conv.userId ? styles.active : ''}`}
                  onClick={() => {
                    setMode('chat')
                    setSelectedUser(conv.user)
                    router.replace(`/dashboard/messages?user=${conv.userId}`, { scroll: false })
                  }}
                >
                  <div className={styles.conversationAvatar}>
                    <Avatar src={conv.user.image} name={conv.user.name || conv.user.email} size={40} />
                  </div>
                  <div className={styles.conversationInfo}>
                    <div className={styles.conversationName}>
                      {conv.user.name || 'Anonymous User'}
                      {conv.unreadCount > 0 && (
                        <span className={styles.unreadBadge}>{conv.unreadCount}</span>
                      )}
                    </div>
                    <p className={styles.conversationPreview}>
                      {conv.lastMessage?.content?.substring(0, 40)}
                      {conv.lastMessage?.content?.length > 40 ? '...' : ''}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          ) : (
            <EmptyState icon="💬" title="No conversations yet" description="Connect with community members to start chatting." />
          )}
        </div>

        <div className={styles.chatArea}>
          {selectedUser ? (
            <>
              <div className={styles.chatHeader}>
                <div className={styles.chatUserInfo}>
                  <div className={styles.chatAvatar}>
                    <Avatar src={selectedUser.image} name={selectedUser.name || selectedUser.email} size={40} />
                  </div>
                  <div>
                    <h3>{selectedUser.name || 'Anonymous User'}</h3>
                    <p>{peerTyping ? <span style={{ color: 'var(--accent-primary)' }}>typing…</span> : selectedUser.email}</p>
                  </div>
                </div>
                <Link href={getUserProfileUrl(selectedUser)} className={styles.viewProfileBtn}>
                  View Profile
                </Link>
              </div>

              {inquiryService && (
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '8px 12px', background: 'var(--bg-secondary)', borderRadius: 8, marginBottom: 8, fontSize: '0.82rem' }} role="status">
                  <span>💬 Inquiry about</span>
                  <Link href={`/services/${inquiryService.id}`} style={{ fontWeight: 700 }}>{inquiryService.title}</Link>
                  {inquiryService.price != null && <span>· ${inquiryService.price}</span>}
                  <Link href={`/services/${inquiryService.id}`} style={{ marginLeft: 'auto' }}>Book →</Link>
                </div>
              )}

              {fetchError && (
                <div className={styles.errorBanner}>{fetchError}</div>
              )}

              <div className={styles.messagesContainer}>
                {messages.map((message, idx) => {
                  const isOwn = message.senderId === session?.user?.id
                  const dayKey = new Date(message.createdAt).toDateString()
                  const prevDay = idx > 0 ? new Date(messages[idx - 1].createdAt).toDateString() : null
                  const showDivider = dayKey !== prevDay
                  const todayKey = new Date().toDateString()
                  const yesterdayKey = new Date(Date.now() - 86400000).toDateString()
                  const dividerLabel = dayKey === todayKey ? 'Today' : dayKey === yesterdayKey ? 'Yesterday' : new Date(message.createdAt).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
                  const statusText = message.queued ? '⏳ queued' : isOwn ? (message.read ? '✓✓ Read' : '✓ Sent') : ''
                  return (
                    <Fragment key={message.id}>
                      {showDivider && (
                        <div style={{ textAlign: 'center', fontSize: '0.72rem', color: 'var(--text-secondary)', margin: '10px 0 4px' }}>
                          {dividerLabel}
                        </div>
                      )}
                      <div
                        key={message.id}
                        className={`${styles.message} ${isOwn ? styles.own : styles.other}`}
                      >
                        {!isOwn && (
                          <div className={styles.messageAvatar}>
                            <Avatar src={message.sender?.image} name={message.sender?.name} size={24} />
                          </div>
                        )}
                        <div className={styles.messageBubble}>
                          <p>{message.content}</p>
                          <TranslateButton text={message.content} />
                          <span className={styles.messageTime} title={message.queued ? 'Queued — will send when you reconnect' : isOwn ? (message.read ? 'Read' : 'Delivered') : undefined}>
                            {new Date(message.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                            {isOwn && statusText ? ` · ${statusText}` : ''}
                          </span>
                        </div>
                      </div>
                    </Fragment>
                  )
                })}
                <div ref={messagesEndRef} />
              </div>

              {sendError && (
                <div className={styles.errorBanner} role="alert">{sendError}</div>
              )}

              <form className={styles.messageForm} onSubmit={sendMessage}>
                <input
                  type="text"
                  value={newMessage}
                  onChange={(e) => {
                    setNewMessage(e.target.value)
                    const now = Date.now()
                    if (e.target.value.trim() && selectedUser && now - lastTypingSentRef.current > 3000) {
                      lastTypingSentRef.current = now
                      fetch('/api/messages/typing', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ receiverId: selectedUser.id }),
                      }).catch(() => {})
                    }
                  }}
                  placeholder="Type a message..."
                  className={styles.messageInput}
                  aria-label="Type a message"
                />
                <button type="submit" className={styles.sendBtn} disabled={!newMessage.trim() || sending}>
                  {sending ? 'Sending...' : 'Send'}
                </button>
              </form>
            </>
          ) : (
            <div className={styles.noChatSelected}>
              <div className={styles.noChatIcon}>💬</div>
              <h3>Select a conversation</h3>
              <p>Choose a conversation from the list or connect with new members</p>
              <a href="/community" className={styles.connectBtn}>
                Browse Community
              </a>
            </div>
          )}
        </div>
      </div>
      )}
    </>
  )
}

export default function DashboardMessagesPage() {
  return (
    <Suspense fallback={<Loading size="medium" />}>
      <DashboardMessagesContent />
    </Suspense>
  )
}
