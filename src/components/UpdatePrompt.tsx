'use client'

import { useEffect, useState } from 'react'

/**
 * "Update available" banner fed by ServiceWorkerRegister's
 * `xistry-sw-update` event. Accepting activates the waiting worker and
 * reloads once it takes control; dismissing hides it for this tab session.
 */
export default function UpdatePrompt() {
  const [registration, setRegistration] = useState<ServiceWorkerRegistration | null>(null)
  const [dismissed, setDismissed] = useState(false)

  useEffect(() => {
    const onUpdate = (event: Event) => {
      const detail = (event as CustomEvent<{ registration?: ServiceWorkerRegistration }>).detail
      if (detail?.registration) setRegistration(detail.registration)
    }
    window.addEventListener('xistry-sw-update', onUpdate)
    return () => window.removeEventListener('xistry-sw-update', onUpdate)
  }, [])

  if (!registration || dismissed) return null

  const applyUpdate = () => {
    const waiting = registration.waiting
    if (!waiting) return
    const onControllerChange = () => {
      navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange)
      window.location.reload()
    }
    navigator.serviceWorker.addEventListener('controllerchange', onControllerChange)
    waiting.postMessage({ type: 'SKIP_WAITING' })
    // Fallback: if activation stalls, reload anyway so the user isn't stuck.
    window.setTimeout(() => window.location.reload(), 3000)
  }

  return (
    <div
      role="dialog"
      aria-label="App update available"
      style={{
        position: 'fixed', left: '0.75rem', right: '0.75rem', bottom: 'calc(76px + env(safe-area-inset-bottom, 0px))', zIndex: 70,
        maxWidth: '28rem', margin: '0 auto', padding: '0.9rem 1rem', borderRadius: '0.9rem',
        background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', color: 'var(--text-primary)',
        boxShadow: '0 10px 30px rgba(0,0,0,0.35)',
      }}
    >
      <strong>🔄 Update available</strong>
      <p style={{ margin: '0.35rem 0 0.7rem', fontSize: '0.9rem' }}>A new version of XistrYmemZ is ready. Update now for the latest fixes.</p>
      <div style={{ display: 'flex', gap: '0.5rem' }}>
        <button type="button" onClick={applyUpdate} style={{ minHeight: 44, padding: '0.45rem 0.9rem', borderRadius: '0.6rem', fontWeight: 700, background: 'var(--accent-primary)', color: 'var(--bg-primary)', border: 'none', cursor: 'pointer' }}>
          Update now
        </button>
        <button type="button" onClick={() => setDismissed(true)} style={{ minHeight: 44, padding: '0.45rem 0.9rem', borderRadius: '0.6rem', border: '1px solid var(--border-color)', background: 'transparent', color: 'inherit', cursor: 'pointer' }}>
          Later
        </button>
      </div>
    </div>
  )
}
