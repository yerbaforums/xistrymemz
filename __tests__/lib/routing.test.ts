import { parseOsrmRoute, routingServerHost } from '@/lib/routing'
import {
  buildStepRanges,
  getRouteProgress,
  polylineLengthMeters,
  snapToRoute,
} from '@/lib/route-progress'

const straightRoad: [number, number][] = [
  [0, 0],
  [0, 0.01],
  [0, 0.02],
  [0, 0.03],
]

describe('parseOsrmRoute', () => {
  it('flips GeoJSON [lng,lat] to Leaflet [lat,lng] and maps instructions', () => {
    const result = parseOsrmRoute(
      {
        code: 'Ok',
        routes: [
          {
            distance: 3218,
            duration: 240,
            geometry: { coordinates: [[-111.76, 34.87], [-111.66, 34.9]] },
            legs: [
              {
                steps: [
                  { maneuver: { type: 'depart', modifier: 'left' }, name: 'Main St', distance: 100 },
                  { maneuver: { type: 'turn', modifier: 'right' }, name: 'Oak Ave', distance: 3118 },
                  { maneuver: { type: 'arrive' }, name: '', distance: 0 },
                ],
              },
            ],
          },
        ],
      },
      'walking',
    )
    expect(result.coords).toEqual([[34.87, -111.76], [34.9, -111.66]])
    expect(result.distanceMeters).toBe(3218)
    expect(result.durationSeconds).toBe(240)
    expect(result.mode).toBe('walking')
    expect(result.steps[0].instruction).toBe('Head out on Main St')
    expect(result.steps[1].instruction).toBe('Turn right onto Oak Ave')
    expect(result.steps[2].instruction).toBe('Arrive at your destination')
  })

  it('throws on malformed/empty responses', () => {
    expect(() => parseOsrmRoute(null, 'driving')).toThrow('No route found')
    expect(() => parseOsrmRoute({ routes: [] }, 'driving')).toThrow('No route found')
    expect(() => parseOsrmRoute({ routes: [{ geometry: { coordinates: [[1]] } }] }, 'driving')).toThrow('No route found')
    expect(() => parseOsrmRoute({ routes: [{ geometry: { coordinates: [['a', 'b'], [1, 2]] } }] }, 'driving')).toThrow('No route found')
  })

  it('reports the configured routing host', () => {
    expect(routingServerHost('driving')).toBe('router.project-osrm.org')
    expect(routingServerHost('walking')).toContain('routing.openstreetmap.de')
    expect(routingServerHost('cycling')).toContain('routing.openstreetmap.de')
  })
})

describe('route progress', () => {
  it('measures polyline length in meters', () => {
    // 0.03 degrees of longitude at the equator ≈ 3339 m
    expect(polylineLengthMeters(straightRoad)).toBeGreaterThan(3200)
    expect(polylineLengthMeters(straightRoad)).toBeLessThan(3500)
  })

  it('snaps to the nearest segment with sensible along/deviation', () => {
    const mid = snapToRoute(straightRoad, { lat: 0.0005, lng: 0.015 })
    expect(mid.alongMeters).toBeGreaterThan(1600)
    expect(mid.alongMeters).toBeLessThan(1750)
    expect(mid.deviationMeters).toBeGreaterThan(40)
    expect(mid.deviationMeters).toBeLessThan(70)
    expect(mid.lat).toBeCloseTo(0, 5)

    const onRoad = snapToRoute(straightRoad, { lat: 0, lng: 0.01 })
    expect(onRoad.deviationMeters).toBeLessThan(1)
    expect(onRoad.alongMeters).toBeGreaterThan(1050)
    expect(onRoad.alongMeters).toBeLessThan(1170)
  })

  it('scales step ranges onto the polyline length', () => {
    const steps = [
      { instruction: 'A', distanceMeters: 100 },
      { instruction: 'B', distanceMeters: 300 },
    ]
    const ranges = buildStepRanges(steps, 800)
    expect(ranges).toHaveLength(2)
    expect(ranges[0].startMeters).toBe(0)
    expect(ranges[0].endMeters).toBeCloseTo(200)
    expect(ranges[1].startMeters).toBeCloseTo(200)
    expect(ranges[1].endMeters).toBe(800)
  })

  it('advances the current step as progress passes boundaries', () => {
    const steps = [
      { instruction: 'Head out', distanceMeters: 1113 },
      { instruction: 'Turn left', distanceMeters: 1113 },
      { instruction: 'Arrive at your destination', distanceMeters: 1113 },
    ]
    const early = getRouteProgress(straightRoad, steps, { lat: 0, lng: 0.005 })
    expect(early.currentStepIndex).toBe(0)
    expect(early.remainingToNextStepMeters).toBeGreaterThan(400)

    const late = getRouteProgress(straightRoad, steps, { lat: 0, lng: 0.025 })
    expect(late.currentStepIndex).toBe(2)
    expect(late.nextInstruction).toBe('Arrive at your destination')
    expect(late.isArrived).toBe(false)
  })

  it('detects arrival near the destination and deviation off-route', () => {
    const steps = [{ instruction: 'Head out', distanceMeters: 3300 }]
    const arrived = getRouteProgress(straightRoad, steps, { lat: 0, lng: 0.0299 }, { lat: 0, lng: 0.03 })
    expect(arrived.isArrived).toBe(true)

    const offRoute = getRouteProgress(straightRoad, steps, { lat: 0.005, lng: 0.015 }, { lat: 0, lng: 0.03 })
    expect(offRoute.deviationMeters).toBeGreaterThan(400)
    expect(offRoute.isArrived).toBe(false)
  })
})
