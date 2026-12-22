import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { getToken } from 'next-auth/jwt'

const LOCALES = ['en', 'es', 'fr', 'pt', 'it', 'ru', 'ar', 'de', 'hi', 'ja', 'zh', 'ko', 'nl', 'pl', 'sv', 'tr']
const DEFAULT_LOCALE = 'en'

// Pages that require authentication. Each is also guarded client-side or via
// getServerSession; the middleware guard just makes the redirect server-side
// (proper 307 + callbackUrl, no content flash, honest signals for crawlers).
const PROTECTED_PREFIXES = [
  '/dashboard',
  '/onboarding',
  '/settings',
  '/profile/edit',
  '/profile/settings',
  '/orders',
  '/checkout',
  '/connections',
  '/courier',
  '/products/new',
  '/groups/new',
  '/events/new',
  '/projects/new',
  '/requests/new',
  '/shop/setup',
  '/school/setup',
  '/notifications',
  '/admin',
]

// Exact paths that require auth but whose sub-paths stay public
// (e.g. /community is a private members hub; /community/forum is public).
const PROTECTED_EXACT = [
  '/profile',
  '/community',
]

function stripLocalePrefix(path: string): { locale: string | null; stripped: string } {
  const prefix = LOCALES.find(l => path === `/${l}` || path.startsWith(`/${l}/`))
  if (!prefix) return { locale: null, stripped: path }
  return { locale: prefix, stripped: path.slice(prefix.length + 1) || '/' }
}

function isProtectedPath(path: string): boolean {
  if (PROTECTED_EXACT.includes(path)) return true
  return PROTECTED_PREFIXES.some(p => path === p || path.startsWith(`${p}/`))
}

const ALLOWED_ORIGIN = process.env.NEXTAUTH_URL || 'http://localhost:3000'

function getOrigin(url: string): string | null {
  try { return new URL(url).origin }
  catch { return null }
}

function isSameOrigin(request: NextRequest): boolean {
  if (['GET', 'HEAD', 'OPTIONS'].includes(request.method)) return true
  const origin = request.headers.get('origin')
  const referer = request.headers.get('referer')
  const source = origin || referer || ''
  if (!source) return true
  const sourceOrigin = getOrigin(source)
  const allowedOrigin = getOrigin(ALLOWED_ORIGIN)
  if (!sourceOrigin || !allowedOrigin) return false
  return sourceOrigin === allowedOrigin
}

const CSRF_EXEMPT_PATHS = ['/api/auth/', '/api/fediverse/', '/api/.well-known/']

interface RateLimitEntry { count: number; resetTime: number }
const MAX_STORE_SIZE = 10000
const CLEANUP_INTERVAL = 5 * 60 * 1000

declare global {
  var rateLimitMemoryStore: Map<string, RateLimitEntry> | undefined
  var rateLimitLastCleanup: number | undefined
}

if (!global.rateLimitMemoryStore) global.rateLimitMemoryStore = new Map()
if (!global.rateLimitLastCleanup) global.rateLimitLastCleanup = Date.now()

function cleanOldEntries(): void {
  const now = Date.now()
  if (now - (global.rateLimitLastCleanup ?? 0) < CLEANUP_INTERVAL) return
  global.rateLimitLastCleanup = now
  const store = global.rateLimitMemoryStore
  if (!store) return
  const keysToDelete: string[] = []
  store.forEach((entry, key) => { if (entry.resetTime < now) keysToDelete.push(key) })
  keysToDelete.forEach(key => store.delete(key))
}

function evictOldest(store: Map<string, RateLimitEntry>): void {
  if (store.size < MAX_STORE_SIZE) return
  let oldestKey: string | null = null
  let oldestTime = Infinity
  store.forEach((entry, key) => {
    if (entry.resetTime < oldestTime) { oldestKey = key; oldestTime = entry.resetTime }
  })
  if (oldestKey) store.delete(oldestKey)
}

function rateLimit(interval: number, maxRequests: number) {
  return async (token: string) => {
    const now = Date.now()
    const key = `ratelimit_${token}`
    cleanOldEntries()
    const store = global.rateLimitMemoryStore
    if (!store) return { success: true, remaining: maxRequests, reset: now + interval, total: maxRequests }
    evictOldest(store)
    let entry = store.get(key)
    if (!entry || entry.resetTime < now) {
      entry = { count: 0, resetTime: now + interval }
      store.set(key, entry)
    }
    entry.count++
    const remaining = Math.max(0, maxRequests - entry.count)
    const reset = entry.resetTime
    if (entry.count > maxRequests) return { success: false, remaining: 0, reset, total: maxRequests }
    return { success: true, remaining, reset, total: maxRequests }
  }
}

function getClientIP(request: NextRequest): string {
  const forwarded = request.headers.get('x-forwarded-for')
  return forwarded ? forwarded.split(',')[0].trim() : '127.0.0.1'
}

const RATE_LIMIT_CONFIGS = {
  // Per-IP auth budget. Raised from 10/min after it locked out legitimate
  // sign-ins behind shared IPs (household NAT, adb reverse, mobile retries —
  // credentials callback 429 surfaced as a generic login failure). Primary
  // brute-force defence is now the per-email failed-attempt lockout in
  // src/lib/auth.ts authorize(); this IP bucket is the coarse backstop.
  auth: { interval: 60 * 1000, maxRequests: 30 },
  register: { interval: 60 * 1000, maxRequests: 30 },
  search: { interval: 60 * 1000, maxRequests: 30 },
  write: { interval: 60 * 1000, maxRequests: 60 },
  read: { interval: 60 * 1000, maxRequests: 120 },
} as const

