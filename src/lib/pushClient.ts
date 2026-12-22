'use client'

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const rawData = window.atob(base64)
  const outputArray = new Uint8Array(new ArrayBuffer(rawData.length))
  for (let i = 0; i < rawData.length; ++i) outputArray[i] = rawData.charCodeAt(i)
  return outputArray
}

/** VAPID public keys are 65 bytes (87 base64url chars) — anything else is a truncated/misconfigured server value. */
export function isValidVapidPublicKey(value: string | null | undefined): value is string {
  if (!value) return false
  try {
    return urlBase64ToUint8Array(value).length === 65
  } catch {
    return false
  }
}

export function isPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  )
}

async function fetchVapidPublicKey(): Promise<string | null> {
  const fromEnv = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY
  if (fromEnv) return fromEnv
  try {
    const res = await fetch('/api/push/subscribe')
    if (!res.ok) return null
    const json = (await res.json()) as { data?: { publicKey?: string | null; configured?: boolean } }
    return json.data?.configured ? (json.data.publicKey ?? null) : null
  } catch {
    return null
  }
}

/** Request permission and subscribe this device. Returns the endpoint on success. */
export async function subscribeToPush(): Promise<string> {
  if (!isPushSupported()) throw new Error('Push is not supported on this device')
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') throw new Error('Notification permission denied')

  const publicKey = await fetchVapidPublicKey()
  if (!isValidVapidPublicKey(publicKey)) {
    throw new Error('Push is not configured correctly on the server (invalid VAPID public key)')
  }

  const registration = await navigator.serviceWorker.ready
  const existing = await registration.pushManager.getSubscription()
  const subscription =
    existing ??
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey),
    }))

  const json = subscription.toJSON()
  if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
    throw new Error('Invalid push subscription')
  }
  const res = await fetch('/api/push/subscribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      endpoint: json.endpoint,
      keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
      userAgent: navigator.userAgent,
    }),
  })
  if (!res.ok) throw new Error('Failed to save push subscription')
  return json.endpoint
}

export async function unsubscribeFromPush(): Promise<void> {
  if (!isPushSupported()) return
  const registration = await navigator.serviceWorker.ready
  const subscription = await registration.pushManager.getSubscription()
  if (!subscription) return
  const endpoint = subscription.endpoint
  await subscription.unsubscribe().catch(() => {})
  await fetch('/api/push/subscribe', {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ endpoint }),
  }).catch(() => {})
}
