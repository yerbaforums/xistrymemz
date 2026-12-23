'use client'

import { useState } from 'react'
import { directionsUrl, type LatLng, type TravelMode } from '@/lib/routing'

interface NavigateButtonProps {
  destination: LatLng
  label?: string
  mode?: TravelMode
  className?: string
  style?: React.CSSProperties
}

/**
 * Opens native turn-by-turn navigation (Google/Apple Maps) to a pin.
 * Tries device GPS first so the native app opens with a complete route;
 * if permission is unavailable it still opens with just the destination.
 */
export default function NavigateButton({ destination, label = '🧭 Navigate', mode = 'driving', className, style }: NavigateButtonProps) {
  const [busy, setBusy] = useState(false)

  const open = async () => {
    setBusy(true)
    let origin: LatLng | null = null
    try {
      if (typeof navigator !== 'undefined' && 'geolocation' in navigator) {
        const pos = await new Promise<GeolocationPosition>((resolve, reject) =>
          navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 4000, maximumAge: 60000 }),
        )
        origin = { lat: pos.coords.latitude, lng: pos.coords.longitude }
      }
    } catch { /* fall through: native app will use its own GPS */ }
    window.open(directionsUrl(destination, { origin, mode }), '_blank', 'noopener,noreferrer')
    setBusy(false)
  }

  return (
    <button
      type="button"
      onClick={() => void open()}
      disabled={busy}
      className={className}
      style={style}
      aria-label={`Navigate to destination${busy ? ' (locating…)' : ''}`}
    >
      {busy ? 'Locating…' : label}
    </button>
  )
}
