'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import type { Map as LeafletMap } from 'leaflet'
import { CircleMarker, Polyline } from '@/components/LeafletComponents'
import {
  fetchRoute,
  formatDistance,
  formatDuration,
  routingServerHost,
  type LatLng,
  type RouteResult,
  type TravelMode,
} from '@/lib/routing'
import { getRouteProgress } from '@/lib/route-progress'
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
  /** Increment to open the directions panel (e.g. from a popup Navigate action). */
  openRouteSignal?: number
  /** Open the panel and start live follow on mount (dedicated /navigate view). */
  autoStartFollow?: boolean
  /** Initial travel mode when the panel first opens. */
  initialMode?: TravelMode
}

const MODES: Array<{ key: TravelMode; label: string; icon: string }> = [
  { key: 'driving', label: 'Drive', icon: '🚗' },
  { key: 'walking', label: 'Walk', icon: '🚶' },
  { key: 'cycling', label: 'Bike', icon: '🚴' },
]

const DEVIATION_REROUTE_METERS = 75
const REROUTE_THROTTLE_MS = 5000
/** Accept fixes up to this accuracy for panning/banner; reroutes need the tighter bound. */
const ACCEPT_GPS_ACCURACY_METERS = 250
const REROUTE_MAX_ACCURACY_METERS = 100

