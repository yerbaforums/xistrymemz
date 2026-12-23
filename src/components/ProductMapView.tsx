'use client'

import { useRef, useEffect, useState } from 'react'
import Link from 'next/link'
import type { Product } from '@/types/product'
import type { Map as LeafletMap, LeafletMouseEvent } from 'leaflet'
import styles from './ProductMapView.module.css'
import { EmptyState } from '@/components/EmptyState'
import { useTheme } from '@/context/ThemeContext'
import { MapContainer, TileLayer, Popup } from '@/components/LeafletComponents'
import EntityMarker from '@/components/EntityMarker'
import MapControls from '@/components/MapControls'
import IpfsImage from '@/components/IpfsImage'

import { cartoDarkTileUrl, OSM_TILE_URL } from '@/lib/map-tiles'

const DARK_TILE_URL = cartoDarkTileUrl()
const LIGHT_TILE_URL = OSM_TILE_URL
const DARK_ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright">OSM</a> &copy; <a href="https://carto.com/">CARTO</a>'
const LIGHT_ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'

let L: typeof import('leaflet') | null = null
if (typeof window !== 'undefined') {
  import('leaflet').then(mod => {
    L = mod
    delete (L.Icon.Default.prototype as { _getIconUrl?: unknown })._getIconUrl
    L.Icon.Default.mergeOptions({
      iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
      iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
      shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
    })
  })
}

interface ProductMapViewProps {
  products: Product[]
  userLocation: { lat: number; lon: number } | null
  mapRef?: React.MutableRefObject<LeafletMap | null>
  settingLocation?: boolean
  onMapClickSetLocation?: (lat: number, lng: number) => void
}

