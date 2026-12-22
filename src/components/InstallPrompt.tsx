'use client'

import { useEffect, useState } from 'react'

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: string }>
}

const DISMISS_KEY = 'xistry-install-dismissed'

function isStandalone(): boolean {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  )
}

function isIosSafari(): boolean {
  const ua = window.navigator.userAgent
  return /iphone|ipad|ipod/i.test(ua) && !/crios|fxios/i.test(ua)
}

/** Gentle PWA install prompt: Android/desktop `beforeinstallprompt`, iOS instructions. Dismissal persists. */
export default function InstallPrompt() {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null)
  const [showIosHint, setShowIosHint] = useState(false)
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    try {
      if (localStorage.getItem(DISMISS_KEY)) return
    } catch { /* ignore */ }
    if (isStandalone()) return

    const onBeforeInstall = (e: Event) => {
      e.preventDefault()
      setDeferred(e as BeforeInstallPromptEvent)
      setVisible(true)
    }
    window.addEventListener('beforeinstallprompt', onBeforeInstall)

    if (isIosSafari()) {
      setShowIosHint(true)
      setVisible(true)
    }
    return () => window.removeEventListener('beforeinstallprompt', onBeforeInstall)
  }, [])

  if (!visible) return null

  const dismiss = () => {
    setVisible(false)
    try { localStorage.setItem(DISMISS_KEY, '1') } catch { /* ignore */ }
  }

  const install = async () => {
    if (deferred) {
      await deferred.prompt().catch(() => {})
      const choice = await deferred.userChoice.catch(() => ({ outcome: 'dismissed' }))
      if (choice.outcome === 'accepted') setVisible(false)
    }
  }

  return (
    <div
      role="dialog"
      aria-label="Install XistrYmemZ"
      style={{
        position: 'fixed', left: '0.75rem', right: '0.75rem', bottom: 'calc(76px + env(safe-area-inset-bottom, 0px))', zIndex: 60,
        maxWidth: '28rem', margin: '0 auto', padding: '0.9rem 1rem', borderRadius: '0.9rem',
        background: 'var(--surface, #171717)', color: 'inherit', boxShadow: '0 10px 30px rgba(0,0,0,0.35)',
      }}
    >
      <strong>Install XistrYmemZ</strong>
      <p style={{ margin: '0.35rem 0 0.7rem', fontSize: '0.9rem' }}>
        {showIosHint
          ? 'Tap Share, then “Add to Home Screen” to install — push notifications work once installed.'
          : 'Install the app for offline access and push notifications.'}
      </p>
      <div style={{ display: 'flex', gap: '0.5rem' }}>
        {!showIosHint && (
          <button type="button" onClick={install} style={{ padding: '0.45rem 0.9rem', borderRadius: '0.6rem', fontWeight: 600 }}>
            Install
          </button>
        )}
        <button type="button" onClick={dismiss} style={{ padding: '0.45rem 0.9rem', borderRadius: '0.6rem' }}>
          Not now
        </button>
      </div>
    </div>
  )
}
