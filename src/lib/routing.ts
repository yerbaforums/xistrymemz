// Directions helpers: native-app deep links (always available, no key) and
// in-app route previews via OSRM (free public servers; override the base URL
// with NEXT_PUBLIC_ROUTING_API_URL when self-hosting a router).

export type TravelMode = 'driving' | 'walking' | 'cycling'

export interface LatLng {
  lat: number
  lng: number
}

export interface RouteStep {
  instruction: string
  distanceMeters: number
}

export interface RouteResult {
  coords: [number, number][]
  distanceMeters: number
  durationSeconds: number
  steps: RouteStep[]
  mode: TravelMode
}

const BASES: Record<TravelMode, string> = {
  driving: 'https://router.project-osrm.org',
  walking: 'https://routing.openstreetmap.de/routed-foot',
  cycling: 'https://routing.openstreetmap.de/routed-bike',
}

function baseFor(mode: TravelMode): string {
  const override = process.env.NEXT_PUBLIC_ROUTING_API_URL
  if (override) return override.replace(/\/+$/, '')
  return BASES[mode]
}

export function formatDistance(meters: number): string {
  if (!Number.isFinite(meters) || meters < 0) return ''
  if (meters < 1000) return `${Math.round(meters)} m`
  return `${(meters / 1000).toFixed(1)} km`
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return ''
  const mins = Math.round(seconds / 60)
  if (mins < 60) return `${mins} min`
  const h = Math.floor(mins / 60)
  const m = mins % 60
  return m ? `${h}h ${m}m` : `${h}h`
}

interface OsrmManeuver {
  type?: string
  modifier?: string
}

interface OsrmStep {
  maneuver?: OsrmManeuver
  name?: string
  distance?: number
}

interface OsrmRoute {
  distance?: number
  duration?: number
  geometry?: { coordinates?: unknown }
  legs?: Array<{ steps?: OsrmStep[] }>
}

function instructionFor(maneuver: OsrmManeuver | undefined, roadName: string | undefined): string {
  const road = roadName && roadName !== ' ' ? ` onto ${roadName}` : ''
  const type = maneuver?.type || 'continue'
  const modifier = maneuver?.modifier || ''
  if (type === 'arrive') return 'Arrive at your destination'
  if (type === 'depart') return roadName ? `Head out on ${roadName}` : 'Head out'
  if (type === 'new name' || (type === 'continue' && !modifier)) {
    return roadName ? `Continue on ${roadName}` : 'Continue straight'
  }
  if (modifier.includes('left')) return `Turn left${road}`
  if (modifier.includes('right')) return `Turn right${road}`
  if (modifier.includes('uturn')) return 'Make a U-turn'
  if (type === 'roundabout' || type === 'rotary') return `Take the roundabout${road}`
  if (modifier.includes('slight left')) return `Bear left${road}`
  if (modifier.includes('slight right')) return `Bear right${road}`
  return roadName ? `Continue on ${roadName}` : 'Continue'
}

function isCoordPair(value: unknown): value is [number, number] {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    typeof value[0] === 'number' &&
    typeof value[1] === 'number' &&
    Number.isFinite(value[0]) &&
    Number.isFinite(value[1])
  )
}

export async function fetchRoute(origin: LatLng, destination: LatLng, mode: TravelMode): Promise<RouteResult> {
  const coordsParam = `${origin.lng},${origin.lat};${destination.lng},${destination.lat}`
  const url = `${baseFor(mode)}/route/v1/driving/${coordsParam}?overview=full&geometries=geojson&steps=true`
  let res: Response
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(15000) })
  } catch {
    throw new Error('Could not fetch the route. Check your connection and try again.')
  }
  if (!res.ok) throw new Error('No route found for that trip.')
  const data = (await res.json().catch(() => null)) as { routes?: OsrmRoute[] } | null
  const route = data?.routes?.[0]
  const rawCoords = route?.geometry?.coordinates
  if (!route || !Array.isArray(rawCoords) || rawCoords.length < 2 || !rawCoords.every(isCoordPair)) {
    throw new Error('No route found for that trip.')
  }
  const coords = rawCoords.map((c) => [c[1], c[0]] as [number, number])
  const steps: RouteStep[] = (route.legs?.[0]?.steps ?? []).map((step) => ({
    instruction: instructionFor(step.maneuver, step.name),
    distanceMeters: typeof step.distance === 'number' ? step.distance : 0,
  }))
  return {
    coords,
    distanceMeters: typeof route.distance === 'number' ? route.distance : 0,
    durationSeconds: typeof route.duration === 'number' ? route.duration : 0,
    steps,
    mode,
  }
}

const GOOGLE_MODES: Record<TravelMode, string> = { driving: 'driving', walking: 'walking', cycling: 'bicycling' }
const APPLE_MODES: Record<TravelMode, string> = { driving: 'd', walking: 'w', cycling: 'r' }

export function googleMapsDirectionsUrl(destination: LatLng, opts?: { origin?: LatLng | null; mode?: TravelMode }): string {
  const params = new URLSearchParams({
    api: '1',
    destination: `${destination.lat},${destination.lng}`,
    travelmode: GOOGLE_MODES[opts?.mode ?? 'driving'],
  })
  if (opts?.origin) params.set('origin', `${opts.origin.lat},${opts.origin.lng}`)
  return `https://www.google.com/maps/dir/?${params.toString()}`
}

export function appleMapsDirectionsUrl(destination: LatLng, mode: TravelMode = 'driving'): string {
  return `https://maps.apple.com/?daddr=${destination.lat},${destination.lng}&dirflg=${APPLE_MODES[mode]}`
}

/** Best native directions link for this device (Apple Maps on iOS, Google elsewhere). */
export function directionsUrl(destination: LatLng, opts?: { origin?: LatLng | null; mode?: TravelMode }): string {
  const mode = opts?.mode ?? 'driving'
  if (typeof navigator !== 'undefined' && /iphone|ipad|ipod/i.test(navigator.userAgent)) {
    return appleMapsDirectionsUrl(destination, mode)
  }
  return googleMapsDirectionsUrl(destination, opts)
}