export default function ProductMapView({ products, userLocation, mapRef: externalMapRef, settingLocation, onMapClickSetLocation }: ProductMapViewProps) {
  const { mode } = useTheme()
  const internalMapRef = useRef<LeafletMap | null>(null)
  const mapRef = externalMapRef || internalMapRef
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const [navDest, setNavDest] = useState<{ lat: number; lng: number; title: string; nonce: number } | null>(null)
  const [globalExpanded, setGlobalExpanded] = useState(false)

  // Effective coordinates: listings opted into "travels with me" sit at their
  // owner's current passport location while the owner is traveling.
  const effLat = (p: Product) => p.effectiveLatitude ?? p.latitude
  const effLng = (p: Product) => p.effectiveLongitude ?? p.longitude

  const mappableProducts = products.filter(p =>
    (effLat(p) != null && effLng(p) != null) || p.isGlobal
  )
  const productsWithCoords = mappableProducts.filter(p => effLat(p) != null && effLng(p) != null)
  const globalProducts = mappableProducts.filter(p => p.isGlobal && (effLat(p) == null || effLng(p) == null))

  const getCenter = (): [number, number] => {
    if (userLocation) return [userLocation.lat, userLocation.lon]
    if (productsWithCoords.length > 0) {
      if (productsWithCoords.length === 1) return [effLat(productsWithCoords[0])!, effLng(productsWithCoords[0])!]
      const lats = productsWithCoords.map(p => effLat(p)!)
      const lons = productsWithCoords.map(p => effLng(p)!)
      return [(Math.min(...lats) + Math.max(...lats)) / 2, (Math.min(...lons) + Math.max(...lons)) / 2]
    }
    return [39.8283, -98.5795]
  }

  const getZoom = (): number => {
    if (userLocation) return 10
    if (productsWithCoords.length === 0) return 4
    if (productsWithCoords.length === 1) return 13
    const lats = productsWithCoords.map(p => effLat(p)!)
    const lons = productsWithCoords.map(p => effLng(p)!)
    const maxDiff = Math.max(Math.max(...lats) - Math.min(...lats), Math.max(...lons) - Math.min(...lons))
    if (maxDiff < 0.1) return 13
    if (maxDiff < 0.5) return 11
    if (maxDiff < 1) return 10
    if (maxDiff < 5) return 8
    if (maxDiff < 10) return 6
    return 4
  }

  useEffect(() => {
    if (mapRef.current) {
      mapRef.current.setView(getCenter(), getZoom(), { animate: true })
    }
  }, [products, userLocation])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !settingLocation || !onMapClickSetLocation) return
    const handler = (e: LeafletMouseEvent) => {
      onMapClickSetLocation(e.latlng.lat, e.latlng.lng)
    }
    map.on('click', handler)
    return () => { map.off('click', handler) }
  }, [settingLocation, onMapClickSetLocation])

  if (productsWithCoords.length === 0 && globalProducts.length === 0) {
    return <EmptyState icon="🗺️" title="No products to show" description="Products with location data will appear on the map." />
  }

  return (
    <div className={styles.wrapper} ref={wrapRef}>
      {settingLocation && <div className={styles.mapOverlay}>Click anywhere on the map to set your home location</div>}
      {globalProducts.length > 0 && (
        <div className={styles.globalBar}>
          <button
            className={styles.globalToggle}
            onClick={() => setGlobalExpanded(!globalExpanded)}
          >
            <span>🌍 {globalProducts.length} Global Item{globalProducts.length !== 1 ? 's' : ''}</span>
            <svg
              className={`${styles.globalChevron} ${globalExpanded ? styles.globalChevronOpen : ''}`}
              width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
            >
              <polyline points="9 18 15 12 9 6"/>
            </svg>
          </button>
          {globalExpanded && (
            <div className={styles.globalList}>
              {globalProducts.map(p => (
                <Link key={p.id} href={`/products/${p.id}`} className={styles.globalItem}>
                  {p.imageUrl && <IpfsImage src={p.imageUrl} alt="" className={styles.globalItemImg} thumbWidth={256} />}
                  <div className={styles.globalItemInfo}>
                    <strong>{p.title}</strong>
                    {p.price != null && <span className={styles.globalItemPrice}>${p.price}</span>}
                    <span className={styles.globalItemBadge}>🌍 Available worldwide</span>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>
      )}
      <MapContainer
        center={getCenter()}
        zoom={getZoom()}
        style={{ height: '100%', width: '100%' }}
        ref={mapRef}
        zoomControl={false}
      >
        <MapControls
          mapRef={mapRef}
          containerRef={wrapRef}
          destination={navDest ? { lat: navDest.lat, lng: navDest.lng, title: navDest.title } : null}
          openRouteSignal={navDest?.nonce}
          fallbackOrigin={userLocation ? { lat: userLocation.lat, lng: userLocation.lon } : null}
        />
        <TileLayer
          attribution={mode === 'dark' ? DARK_ATTR : LIGHT_ATTR}
          url={mode === 'dark' ? DARK_TILE_URL : LIGHT_TILE_URL}
        />
        {productsWithCoords.map(product => (
          <EntityMarker
            key={product.id}
            type="PRODUCT"
            position={[effLat(product)!, effLng(product)!]}
          >
            <Popup>
              <div className={styles.popup}>
                {product.imageUrl && <IpfsImage src={product.imageUrl} alt="" className={styles.popupImg} thumbWidth={256} />}
                <h4 className={styles.popupTitle}>{product.title}</h4>
                {product.price != null && <p className={styles.popupPrice}>${product.price}</p>}
                <p className={styles.popupMeta}>
                  {product.isGlobal
                    ? '🌍 Global'
                    : product.ownerTraveling
                      ? product.effectiveLocation
                        ? `✈️ Near ${product.effectiveLocation} · traveling`
                        : '✈️ Traveling with owner'
                      : `📍 ${product.location || 'Local'}`}
                </p>
                <Link href={`/products/${product.id}`} className={styles.popupLink}>View Details →</Link>
                <button
                  type="button"
                  onClick={() => setNavDest({ lat: effLat(product)!, lng: effLng(product)!, title: product.title, nonce: Date.now() })}
                  style={{ marginTop: 6, width: '100%', minHeight: 44, borderRadius: 8, border: '1px solid var(--border-color)', background: 'var(--bg-secondary)', color: 'inherit', cursor: 'pointer', fontSize: '0.82rem' }}
                >
                  🧭 Directions
                </button>
              </div>
            </Popup>
          </EntityMarker>
        ))}
      </MapContainer>
    </div>
  )
}
