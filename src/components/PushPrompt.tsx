'use client'

import { useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'
import { useSession } from 'next-auth/react'
import { isPushSupported, subscribeToPush } from '@/lib/pushClient'

const DISMISS_KEY = 'xistry-push-prompt-dismissed'

/**
 * One-time contextual prompt to enable Web Push on touch devices.
 * Shows only when signed in, permission is undecided, and push is
 * supported — the Settings toggle remains the canonical control.
 */
export default function PushPrompt() {
  const pathname = usePathname()
  const { data: session, status } = useSession()
  const [visible, setVisible] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (status !== 'authenticated' || !session?.user?.id) return
    if (pathname?.startsWith('/auth')) return
    try {
      if (sessionStorage.getItem(DISMISS_KEY)) return
    } catch { /* ignore */ }
    if (!isPushSupported()) return
    const coarse = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches
    const standalone =
      window.matchMedia?.('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true
    if (!coarse && !standalone) return
    if (Notification.permission !== 'default') return

    let cancelled = false
    fetch('/api/user/preferences')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled) return
        const pushEnabled = data?.preferences?.delivery?.push === true
        if (!pushEnabled) setVisible(true)
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [status, session?.user?.id, pathname])

  if (!visible) return null

  const dismiss = () => {
    setVisible(false)
    try { sessionStorage.setItem(DISMISS_KEY, '1') } catch { /* ignore */ }
  }

  const enable = async () => {
    setBusy(true)
    setError(null)
    try {
      await subscribeToPush()
      await fetch('/api/user/preferences', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ delivery: { push: true } }),
      }).catch(() => {})
      setVisible(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not enable push notifications.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      role="dialog"
      aria-label="Enable notifications"
      style={{
        position: 'fixed', left: '0.75rem', right: '0.75rem', bottom: 'calc(76px + env(safe-area-inset-bottom, 0px))', zIndex: 65,
        maxWidth: '28rem', margin: '0 auto', padding: '0.9rem 1rem', borderRadius: '0.9rem',
        background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', color: 'var(--text-primary)',
        boxShadow: '0 10px 30px rgba(0,0,0,0.35)',
      }}
    >
      <strong>🔔 Get notified on this device</strong>
      <p style={{ margin: '0.35rem 0 0.7rem', fontSize: '0.9rem' }}>
        Orders, messages, and reminders — straight to your phone. Self-hosted push, no third party. You can turn this off anytime in Settings.
      </p>
      {error && <p role="alert" style={{ margin: '0 0 0.6rem', fontSize: '0.85rem' }}>{error}</p>}
      <div style={{ display: 'flex', gap: '0.5rem' }}>
        <button
          type="button"
          onClick={() => void enable()}
          disabled={busy}
          style={{ minHeight: 44, padding: '0.45rem 0.9rem', borderRadius: '0.6rem', fontWeight: 700, background: 'var(--accent-primary)', color: 'var(--bg-primary)', border: 'none', cursor: 'pointer' }}
        >
          {busy ? 'Enabling…' : 'Enable'}
        </button>
        <button
          type="button"
          onClick={dismiss}
          style={{ minHeight: 44, padding: '0.45rem 0.9rem', borderRadius: '0.6rem', border: '1px solid var(--border-color)', background: 'transparent', color: 'inherit', cursor: 'pointer' }}
        >
          Not now
        </button>
      </div>
    </div>
  )
}
