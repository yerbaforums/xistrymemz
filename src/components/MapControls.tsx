'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import type { Map as LeafletMap } from 'leaflet'
import { CircleMarker, Polyline } from '@/components/LeafletComponents'
import NavigateButton from '@/components/NavigateButton'
import {
  fetchRoute,
  formatDistance,
  formatDuration,
  type LatLng,
  type RouteResult,
  type TravelMode,
} from '@/lib/routing'
import styles from './MapControls.module.css'

interface MapControlsProps {
  mapRef: RefObject<LeafletMap | null>
  /** Element to fullscreen (usually the map wrapper). Falls back to the Leaflet container. */
  containerRef?: RefObject<HTMLDivElement | null>
  /** Selected pin to route/navigate to. */
  destination?: (LatLng & { title?: string }) | null
  /** Fallback origin (e.g. passport coords) when device GPS is unavailable. */
  fallbackOrigin?: LatLng | null
  /** flyTo target for the Reset button. Defaults to live pos / destination / current center. */
  resetView?: () => void
}

const MODES: Array<{ key: TravelMode; label: string; icon: string }> = [
  { key: 'driving', label: 'Drive', icon: '🚗' },
  { key: 'walking', label: 'Walk', icon: '🚶' },
  { key: 'cycling', label: 'Bike', icon: '🚴' },
]

function metersBetween(a: { lat: number; lng: number }, b: [number, number]): number {
  const dx = (a.lng - b[1]) * 111320 * Math.cos((a.lat * Math.PI) / 180)
  const dy = (a.lat - b[0]) * 110540
  return Math.hypot(dx, dy)
}

