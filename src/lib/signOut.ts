'use client'

import { signOut } from 'next-auth/react'
import { unsubscribeFromPush } from '@/lib/pushClient'
import { clearOfflineQueue } from '@/lib/offlineQueue'

/**
 * Sign out without leaving this device's data behind for the next user:
 * drop the push subscription (server row + browser), wipe the offline
 * outbox, and purge all service-worker caches, then sign out.
 * Best-effort — the sign-out itself always runs.
 */
export async function signOutAndClear(options?: { callbackUrl?: string }): Promise<void> {
  try { await unsubscribeFromPush() } catch { /* session may already be gone */ }
  try { await clearOfflineQueue() } catch { /* ignore */ }
  try {
    if ('caches' in window) {
      const keys = await caches.keys()
      await Promise.all(keys.map((key) => caches.delete(key)))
    }
  } catch { /* ignore */ }
  try { localStorage.removeItem('xistry-install-dismissed') } catch { /* ignore */ }
  await signOut(options?.callbackUrl ? { callbackUrl: options.callbackUrl } : undefined)
}
