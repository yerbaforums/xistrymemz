import { setVapidDetails, sendNotification } from 'web-push'
import { prisma } from '@/lib/prisma'

let configured = false

export function getVapidPublicKey(): string | null {
  return (
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ||
    process.env.VAPID_PUBLIC_KEY ||
    null
  )
}

export function isPushConfigured(): boolean {
  return Boolean(getVapidPublicKey() && process.env.VAPID_PRIVATE_KEY)
}

function ensureConfigured(): boolean {
  if (configured) return true
  const publicKey = getVapidPublicKey()
  const privateKey = process.env.VAPID_PRIVATE_KEY
  if (!publicKey || !privateKey) return false
  setVapidDetails(
    process.env.VAPID_SUBJECT || 'mailto:noreply@xistrymemz.xyz',
    publicKey,
    privateKey,
  )
  configured = true
  return true
}

export interface PushPayload {
  title: string
  body: string
  url?: string
  tag?: string
}

/** Send to every subscription for a user; prunes dead endpoints (404/410). Soft-fails when push is unconfigured. */
export async function sendPushToUser(userId: string, payload: PushPayload): Promise<number> {
  if (!ensureConfigured()) return 0
  const subs = await prisma.pushSubscription.findMany({ where: { userId } })
  if (subs.length === 0) return 0

  let sent = 0
  for (const sub of subs) {
    try {
      await sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        JSON.stringify(payload),
      )
      sent++
    } catch (err) {
      const status = (err as { statusCode?: number })?.statusCode
      if (status === 404 || status === 410) {
        await prisma.pushSubscription.delete({ where: { id: sub.id } }).catch(() => {})
      } else {
        console.warn(`[push] send failed for subscription ${sub.id}:`, err instanceof Error ? err.message : err)
      }
    }
  }
  return sent
}
