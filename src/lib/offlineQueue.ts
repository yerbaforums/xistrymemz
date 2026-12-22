'use client'

/**
 * Local-first outbox (IndexedDB, no dependencies).
 *
 * Mutating requests that fail while offline are queued here and replayed
 * when connectivity returns or the service worker fires background sync
 * (`xistry-offline-queue`). Deliberately tiny: it stores method/url/body
 * for JSON posts made through `queuedFetch`. Wiring individual composer
 * surfaces onto `queuedFetch` is incremental — the queue, replay, and
 * sync registration are the shared foundation.
 */

export interface QueuedRequest {
  id: string
  url: string
  method: string
  body: string | null
  /** Owning user when known — another signed-in user never replays it. */
  userId?: string | null
  queuedAt: number
  /** Epoch ms after which the entry is dropped unsent (72h). */
  expiresAt?: number
}

const DB_NAME = 'xistry-offline'
const STORE = 'outbox'
const SYNC_TAG = 'xistry-offline-queue'
const TTL_MS = 72 * 60 * 60 * 1000

function isExpired(item: QueuedRequest): boolean {
  return typeof item.expiresAt === 'number' && item.expiresAt <= Date.now()
}

/** Delete the whole outbox database (sign-out / account switch on a shared device). */
export function clearOfflineQueue(): Promise<void> {
  return new Promise((resolve) => {
    const req = indexedDB.deleteDatabase(DB_NAME)
    req.onsuccess = () => resolve()
    req.onerror = () => resolve()
    req.onblocked = () => resolve()
  })
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' })
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function withStore<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode)
    const req = fn(tx.objectStore(STORE))
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
    tx.oncomplete = () => db.close()
  })
}

export async function enqueueRequest(
  item: Omit<QueuedRequest, 'id' | 'queuedAt' | 'expiresAt'>,
): Promise<void> {
  const queuedAt = Date.now()
  await withStore('readwrite', (store) =>
    store.put({
      ...item,
      id: `${queuedAt}-${Math.random().toString(36).slice(2, 8)}`,
      queuedAt,
      expiresAt: queuedAt + TTL_MS,
    }),
  )
  try {
    const reg = await navigator.serviceWorker.ready
    const sync = (reg as unknown as { sync?: { register: (tag: string) => Promise<void> } }).sync
    if (sync) await sync.register(SYNC_TAG)
  } catch { /* replay also happens on next 'online' event */ }
}

export async function listQueuedRequests(): Promise<QueuedRequest[]> {
  const all = await withStore<QueuedRequest[]>('readonly', (store) =>
    store.getAll() as IDBRequest<QueuedRequest[]>,
  )
  const expired = all.filter(isExpired)
  if (expired.length > 0) {
    const db = await openDb()
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE, 'readwrite')
      const store = tx.objectStore(STORE)
      expired.forEach((item) => store.delete(item.id))
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
    })
    db.close()
  }
  return all.filter((item) => !isExpired(item))
}

export async function flushOfflineQueue(
  userId?: string | null,
): Promise<{ sent: number; remaining: number }> {
  const queued = (await listQueuedRequests().catch(() => [] as QueuedRequest[]))
    .sort((a, b) => a.queuedAt - b.queuedAt)
  // When caller knows the signed-in user, only replay their (or unscoped) items.
  const items = userId
    ? queued.filter((item) => !item.userId || item.userId === userId)
    : queued
  let sent = 0
  for (const item of items) {
    try {
      const res = await fetch(item.url, {
        method: item.method,
        headers: { 'Content-Type': 'application/json' },
        body: item.body ?? undefined,
        credentials: 'same-origin',
      })
      if (!res.ok) break // stop at first failure to preserve order
      await withStore('readwrite', (store) => store.delete(item.id))
      sent++
    } catch {
      break
    }
  }
  return { sent, remaining: queued.length - sent }
}

/** fetch wrapper: queues JSON mutations when the network is unavailable. */
export async function queuedFetch(
  input: string,
  init: RequestInit,
  options?: { userId?: string | null },
): Promise<Response> {
  try {
    return await fetch(input, init)
  } catch (err) {
    const method = (init.method || 'GET').toUpperCase()
    if (['POST', 'PUT', 'PATCH'].includes(method) && typeof init.body === 'string') {
      await enqueueRequest({ url: input, method, body: init.body, userId: options?.userId ?? null }).catch(() => {})
    }
    throw err
  }
}
