/* XistrYmemZ Service Worker — network-first data, cache-first static, offline shell. */
const CACHE_VERSION = 'xistry-v3';
const STATIC_CACHE = CACHE_VERSION + '-static';
const PAGE_CACHE = CACHE_VERSION + '-pages';
const IMAGE_CACHE = CACHE_VERSION + '-images';

const PRECACHE_URLS = ['/', '/manifest.json', '/icons/icon-192.png', '/icons/icon-512.png', '/icons/icon-512-maskable.png', '/icons/apple-touch-icon.png'];

self.addEventListener('install', (event) => {
  self.skipWaiting();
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

  // Navigations: network-first with the home page as offline shell.
  if (request.mode === 'navigate' || request.headers.get('accept')?.includes('text/html')) {
    event.respondWith(networkFirst(request, '/'));
  }
});