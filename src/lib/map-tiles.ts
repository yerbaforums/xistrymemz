// Centralized map tile URLs. CARTO's dark basemaps require a free API key.
// Key lives in NEXT_PUBLIC_CARTO_KEY — tile URLs are built client-side, so
// a server-only var can't reach them. Restrict the key by HTTP referrer
// in the CARTO dashboard (production hostnames only).
const CARTO_KEY = process.env.NEXT_PUBLIC_CARTO_KEY || ''

export const OSM_TILE_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'

// CARTO only authorizes the key for allow-listed referrers. Preview hosts and
// localhost would otherwise render gray tiles, so fall back to OSM there.
function cartoHostAllowed(): boolean {
  if (typeof window === 'undefined') return true
  const host = window.location.hostname
  return host === 'xistrymemz.xyz' || host === 'www.xistrymemz.xyz'
}

/**
 * Build the CARTO dark basemap tile URL. Uses the `{s}` subdomain form so the
 * request matches the `*.basemaps.cartocdn.com` CSP rule; the apex host does
 * not match a wildcard. Falls back to OSM when no key is configured or when
 * the current host is not allow-listed in CARTO.
 */
export function cartoDarkTileUrl(): string {
  if (!CARTO_KEY || !cartoHostAllowed()) return OSM_TILE_URL
  return `https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png?key=${CARTO_KEY}`
}
