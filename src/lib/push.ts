import { setVapidDetails, sendNotification } from 'web-push'
import { prisma } from '@/lib/prisma'

let configured = false
let warnedMalformed = false

/** Decoded length of a base64url string, or -1 when it cannot be decoded. */
function base64UrlByteLength(value: string): number {
  try {
    return Buffer.from(value, 'base64url').length
  } catch {
    return -1
  }
}

/**
 * VAPID keys are fixed-size: public = 65-byte uncompressed P-256 point
 * (87 base64url chars), private = 32-byte scalar (43 chars). A truncated
 * copy/paste in the dashboard otherwise reports "configured" while every
 * browser subscribe fails — validate shape here so status stays honest.
 */
export function isValidVapidPublicKey(value: string | null | undefined): boolean {
  return typeof value === 'string' && value.length > 0 && base64UrlByteLength(value) === 65
}

export function isValidVapidPrivateKey(value: string | null | undefined): boolean {
  return typeof value === 'string' && value.length > 0 && base64UrlByteLength(value) === 32
}

export function getVapidPublicKey(): string | null {
  const raw =
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ||
    process.env.VAPID_PUBLIC_KEY ||
    null
  if (!raw) return null
  if (!isValidVapidPublicKey(raw)) {
    if (!warnedMalformed) {
      warnedMalformed = true
      console.warn(`[push] VAPID public key malformed (length ${raw.length}, expected 87-char base64url from a 65-byte key) — check the Vercel env value for truncation`)
    }
    return null
  }
  return raw
}

export function isPushConfigured(): boolean {
  return Boolean(
    getVapidPublicKey() &&
    isValidVapidPrivateKey(process.env.VAPID_PRIVATE_KEY),
  )
}

function ensureConfigured(): boolean {
  if (configured) return true
  const publicKey = getVapidPublicKey()
  const privateKey = process.env.VAPID_PRIVATE_KEY
  if (!publicKey || !isValidVapidPrivateKey(privateKey)) return false
  try {
    setVapidDetails(
      process.env.VAPID_SUBJECT || 'mailto:noreply@xistrymemz.xyz',
      publicKey,
      privateKey as string,
    )
  } catch (err) {
    console.warn('[push] setVapidDetails failed:', err instanceof Error ? err.message : err)
    return false
  }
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
