'use client'

import { TileLayer } from '@/components/LeafletComponents'
import { useTheme } from '@/context/ThemeContext'
import { cartoDarkTileUrl, OSM_TILE_URL } from '@/lib/map-tiles'

const DARK_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OSM</a> &copy; <a href="https://carto.com/">CARTO</a>'
const LIGHT_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'

/**
 * Map tiles that follow the app theme. Every map surface should render this
 * instead of hardcoding a tile URL, otherwise light tiles bleed into dark mode.
 */
export default function ThemedTileLayer() {
  const { mode } = useTheme()

  return (
    <TileLayer
      attribution={mode === 'dark' ? DARK_ATTRIBUTION : LIGHT_ATTRIBUTION}
      url={mode === 'dark' ? cartoDarkTileUrl() : OSM_TILE_URL}
    />
  )
}