export default function MapControls({ mapRef, containerRef, destination, fallbackOrigin, resetView, openRouteSignal, autoStartFollow, initialMode }: MapControlsProps) {
  const [livePos, setLivePos] = useState<LatLng | null>(null)
  const [following, setFollowing] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [showRoute, setShowRoute] = useState(false)
  const [routeMode, setRouteMode] = useState<TravelMode>(initialMode ?? 'driving')
  const [route, setRoute] = useState<RouteResult | null>(null)
  const [routeLoading, setRouteLoading] = useState(false)
  const [routeError, setRouteError] = useState<string | null>(null)
  const [arrived, setArrived] = useState(false)
  const [panelExpanded, setPanelExpanded] = useState(false)
  const [voiceOn, setVoiceOn] = useState<boolean>(() => {
    try { return typeof window !== 'undefined' && window.localStorage.getItem('xistry-nav-voice') === '1' } catch { return false }
  })

  const watchIdRef = useRef<number | null>(null)
  const wakeLockRef = useRef<WakeLockSentinel | null>(null)
  const autoStartedRef = useRef(false)
  const lastAnnouncedStepRef = useRef(-1)
  const nearAnnouncedStepRef = useRef(-1)
  const followRef = useRef(false)
  const routeRef = useRef<RouteResult | null>(null)
  const destRef = useRef(destination ?? null)
  destRef.current = destination ?? null
  const showRouteRef = useRef(false)
  showRouteRef.current = showRoute
  const lastRecalcRef = useRef(0)
  const prevSignalRef = useRef(openRouteSignal ?? 0)

  const map = useCallback(() => mapRef.current, [mapRef])

  /** Device text-to-speech (no external service/key). Cancels any queued speech first. */
  const speak = useCallback((text: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return
    try {
      window.speechSynthesis.cancel()
      const utterance = new SpeechSynthesisUtterance(text)
      utterance.rate = 1.05
      window.speechSynthesis.speak(utterance)
    } catch { /* TTS is progressive enhancement */ }
  }, [])

  const toggleVoice = useCallback(() => {
    setVoiceOn(prev => {
      const next = !prev
      try { window.localStorage.setItem('xistry-nav-voice', next ? '1' : '0') } catch { /* ignore */ }
      if (!next && 'speechSynthesis' in window) window.speechSynthesis.cancel()
      return next
    })
  }, [])

  // External "Directions" actions (popup buttons) open the panel by bumping the signal.
  useEffect(() => {
    const signal = openRouteSignal ?? 0
    if (signal > 0 && signal !== prevSignalRef.current) {
      prevSignalRef.current = signal
      setShowRoute(true)
    }
  }, [openRouteSignal])

  const getPosition = useCallback((): Promise<GeolocationPosition> => {
    return new Promise((resolve, reject) => {
      if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
        reject(new Error('Geolocation is not available on this device.'))
        return
      }
      navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 10000, maximumAge: 10000 })
    })
  }, [])

  const computeRoute = useCallback(async (origin: LatLng, mode: TravelMode, fit = true) => {
    const dest = destRef.current
    if (!dest) return
    setRouteLoading(true)
    setRouteError(null)
    try {
      const result = await fetchRoute(origin, dest, mode)
      routeRef.current = result
      setRoute(result)
      setArrived(false)
      lastRecalcRef.current = Date.now()
      const m = map()
      if (m && fit) {
        const bounds = result.coords.reduce<[number, number, number, number]>(
          (acc, c) => [Math.min(acc[0], c[0]), Math.min(acc[1], c[1]), Math.max(acc[2], c[0]), Math.max(acc[3], c[1])],
          [result.coords[0][0], result.coords[0][1], result.coords[0][0], result.coords[0][1]],
        )
        m.fitBounds([[bounds[0], bounds[1]], [bounds[2], bounds[3]]], { padding: [32, 32] })
      }
    } catch (err) {
      if (routeRef.current) {
        // Offline/deviation recalc failed — keep the last good route on screen.
        setRouteError('Live recalculation needs a connection — showing your last route.')
      } else {
        setRouteError(err instanceof Error ? err.message : 'Could not fetch the route.')
      }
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

  // (Re)compute route when the panel opens or the mode/destination changes.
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

  const releaseWakeLock = useCallback(() => {
    const sentinel = wakeLockRef.current
    wakeLockRef.current = null
    if (sentinel) void sentinel.release().catch(() => {})
  }, [])

  const stopFollow = useCallback(() => {
    followRef.current = false
    setFollowing(false)
    releaseWakeLock()
    if (watchIdRef.current !== null && typeof navigator !== 'undefined' && 'geolocation' in navigator) {
      navigator.geolocation.clearWatch(watchIdRef.current)
      watchIdRef.current = null
    }
  }, [releaseWakeLock])

  useEffect(() => () => stopFollow(), [stopFollow])

  const acquireWakeLock = useCallback(() => {
    if (typeof navigator === 'undefined' || !('wakeLock' in navigator) || wakeLockRef.current) return
    void navigator.wakeLock.request('screen')
      .then((sentinel) => { wakeLockRef.current = sentinel })
      .catch(() => {}) // unsupported/denied — navigation still works
  }, [])

  // Pause live follow while the tab is hidden (battery + stale fixes);
  // re-acquire the wake lock when the tab becomes visible again.
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden' && followRef.current) {
        stopFollow()
        setNotice('Live follow paused while the tab is hidden — tap ▶ to resume.')
      } else if (document.visibilityState === 'visible' && followRef.current) {
        acquireWakeLock()
      }
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [stopFollow, acquireWakeLock])

  const startFollow = useCallback(() => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setNotice('Live location is not available on this device.')
      return
    }
    followRef.current = true
    setFollowing(true)
    setNotice(null)
    acquireWakeLock()
    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        if (document.visibilityState === 'hidden') return
        if (pos.coords.accuracy > ACCEPT_GPS_ACCURACY_METERS) return
        const here = { lat: pos.coords.latitude, lng: pos.coords.longitude }
        setLivePos(here)
        const m = map()
        if (m && followRef.current) m.panTo([here.lat, here.lng])
        const dest = destRef.current
        const current = routeRef.current
        if (dest && current && showRouteRef.current) {
          const progress = getRouteProgress(current.coords, current.steps, here, dest)
          if (progress.isArrived) {
            setArrived(true)
            stopFollow()
            return
          }
          // Only trustworthy fixes may trigger an (expensive) reroute.
          if (pos.coords.accuracy <= REROUTE_MAX_ACCURACY_METERS && progress.deviationMeters > DEVIATION_REROUTE_METERS && Date.now() - lastRecalcRef.current > REROUTE_THROTTLE_MS) {
            void computeRoute(here, current.mode, false)
          }
        }
      },
      () => {
        setNotice('Live location stopped — permission or signal lost.')
        stopFollow()
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 },
    )
  }, [map, stopFollow, computeRoute, acquireWakeLock])

  const toggleFollow = useCallback(() => {
    if (following) stopFollow()
    else startFollow()
  }, [following, startFollow, stopFollow])

  // Dedicated /navigate view: open the panel and start following on mount.
  useEffect(() => {
    if (!autoStartFollow || !destination || autoStartedRef.current) return
    autoStartedRef.current = true
    setShowRoute(true)
    startFollow()
  }, [autoStartFollow, destination, startFollow])

  const endNavigation = useCallback(() => {
    stopFollow()
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel()
    routeRef.current = null
    setRoute(null)
    setArrived(false)
    setRouteError(null)
    setShowRoute(false)
  }, [stopFollow])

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

  const progress = route && livePos
    ? getRouteProgress(route.coords, route.steps, livePos, destination ?? undefined)
    : null

  // Arrival by progress (e.g. panel opened after already being at destination).
  useEffect(() => {
    if (progress?.isArrived && !arrived) {
      setArrived(true)
      stopFollow()
    }
  }, [progress?.isArrived, arrived, stopFollow])

  // Reset announcement tracking whenever a fresh route is computed.
  useEffect(() => {
    lastAnnouncedStepRef.current = -1
    nearAnnouncedStepRef.current = -1
  }, [route])

  // Voice guidance: announce each new step, a final-100m cue per step, and arrival.
  useEffect(() => {
    if (!voiceOn || !showRoute) return
    if (arrived) {
      if (lastAnnouncedStepRef.current !== -2) {
        lastAnnouncedStepRef.current = -2
        speak('You have arrived at your destination.')
      }
      return
    }
    if (!progress) return
    if (progress.currentStepIndex !== lastAnnouncedStepRef.current) {
      lastAnnouncedStepRef.current = progress.currentStepIndex
      nearAnnouncedStepRef.current = -1
      speak(`In ${formatDistance(progress.remainingToNextStepMeters)}, ${progress.nextInstruction}`)
    } else if (progress.remainingToNextStepMeters <= 100 && nearAnnouncedStepRef.current !== progress.currentStepIndex) {
      nearAnnouncedStepRef.current = progress.currentStepIndex
      speak(`In 100 metres, ${progress.nextInstruction}`)
    }
  }, [voiceOn, showRoute, arrived, progress, speak])

  const bannerText = (() => {
    if (!showRoute || !route) return null
    if (arrived) return `🏁 Arrived${destination?.title ? ` — ${destination.title}` : ''}`
    if (!progress) return null
    const instr = progress.nextInstruction
    if (instr.startsWith('Arrive')) return `🏁 ${instr} · ${formatDistance(progress.remainingToNextStepMeters)}`
    return `In ${formatDistance(progress.remainingToNextStepMeters)}, ${instr.charAt(0).toLowerCase()}${instr.slice(1)}`
  })()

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
            onClick={() => (showRoute ? endNavigation() : setShowRoute(true))}
            title="Directions (in-app)"
            aria-pressed={showRoute}
            aria-label="Show directions to selected place"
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
      {bannerText && (
        <div className={`${styles.banner} ${arrived ? styles.bannerArrived : ''}`} role="status">
          {bannerText}
        </div>
      )}
      {showRoute && destination && (
        <div className={`${styles.panel} ${panelExpanded ? styles.panelExpanded : ''}`} aria-label="Directions">
          <div className={styles.panelHead}>
            <strong>🧭 {destination.title || 'Directions'}</strong>
            <span style={{ display: 'flex', gap: 6, marginLeft: 'auto' }}>
              <button
                type="button"
                className={`${styles.panelClose} ${voiceOn ? styles.voiceOn : ''}`}
                onClick={toggleVoice}
                aria-pressed={voiceOn}
                title={voiceOn ? 'Voice guidance on' : 'Voice guidance off'}
                aria-label={voiceOn ? 'Turn voice guidance off' : 'Turn voice guidance on'}
              >
                {voiceOn ? '🔊' : '🔇'}
              </button>
              <button
                type="button"
                className={styles.panelClose}
                onClick={() => setPanelExpanded(v => !v)}
                aria-expanded={panelExpanded}
                title={panelExpanded ? 'Collapse panel' : 'Expand panel'}
                aria-label={panelExpanded ? 'Collapse directions panel' : 'Expand directions panel'}
              >
                {panelExpanded ? '⤡' : '⤢'}
              </button>
              <button type="button" className={styles.panelClose} onClick={endNavigation} aria-label="Close directions and end navigation">✕</button>
            </span>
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
          {!arrived && !route && !routeLoading && !routeError && (
            <p className={styles.panelMsg} role="status">Locating you… allow location access and the route will appear here.</p>
          )}
          {arrived ? (
            <p className={styles.panelSummary}>🏁 You have arrived{livePos ? '' : ' (location unavailable — showing route)'}.</p>
          ) : (
            <>
              {routeLoading && <p className={styles.panelMsg}>Finding route…</p>}
              {routeError && <p className={styles.panelMsg} role="alert">{routeError}</p>}
              {route && !routeLoading && (
                <>
                  <p className={styles.panelSummary}>
                    {formatDistance(route.distanceMeters)} · about {formatDuration(route.durationSeconds)}
                    {livePos ? '' : fallbackOrigin ? ' · from your passport location' : ' · from your location'}
                  </p>
                  <ol className={styles.steps}>
                    {route.steps.map((s, i) => ({ s, i })).filter(({ s }) => s.distanceMeters > 0 || s.instruction.startsWith('Arrive')).map(({ s, i }) => (
                      <li key={i} className={progress && !arrived && progress.currentStepIndex === i ? styles.stepActive : undefined}>
                        <span>{s.instruction}</span>
                        {s.distanceMeters > 0 && <span className={styles.stepDist}>{formatDistance(s.distanceMeters)}</span>}
                      </li>
                    ))}
                  </ol>
                </>
              )}
            </>
          )}
          <div className={styles.panelActions}>
            {arrived ? (
              <button type="button" className={styles.navBtn} onClick={endNavigation}>Done</button>
            ) : following ? (
              <button type="button" className={styles.endBtn} onClick={endNavigation}>End navigation</button>
            ) : (
              <button type="button" className={styles.navBtn} onClick={startFollow}>▶ Start live navigation</button>
            )}
          </div>
          <p className={styles.panelFoot}>
            Coordinates are sent only to {routingServerHost(routeMode)} to compute this route.
            {route && routeError ? ' Live recalculation needs a connection.' : ''}
          </p>
        </div>
      )}
    </>
  )
}