export default function MapControls({ mapRef, containerRef, destination, fallbackOrigin, resetView }: MapControlsProps) {
  const [livePos, setLivePos] = useState<LatLng | null>(null)
  const [following, setFollowing] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [showRoute, setShowRoute] = useState(false)
  const [routeMode, setRouteMode] = useState<TravelMode>('driving')
  const [route, setRoute] = useState<RouteResult | null>(null)
  const [routeLoading, setRouteLoading] = useState(false)
  const [routeError, setRouteError] = useState<string | null>(null)

  const watchIdRef = useRef<number | null>(null)
  const followRef = useRef(false)
  const routeRef = useRef<RouteResult | null>(null)
  const destRef = useRef(destination ?? null)
  destRef.current = destination ?? null
  const lastRecalcRef = useRef(0)

  const map = useCallback(() => mapRef.current, [mapRef])

  const getPosition = useCallback((): Promise<GeolocationPosition> => {
    return new Promise((resolve, reject) => {
      if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
        reject(new Error('Geolocation is not available on this device.'))
        return
      }
      navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 10000, maximumAge: 60000 })
    })
  }, [])

  const computeRoute = useCallback(async (origin: LatLng, mode: TravelMode) => {
    const dest = destRef.current
    if (!dest) return
    setRouteLoading(true)
    setRouteError(null)
    try {
      const result = await fetchRoute(origin, dest, mode)
      routeRef.current = result
      setRoute(result)
      lastRecalcRef.current = Date.now()
      const m = map()
      if (m) {
        const bounds = result.coords.reduce<[number, number, number, number]>(
          (acc, c) => [Math.min(acc[0], c[0]), Math.min(acc[1], c[1]), Math.max(acc[2], c[0]), Math.max(acc[3], c[1])],
          [result.coords[0][0], result.coords[0][1], result.coords[0][0], result.coords[0][1]],
        )
        m.fitBounds([[bounds[0], bounds[1]], [bounds[2], bounds[3]]], { padding: [32, 32] })
      }
    } catch (err) {
      setRouteError(err instanceof Error ? err.message : 'Could not fetch the route.')
    } finally {
      setRouteLoading(false)
    }
  }, [map])

  const ensureOrigin = useCallback(async (): Promise<LatLng> => {
    if (livePos) return livePos
    try {
      const pos = await getPosition()
      const origin = { lat: pos.coords.latitude, lng: pos.coords.longitude }
      setLivePos(origin)
      return origin
    } catch {
      if (fallbackOrigin) return fallbackOrigin
      throw new Error('Location unavailable. Allow location access or set your passport location.')
    }
  }, [livePos, getPosition, fallbackOrigin])

  // (Re)compute route when the panel is open and mode/destination/live origin changes meaningfully.
  useEffect(() => {
    if (!showRoute || !destination) return
    let cancelled = false
    ;(async () => {
      try {
        const origin = await ensureOrigin()
        if (!cancelled) void computeRoute(origin, routeMode)
      } catch (err) {
        if (!cancelled) setRouteError(err instanceof Error ? err.message : 'Location unavailable.')
      }
    })()
    return () => { cancelled = true }
    // livePos changes intentionally do not retrigger (deviation recalc handles movement)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showRoute, routeMode, destination?.lat, destination?.lng])

  const stopFollow = useCallback(() => {
    followRef.current = false
    setFollowing(false)
    if (watchIdRef.current !== null && typeof navigator !== 'undefined' && 'geolocation' in navigator) {
      navigator.geolocation.clearWatch(watchIdRef.current)
      watchIdRef.current = null
    }
  }, [])

  useEffect(() => () => stopFollow(), [stopFollow])

  const toggleFollow = useCallback(() => {
    if (following) {
      stopFollow()
      return
    }
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setNotice('Live location is not available on this device.')
      return
    }
    followRef.current = true
    setFollowing(true)
    setNotice(null)
    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const here = { lat: pos.coords.latitude, lng: pos.coords.longitude }
        setLivePos(here)
        const m = map()
        if (m && followRef.current) m.panTo([here.lat, here.lng])
        const dest = destRef.current
        const current = routeRef.current
        if (m && dest && current && showRoute && Date.now() - lastRecalcRef.current > 30000) {
          let minDist = Infinity
          for (let i = 0; i < current.coords.length; i += 5) {
            minDist = Math.min(minDist, metersBetween(here, current.coords[i]))
          }
          if (minDist > 150) void computeRoute(here, current.mode)
        }
      },
      () => {
        setNotice('Live location stopped — permission or signal lost.')
        stopFollow()
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 },
    )
  }, [following, map, stopFollow, computeRoute, showRoute])

  const locate = useCallback(async () => {
    setNotice(null)
    try {
      const origin = await ensureOrigin()
      setLivePos(origin)
      const m = map()
      if (m) m.flyTo([origin.lat, origin.lng], Math.max(m.getZoom(), 13), { duration: 0.8 })
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Location unavailable.')
    }
  }, [ensureOrigin, map])

  const toggleExpand = useCallback(async () => {
    const el = containerRef?.current ?? map()?.getContainer() ?? null
    if (!el) return
    const fallbackClass = 'map-expanded-fallback'
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen()
      } else if (el.classList.contains(fallbackClass)) {
        el.classList.remove(fallbackClass)
        setExpanded(false)
      } else if (typeof el.requestFullscreen === 'function') {
        await el.requestFullscreen()
      } else {
        el.classList.add(fallbackClass)
        setExpanded(true)
      }
    } catch {
      el.classList.toggle(fallbackClass)
      setExpanded(el.classList.contains(fallbackClass))
    }
    window.setTimeout(() => map()?.invalidateSize(), 350)
  }, [containerRef, map])

  useEffect(() => {
    const onChange = () => {
      const el = containerRef?.current ?? map()?.getContainer() ?? null
      setExpanded(Boolean(document.fullscreenElement) || Boolean(el?.classList.contains('map-expanded-fallback')))
      window.setTimeout(() => map()?.invalidateSize(), 200)
    }
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [containerRef, map])

  const handleReset = useCallback(() => {
    const m = map()
    if (!m) return
    if (resetView) { resetView(); return }
    const target = livePos ?? destination ?? null
    if (target) m.flyTo([target.lat, target.lng], Math.max(m.getZoom(), 11), { duration: 0.8 })
  }, [map, resetView, livePos, destination])

  return (
    <>
      {route && (
        <Polyline positions={route.coords} pathOptions={{ color: '#3b82f6', weight: 5, opacity: 0.85 }} />
      )}
      {livePos && (
        <>
          <CircleMarker center={[livePos.lat, livePos.lng]} radius={16} pathOptions={{ color: '#3b82f6', weight: 1, fillOpacity: 0.15 }} />
          <CircleMarker center={[livePos.lat, livePos.lng]} radius={7} pathOptions={{ color: '#ffffff', weight: 2, fillColor: '#3b82f6', fillOpacity: 1 }} />
        </>
      )}
      <div className={styles.controls} role="group" aria-label="Map controls">
        <button type="button" className={styles.btn} onClick={() => void locate()} title="My location" aria-label="Fly to my location">🎯</button>
        <button
          type="button"
          className={`${styles.btn} ${following ? styles.btnActive : ''}`}
          onClick={toggleFollow}
          title={following ? 'Stop live follow' : 'Live follow (updates as you move)'}
          aria-pressed={following}
          aria-label={following ? 'Stop live follow' : 'Start live follow'}
        >
          {following ? '⏸' : '▶'}
        </button>
        {destination && (
          <button
            type="button"
            className={`${styles.btn} ${showRoute ? styles.btnActive : ''}`}
            onClick={() => setShowRoute(v => !v)}
            title="Route preview to selected place"
            aria-pressed={showRoute}
            aria-label="Show route to selected place"
          >
            🧭
          </button>
        )}
        <button type="button" className={styles.btn} onClick={handleReset} title="Reset view" aria-label="Reset map view">⌂</button>
        <button type="button" className={styles.btn} onClick={() => map()?.zoomIn()} title="Zoom in" aria-label="Zoom in">+</button>
        <button type="button" className={styles.btn} onClick={() => map()?.zoomOut()} title="Zoom out" aria-label="Zoom out">−</button>
        <button type="button" className={styles.btn} onClick={() => void toggleExpand()} title={expanded ? 'Exit full screen' : 'Full screen map'} aria-pressed={expanded} aria-label={expanded ? 'Exit full screen' : 'Full screen map'}>
          {expanded ? '✕' : '⛶'}
        </button>
      </div>
      {notice && (
        <div className={styles.notice} role="status">
          {notice}
          <button type="button" className={styles.noticeClose} onClick={() => setNotice(null)} aria-label="Dismiss">✕</button>
        </div>
      )}
      {showRoute && destination && (
        <div className={styles.panel} aria-label="Route preview">
          <div className={styles.panelHead}>
            <strong>🧭 {destination.title || 'Route'}</strong>
            <button type="button" className={styles.panelClose} onClick={() => { setShowRoute(false); setRoute(null); routeRef.current = null }} aria-label="Close route">✕</button>
          </div>
          <div className={styles.modeRow} role="group" aria-label="Travel mode">
            {MODES.map(m => (
              <button
                key={m.key}
                type="button"
                className={`${styles.modeChip} ${routeMode === m.key ? styles.modeChipActive : ''}`}
                onClick={() => setRouteMode(m.key)}
                aria-pressed={routeMode === m.key}
              >
                {m.icon} {m.label}
              </button>
            ))}
          </div>
          {routeLoading && <p className={styles.panelMsg}>Finding route…</p>}
          {routeError && !routeLoading && <p className={styles.panelMsg} role="alert">{routeError}</p>}
          {route && !routeLoading && (
            <>
              <p className={styles.panelSummary}>
                {formatDistance(route.distanceMeters)} · about {formatDuration(route.durationSeconds)}
                {livePos ? '' : fallbackOrigin ? ' · from your passport location' : ' · from your location'}
              </p>
              <ol className={styles.steps}>
                {route.steps.filter(s => s.distanceMeters > 0 || s.instruction.startsWith('Arrive')).map((s, i) => (
                  <li key={i}>
                    <span>{s.instruction}</span>
                    {s.distanceMeters > 0 && <span className={styles.stepDist}>{formatDistance(s.distanceMeters)}</span>}
                  </li>
                ))}
              </ol>
            </>
          )}
          <div className={styles.panelActions}>
            <NavigateButton destination={destination} mode={routeMode} label="Start navigation →" className={styles.navBtn} />
          </div>
        </div>
      )}
    </>
  )
}
