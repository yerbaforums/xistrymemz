'use client'

import { useEffect } from 'react'
import { flushOfflineQueue } from '@/lib/offlineQueue'

/**
 * Registers the PWA service worker. Deliberately lightweight: registration is
 * production-only, never blocks rendering, and self-heals on activation.
 */
export default function ServiceWorkerRegister() {
  useEffect(() => {
    if (typeof window === 'undefined') return
    if (process.env.NODE_ENV !== 'production') return
    if (!('serviceWorker' in navigator)) return
    if (window.location.protocol !== 'https:' && window.location.hostname !== 'localhost') return

    const notifyUpdate = (registration: ServiceWorkerRegistration) => {
      window.dispatchEvent(new CustomEvent('xistry-sw-update', { detail: { registration } }))
    }

    const register = async () => {
      try {
        const reg = await navigator.serviceWorker.register('/sw.js')
        // A waiting worker means a new version is ready — let UpdatePrompt
        // ask the user instead of silently taking over mid-session.
        if (reg.waiting && navigator.serviceWorker.controller) notifyUpdate(reg)
        reg.addEventListener('updatefound', () => {
          const installing = reg.installing
          if (!installing) return
          installing.addEventListener('statechange', () => {
            if (installing.state === 'installed' && navigator.serviceWorker.controller) notifyUpdate(reg)
          })
        })
      } catch {
        // Service worker is a progressive enhancement; never fail the app.
      }
    }
    // Wait for the page to be stable before registering.
    if (document.readyState === 'complete') {
      register()
    } else {
      window.addEventListener('load', register, { once: true })
    }

    // Replay the offline outbox when connectivity returns or the service
    // worker's background-sync fires. Resolve the session user first so a
    // different account on this device never replays someone else's queue.
    const flushWithSession = async () => {
      let userId: string | null = null
      try {
        const res = await fetch('/api/auth/session')
        if (res.ok) {
          const data = (await res.json()) as { user?: { id?: string } }
          userId = data?.user?.id || null
        }
      } catch { /* fall through with unscoped flush */ }
      return flushOfflineQueue(userId)
    }
    const onOnline = () => { void flushWithSession().catch(() => {}) }
    const onMessage = (event: MessageEvent) => {
      if (event.data?.type === 'FLUSH_OFFLINE_QUEUE') onOnline()
    }
    window.addEventListener('online', onOnline)
    navigator.serviceWorker.addEventListener('message', onMessage)
    return () => {
      window.removeEventListener('online', onOnline)
      navigator.serviceWorker.removeEventListener('message', onMessage)
    }
  }, [])

  return null
}