type RouteType = keyof typeof RATE_LIMIT_CONFIGS

function getRouteType(path: string, method: string): RouteType | null {
  // Credential-sensitive endpoints share the tight per-IP auth budget.
  // NextAuth's routine GET endpoints (csrf/session/providers) are
  // deliberately excluded — they fire on every page load and must never
  // count against auth. (The old check matched the literal route filename
  // '/api/auth/[...nextauth]', which never appears in a request path, so
  // sign-in callbacks silently fell into the loose write bucket instead.)
  // Registration gets its own generous budget: one clean signup costs ~2 auth
  // hits (register + callback), so the shared IP bucket locked out
  // double-submitters and shared-IP users. Per-email lockout in authorize()
  // carries the credential-stuffing protection.
  if (path === '/api/auth/register' && method === 'POST') return 'register'
  if (path.includes('/api/auth/login') || path.includes('/api/auth/register') ||
      path.includes('/api/auth/forgot-password') || path.includes('/api/auth/reset-password') ||
      path.includes('/api/auth/signin') || path.includes('/api/auth/callback')) return 'auth'
  if (path.startsWith('/api/search')) return 'search'
  if (path.startsWith('/api/')) {
    return (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) ? 'write' : 'read'
  }
  return null
}

function detectLocale(request: NextRequest): string {
  const pathLocale = LOCALES.find(l => request.nextUrl.pathname.startsWith(`/${l}/`) || request.nextUrl.pathname === `/${l}`)
  if (pathLocale) return pathLocale

  const acceptLang = request.headers.get('accept-language') || ''
  for (const part of acceptLang.split(',')) {
    const lang = part.split(';')[0].trim().split('-')[0].toLowerCase()
    if (LOCALES.includes(lang)) return lang
  }
  return DEFAULT_LOCALE
}

export const config = {
  matcher: [
    '/((?!api|_next|_vercel|.*\\..*).*)',
    '/api/:path*',
  ],
}

export default async function middleware(request: NextRequest) {
  const path = request.nextUrl.pathname
  const method = request.method

  if (!path.startsWith('/api/')) {
    const { stripped } = stripLocalePrefix(path)

    // Server-side auth guard for private pages (before locale handling).
    if (isProtectedPath(stripped) && !path.startsWith('/auth/')) {
      const token = await getToken({ req: request }).catch(() => null)
      if (!token) {
        const loginUrl = new URL('/auth/login', request.url)
        loginUrl.searchParams.set('callbackUrl', path + request.nextUrl.search)
        return NextResponse.redirect(loginUrl)
      }
    }

    const detected = detectLocale(request)

    // If path starts with a locale prefix, rewrite it away (e.g., /es/about → /about)
    const localePrefix = LOCALES.find(l => path === `/${l}` || path.startsWith(`/${l}/`))
    if (localePrefix) {
      const newPath = path.replace(`/${localePrefix}`, '') || '/'
      const url = new URL(newPath, request.url)
      url.search = request.nextUrl.search
      const rewrite = NextResponse.rewrite(url)
      rewrite.headers.set('x-next-intl-locale', localePrefix)
      return rewrite
    }

    // No locale prefix: set cookie/header for i18n, rewrite only if browser locale differs from default
    const response = NextResponse.next()
    response.headers.set('x-next-intl-locale', detected)

    // Set cookie so server can detect locale on subsequent requests
    response.cookies.set('NEXT_LOCALE', detected, {
      path: '/',
      maxAge: 60 * 60 * 24 * 365, // 1 year
      sameSite: 'lax',
    })

    return response
  }

  // API routes: CSRF check
  if (!CSRF_EXEMPT_PATHS.some(p => path.startsWith(p))) {
    if (!isSameOrigin(request)) {
      return NextResponse.json({ error: 'Forbidden', message: 'Cross-site request rejected' }, { status: 403 })
    }
  }

  // API routes: rate limiting
  const routeType = getRouteType(path, method)
  if (!routeType) return NextResponse.next()

  const clientIP = getClientIP(request)
  const cfg = RATE_LIMIT_CONFIGS[routeType]
  const limiter = rateLimit(cfg.interval, cfg.maxRequests)
  const result = await limiter(clientIP)

  if (!result.success) {
    const retryAfter = Math.ceil((result.reset - Date.now()) / 1000)
    console.warn(`[rate-limit] 429 ${method} ${path} ip=${clientIP} retryAfter=${retryAfter}s`)
    return NextResponse.json(
      { error: 'Too Many Requests', message: 'Rate limit exceeded. Please try again later.' },
      {
        status: 429,
        headers: {
          'Content-Type': 'application/json',
          'Retry-After': String(retryAfter),
          'X-RateLimit-Limit': String(result.total),
          'X-RateLimit-Remaining': '0',
          'X-RateLimit-Reset': String(result.reset),
        },
      }
    )
  }

  const response = NextResponse.next()
  response.headers.set('X-RateLimit-Limit', String(result.total))
  response.headers.set('X-RateLimit-Remaining', String(result.remaining))
  response.headers.set('X-RateLimit-Reset', String(result.reset))
  return response
}
