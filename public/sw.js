/* XistrYmemZ Service Worker — network-first data, cache-first static, offline shell, Web Push, background sync. */
const CACHE_VERSION = 'xistry-v7';
const STATIC_CACHE = CACHE_VERSION + '-static';
const PAGE_CACHE = CACHE_VERSION + '-pages';
const IMAGE_CACHE = CACHE_VERSION + '-images';

const PRECACHE_URLS = ['/', '/manifest.json', '/icons/icon-192.png', '/icons/icon-512.png', '/icons/icon-512-maskable.png', '/icons/apple-touch-icon.png'];

self.addEventListener('install', (event) => {
  // No skipWaiting here: updates wait until the user accepts the in-app
  // "Update available" prompt (SKIP_WAITING message handling below).
  event.waitUntil(
    caches.open(STATIC_CACHE).then((cache) => cache.addAll(PRECACHE_URLS)).catch(() => {})
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => !k.startsWith(CACHE_VERSION)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

async function cachePut(req, res, cacheName) {
  try {
    if (res && res.ok) {
      const cache = await caches.open(cacheName);
      await cache.put(req, res.clone());
      await trimCache(cacheName);
    }
  } catch {}
  return res;
}

// Bound cache growth (devices with small storage); oldest entries go first.
const MAX_ENTRIES = {
  [STATIC_CACHE]: 120,
  [PAGE_CACHE]: 30,
  [IMAGE_CACHE]: 150,
};

async function trimCache(cacheName) {
  try {
    const max = MAX_ENTRIES[cacheName] || 100;
    const cache = await caches.open(cacheName);
    const keys = await cache.keys();
    if (keys.length > max) {
      await Promise.all(
        keys.slice(0, keys.length - max).map((k) => cache.delete(k))
      );
    }
  } catch {}
}

// Network first: fresh when online, cached fallback when offline.
async function networkFirst(req, fallbackUrl) {
  try {
    const res = await fetch(req);
    if (res && res.ok) await cachePut(req, res, PAGE_CACHE);
    return res;
  } catch (err) {
    const cached = await caches.match(req);
    if (cached) return cached;
    if (fallbackUrl) {
      const fallback = await caches.match(fallbackUrl);
      if (fallback) return fallback;
    }
    throw err;
  }
}

// Stale-while-revalidate: serve cache instantly, refresh in background.
async function staleWhileRevalidate(req, cacheName) {
  const cached = await caches.match(req);
  const network = fetch(req)
    .then((res) => cachePut(req, res, cacheName))
    .catch(() => null);
  return cached || network;
}

// Web Push: payload is JSON {title, body, url, tag} sent by src/lib/push.ts.
self.addEventListener('push', (event) => {
  let payload = { title: 'XistrYmemZ', body: 'You have a new notification.', url: '/notifications', tag: 'general' };
  try {
    if (event.data) payload = { ...payload, ...event.data.json() };
  } catch {}
  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      tag: payload.tag,
      data: { url: payload.url || '/notifications' },
    }),
  );
});

// Only ever navigate to same-origin paths from a notification payload —
// never trust an absolute/external URL embedded in push data.
function safeSameOriginPath(raw) {
  try {
    const url = new URL(raw || '/notifications', self.location.origin);
    if (url.origin !== self.location.origin) return '/notifications';
    return url.pathname + url.search + url.hash;
  } catch {
    return '/notifications';
  }
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = safeSameOriginPath(event.notification.data && event.notification.data.url);
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ('focus' in client) {
          client.navigate(target).catch(() => {});
          return client.focus();
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(target);
    }),
  );
});

// Background sync: wake open clients to flush the IndexedDB offline queue
// (see src/lib/offlineQueue.ts). The worker cannot run page code, so it
// broadcasts and the client replays queued requests.
self.addEventListener('sync', (event) => {
  if (event.tag !== 'xistry-offline-queue') return;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      clients.forEach((client) => client.postMessage({ type: 'FLUSH_OFFLINE_QUEUE' }));
    }),
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

const LOCALES = ['en', 'es', 'fr', 'pt', 'it', 'ru', 'ar', 'de', 'hi', 'ja', 'zh', 'ko', 'nl', 'pl', 'sv', 'tr'];
const PROTECTED_PREFIXES = [
  '/dashboard', '/onboarding', '/settings', '/profile/edit', '/profile/settings',
  '/orders', '/checkout', '/connections', '/courier', '/products/new', '/groups/new',
  '/events/new', '/projects/new', '/requests/new', '/shop/setup', '/school/setup',
  '/notifications', '/admin',
];
const PROTECTED_EXACT = ['/profile', '/community'];

function isProtectedNavigation(pathname) {
  let path = pathname;
  for (const loc of LOCALES) {
    if (path === '/' + loc || path.startsWith('/' + loc + '/')) {
      path = path.slice(loc.length + 1) || '/';
      break;
    }
  }
  if (PROTECTED_EXACT.includes(path)) return true;
  return PROTECTED_PREFIXES.some((p) => path === p || path.startsWith(p + '/'));
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Only GET requests are cached; everything else hits the network.
  if (request.method !== 'GET') return;

  // Cross-origin requests (map tiles, IPFS gateways, OAuth avatars) are left
  // to the browser. Proxying them through the worker made every third-party
  // image subject to the worker's CSP `connect-src`; the map tiles failed
  // with ERR_FAILED whenever the host wasn't explicitly listed.
  if (url.origin !== self.location.origin) return;

  // API calls: never cache — always fresh.
  if (url.pathname.startsWith('/api/')) return;

  // Next.js build assets: cache-first.
  if (url.pathname.startsWith('/_next/')) {
    event.respondWith(staleWhileRevalidate(request, STATIC_CACHE));
    return;
  }

  // Static assets.
  if (request.destination === 'font' || request.destination === 'image' || request.destination === 'script' || request.destination === 'style') {
    event.respondWith(staleWhileRevalidate(request, STATIC_CACHE));
    return;
  }

  // Navigations are NETWORK-ONLY since v6: caching HTML strands installed
  // apps on the previous deployment's chunks after a deploy (client-side
  // navigation then throws into the error boundary). Offline, fall back to
  // the precached home shell only. (v5 already excluded protected pages;
  // v6 drops page caching entirely for deploy safety.)
  if (request.mode === 'navigate' || request.headers.get('accept')?.includes('text/html')) {
    event.respondWith(
      fetch(request).catch(async () => {
        const cached = (await caches.match(request)) || (await caches.match('/'));
        if (cached) return cached;
        throw new Error('Offline and no cached shell');
      }),
    );
  }
});