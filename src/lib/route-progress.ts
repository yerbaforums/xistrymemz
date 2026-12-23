// Pure route-progress math for in-app navigation: snap a GPS fix to the
// route polyline, map progress onto OSRM step boundaries, and measure
// deviation/arrival. No DOM or Leaflet dependencies — unit-testable.

import type { LatLng, RouteStep } from './routing'

export interface SnappedPoint {
  lat: number
  lng: number
  /** Distance along the polyline from the route start, in meters. */
  alongMeters: number
  /** Perpendicular distance from the polyline, in meters. */
  deviationMeters: number
  segmentIndex: number
}

export interface StepRange {
  index: number
  step: RouteStep
  startMeters: number
  endMeters: number
}

export interface RouteProgress {
  /** Index into the steps array for the step currently being traveled. */
  currentStepIndex: number
  progressMeters: number
  deviationMeters: number
  /** Meters remaining until the current step completes. */
  remainingToNextStepMeters: number
  nextInstruction: string
  isArrived: boolean
}

const METERS_PER_DEG_LAT = 110540
const METERS_PER_DEG_LNG_AT_EQUATOR = 111320

function toXY(lat: number, lng: number, refLatRad: number): [number, number] {
  return [lng * METERS_PER_DEG_LNG_AT_EQUATOR * Math.cos(refLatRad), lat * METERS_PER_DEG_LAT]
}

/** Equirectangular distance between two [lat, lng] points, in meters. */
export function segmentLengthMeters(a: [number, number], b: [number, number]): number {
  const ref = ((a[0] + b[0]) / 2) * (Math.PI / 180)
  const [ax, ay] = toXY(a[0], a[1], ref)
  const [bx, by] = toXY(b[0], b[1], ref)
  return Math.hypot(bx - ax, by - ay)
}

export function polylineLengthMeters(coords: [number, number][]): number {
  let total = 0
  for (let i = 1; i < coords.length; i++) total += segmentLengthMeters(coords[i - 1], coords[i])
  return total
}

/** Haversine distance between two lat/lng points, in meters. */
export function distanceMetersBetween(a: LatLng, b: LatLng): number {
  const R = 6371000
  const dLat = ((b.lat - a.lat) * Math.PI) / 180
  const dLng = ((b.lng - a.lng) * Math.PI) / 180
  const la1 = (a.lat * Math.PI) / 180
  const la2 = (b.lat * Math.PI) / 180
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** Project a position onto the nearest polyline segment. */
export function snapToRoute(coords: [number, number][], pos: LatLng): SnappedPoint {
  if (coords.length === 0) {
    return { lat: pos.lat, lng: pos.lng, alongMeters: 0, deviationMeters: Infinity, segmentIndex: 0 }
  }
  if (coords.length === 1) {
    return {
      lat: coords[0][0],
      lng: coords[0][1],
      alongMeters: 0,
      deviationMeters: distanceMetersBetween(pos, { lat: coords[0][0], lng: coords[0][1] }),
      segmentIndex: 0,
    }
  }
  const refLatRad = (pos.lat * Math.PI) / 180
  const [px, py] = toXY(pos.lat, pos.lng, refLatRad)
  let best: SnappedPoint | null = null
  let along = 0
  for (let i = 0; i < coords.length - 1; i++) {
    const [ax, ay] = toXY(coords[i][0], coords[i][1], refLatRad)
    const [bx, by] = toXY(coords[i + 1][0], coords[i + 1][1], refLatRad)
    const dx = bx - ax
    const dy = by - ay
    const segLenSq = dx * dx + dy * dy
    const t = segLenSq > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / segLenSq)) : 0
    const sx = ax + dx * t
    const sy = ay + dy * t
    const deviation = Math.hypot(px - sx, py - sy)
    const segLen = Math.sqrt(segLenSq)
    if (!best || deviation < best.deviationMeters) {
      best = {
        lat: coords[i][0] + (coords[i + 1][0] - coords[i][0]) * t,
        lng: coords[i][1] + (coords[i + 1][1] - coords[i][1]) * t,
        alongMeters: along + segLen * t,
        deviationMeters: deviation,
        segmentIndex: i,
      }
    }
    along += segLen
  }
  // best is always set when coords.length >= 2
  return best as SnappedPoint
}

/**
 * Map OSRM steps onto polyline distances. OSRM step distances can sum to
 * slightly more/less than the simplified overview polyline length, so
 * boundaries are scaled to the polyline length.
 */
export function buildStepRanges(steps: RouteStep[], routeLengthMeters: number): StepRange[] {
  if (steps.length === 0) return []
  const totalStepMeters = steps.reduce((sum, s) => sum + Math.max(0, s.distanceMeters), 0)
  const scale = totalStepMeters > 0 ? routeLengthMeters / totalStepMeters : 0
  const ranges: StepRange[] = []
  let cursor = 0
  steps.forEach((step, index) => {
    const span = Math.max(0, step.distanceMeters) * scale
    const isLast = index === steps.length - 1
    ranges.push({
      index,
      step,
      startMeters: cursor,
      endMeters: isLast ? routeLengthMeters : cursor + span,
    })
    cursor += span
  })
  return ranges
}

export function getRouteProgress(
  coords: [number, number][],
  steps: RouteStep[],
  pos: LatLng,
  destination?: LatLng,
): RouteProgress {
  const snapped = snapToRoute(coords, pos)
  const routeLength = polylineLengthMeters(coords)
  const ranges = buildStepRanges(steps, routeLength)
  const current = ranges.find((r) => snapped.alongMeters < r.endMeters) ?? ranges[ranges.length - 1]
  const toDestination = destination ? distanceMetersBetween(pos, destination) : Infinity
  const isArrived = destination ? toDestination <= 50 : routeLength - snapped.alongMeters <= 25
  return {
    currentStepIndex: current ? current.index : 0,
    progressMeters: snapped.alongMeters,
    deviationMeters: snapped.deviationMeters,
    remainingToNextStepMeters: current ? Math.max(0, current.endMeters - snapped.alongMeters) : 0,
    nextInstruction: current?.step.instruction ?? 'Continue',
    isArrived,
  }
}
