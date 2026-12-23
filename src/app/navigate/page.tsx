'use client'

import { Suspense, useRef } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import type { Map as LeafletMap } from 'leaflet'
import { MapContainer, Popup } from '@/components/LeafletComponents'
import ThemedTileLayer from '@/components/ThemedTileLayer'
import EntityMarker from '@/components/EntityMarker'
import MapControls from '@/components/MapControls'
import Loading from '@/components/Loading'
import type { TravelMode } from '@/lib/routing'

function NavigateContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const mapRef = useRef<LeafletMap | null>(null)
  const wrapRef = useRef<HTMLDivElement | null>(null)

  const lat = Number(searchParams.get('lat'))
  const lng = Number(searchParams.get('lng'))
  const title = searchParams.get('title') || 'Destination'
  const modeParam = searchParams.get('mode')
  const initialMode: TravelMode = modeParam === 'walking' || modeParam === 'cycling' ? modeParam : 'driving'
  const valid = Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180

  const goBack = () => {
    if (typeof window !== 'undefined' && window.history.length > 1) router.back()
    else router.push('/discover')
  }

  if (!valid) {
    return (
      <main style={{ padding: '2rem 1rem', maxWidth: 480, margin: '0 auto' }}>
        <h1>🧭 Navigate</h1>
        <p>That destination link is missing coordinates. Open a map, tap a pin, then choose Directions.</p>
        <p style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          <Link href="/discover">Discover map →</Link>
          <Link href="/directory">Directory map →</Link>
          <Link href="/events">Events map →</Link>
        </p>
      </main>
    )
  }

  return (
    <main
      ref={wrapRef}
      style={{ position: 'relative', height: 'calc(100dvh - var(--header-height, 56px))', width: '100%' }}
      aria-label={`Navigating to ${title}`}
    >
      <div style={{ position: 'absolute', top: 10, left: 10, zIndex: 800, display: 'flex', alignItems: 'center', gap: 8, maxWidth: '70vw' }}>
        <button
          type="button"
          onClick={goBack}
          style={{ minWidth: 44, minHeight: 44, borderRadius: 10, border: '1px solid var(--border-color)', background: 'var(--bg-secondary)', color: 'var(--text-primary)', cursor: 'pointer', fontSize: '1rem' }}
          aria-label="Back"
        >
          ←
        </button>
        <span style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: 10, padding: '10px 12px', fontWeight: 600, fontSize: '0.9rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          🧭 {title}
        </span>
      </div>
      <MapContainer center={[lat, lng]} zoom={14} style={{ height: '100%', width: '100%' }} ref={mapRef} zoomControl={false}>
        <MapControls
          mapRef={mapRef}
          containerRef={wrapRef}
          destination={{ lat, lng, title }}
          autoStartFollow
          initialMode={initialMode}
        />
        <ThemedTileLayer />
        <EntityMarker type="EVENT" position={[lat, lng]}>
          <Popup>
            <strong>{title}</strong>
          </Popup>
        </EntityMarker>
      </MapContainer>
    </main>
  )
}

export default function NavigatePage() {
  return (
    <Suspense fallback={<Loading size="medium" message="Opening navigation…" />}>
      <NavigateContent />
    </Suspense>
  )
}
