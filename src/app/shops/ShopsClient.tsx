'use client'

import { useState, useRef, useMemo, useCallback, useEffect } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import styles from './page.module.css'
import AlphabeticalIndex, { type IndexItem } from '@/components/AlphabeticalIndex'
import { SHOP_CATEGORIES } from '@/lib/shop-categories'
import { EmptyState } from '@/components/EmptyState'
import { MapContainer, Popup } from '@/components/LeafletComponents'
import ThemedTileLayer from '@/components/ThemedTileLayer'
import EntityMarker from '@/components/EntityMarker'
import MapControls from '@/components/MapControls'
import { navigateUrl } from '@/lib/routing'
import IpfsImage from '@/components/IpfsImage'
import type { Map as LeafletMap } from 'leaflet'


interface Shop {
  id: string
  shopName: string
  shopAbout: string | null
  shopImage: string | null
  shopSlug: string
  shopCategory: string | null
  name: string | null
  location: string | null
  latitude: number | null
  longitude: number | null
  _count?: {
    products: number
  }
}

interface ShopsClientProps {
  initialShops: Shop[]
}

const catMap = new Map(SHOP_CATEGORIES.map(c => [c.value, c]))

export function ShopsClient({ initialShops }: ShopsClientProps) {
  const searchParams = useSearchParams()
  const router = useRouter()
  const [shops] = useState<Shop[]>(initialShops)
  const [mapExpanded, setMapExpanded] = useState(searchParams.get('map') === 'true')
  const [selectedShop, setSelectedShop] = useState<string | null>(null)
  const [search, setSearch] = useState(searchParams.get('q') || '')
  const [categoryFilter, setCategoryFilter] = useState(searchParams.get('category') || 'all')
  const mapRef = useRef<LeafletMap | null>(null)
  const mapWrapRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const params = new URLSearchParams()
    if (categoryFilter !== 'all') params.set('category', categoryFilter)
    if (search) params.set('q', search)
    if (mapExpanded) params.set('map', 'true')
    const qs = params.toString()
    const newUrl = `/shops${qs ? '?' + qs : ''}`
    if (newUrl !== window.location.pathname + window.location.search) {
      window.history.replaceState(null, '', newUrl)
    }
  }, [categoryFilter, search, mapExpanded])

  const filtered = useMemo(() =>
    shops.filter(s => {
      if (search && !s.shopName.toLowerCase().includes(search.toLowerCase()) && !s.shopAbout?.toLowerCase().includes(search.toLowerCase())) return false
      if (categoryFilter !== 'all' && (s.shopCategory || 'OTHER') !== categoryFilter) return false
      return true
    }),
    [shops, search, categoryFilter]
  )

  const indexItems: IndexItem[] = useMemo(() =>
    filtered.map(s => ({
      id: s.id,
      label: s.shopName,
      sortKey: s.shopName,
      category: s.shopCategory || 'OTHER'
    })),
    [filtered]
  )

  const shopsWithCoords = filtered.filter(s => s.latitude && s.longitude)

  const getMapCenter = useCallback((): [number, number] => {
    if (shopsWithCoords.length === 0) return [39.8283, -98.5795]
    const avgLat = shopsWithCoords.reduce((sum, s) => sum + (s.latitude || 0), 0) / shopsWithCoords.length
    const avgLng = shopsWithCoords.reduce((sum, s) => sum + (s.longitude || 0), 0) / shopsWithCoords.length
    return [avgLat, avgLng]
  }, [shopsWithCoords])

  const renderShop = useCallback((item: IndexItem) => {
    const shop = shops.find(s => s.id === item.id)!
    const cat = catMap.get(shop.shopCategory || 'OTHER')
    return (
      <Link
        key={shop.id}
        href={`/shop/${shop.shopSlug}`}
        className={`${styles.shopCard} ${selectedShop === shop.id ? styles.selected : ''}`}
        onClick={() => setSelectedShop(shop.id)}
      >
        {shop.shopImage ? (
          <div className={styles.shopImage}>
            <IpfsImage src={shop.shopImage} alt={shop.shopName} thumbWidth={512} style={{ width: '100%', height: '100%', display: 'block' }} />
          </div>
        ) : (
          <div className={styles.shopImagePlaceholder} aria-hidden="true">🏪</div>
        )}
        <div className={styles.shopInfo}>
          <div className={styles.shopHeader}>
            <h3>{shop.shopName}</h3>
            {cat && <span className={styles.categoryBadge}>{cat.icon} {cat.label}</span>}
          </div>
          {shop.shopAbout && <p>{shop.shopAbout.slice(0, 80)}...</p>}
          {shop.location && (
            <span className={styles.location}>📍 {shop.location}</span>
          )}
          <div className={styles.shopFooter}>
            <span className={styles.shopOwner}>by {shop.name || 'Unknown'}</span>
            {shop._count && (
              <span className={styles.productCount}>{shop._count.products} products</span>
            )}
          </div>
        </div>
      </Link>
    )
  }, [shops, selectedShop])

  return (
    <div className={styles.container}>
      {shopsWithCoords.length > 0 && (
        <div ref={mapWrapRef} className={`${styles.mapWrapper} ${mapExpanded ? styles.mapExpanded : ''}`} style={{ position: 'relative' }}>
          <button onClick={() => setMapExpanded(!mapExpanded)} className={styles.mapToggle}>
            {mapExpanded ? 'Collapse Map' : 'Expand Map'}
          </button>
          <MapContainer center={getMapCenter()} zoom={4} ref={mapRef} className={styles.map} zoomControl={false}>
            <MapControls
              mapRef={mapRef}
              containerRef={mapWrapRef}
              destination={(() => { const s = shopsWithCoords.find(x => x.id === selectedShop); return s ? { lat: s.latitude!, lng: s.longitude!, title: s.shopName } : null })()}
            />
            <ThemedTileLayer />
            {shopsWithCoords.map(shop => (
              <EntityMarker
                key={shop.id}
                type="SHOP"
                position={[shop.latitude!, shop.longitude!]}
                eventHandlers={{ click: () => setSelectedShop(shop.id) }}
              >
                <Popup>
                  <div>
                    <h4>{shop.shopName}</h4>
                    <p>{shop.shopAbout?.slice(0, 100)}...</p>
                    <Link href={`/shop/${shop.shopSlug}`}>Visit Shop</Link>
                    <Link
                      href={navigateUrl({ lat: shop.latitude!, lng: shop.longitude! }, { title: shop.shopName })}
                      onClick={() => setSelectedShop(shop.id)}
                      style={{ marginTop: 6, width: '100%', minHeight: 44, borderRadius: 8, border: '1px solid var(--border-color)', background: 'var(--bg-secondary)', color: 'inherit', cursor: 'pointer', fontSize: '0.82rem', display: 'flex', alignItems: 'center', justifyContent: 'center', textDecoration: 'none' }}
                    >
                      🧭 Directions
                    </Link>
                  </div>
                </Popup>
              </EntityMarker>
            ))}
          </MapContainer>
        </div>
      )}

      <div className={styles.filterBar}>
        <input
          type="text"
          placeholder="Search shops..."
          value={search}
          onChange={e => setSearch(e.target.value)}
          className={styles.searchInput}
        />
        <select value={categoryFilter} onChange={e => setCategoryFilter(e.target.value)} className={styles.filterSelect}>
          <option value="all">All Categories</option>
          {SHOP_CATEGORIES.map(cat => (
            <option key={cat.value} value={cat.value}>{cat.icon} {cat.label}</option>
          ))}
        </select>
      </div>

      <div className={styles.resultsHeader}>
        <span>{filtered.length} shops found</span>
      </div>

      {filtered.length === 0 ? (
        shops.length === 0 ? (
          <EmptyState icon="🏪" title="No shops yet" description="Be the first to create a shop!" action={{ label: 'Create Shop', onClick: () => router.push('/shop/setup') }} />
        ) : null
      ) : (
        <AlphabeticalIndex
          items={indexItems}
          renderCard={renderShop}
          groupBy={item => {
            const cat = catMap.get(item.category || 'OTHER')
            return cat ? `${cat.icon} ${cat.label}` : 'Other'
          }}
          sidebarTitle="Browse by Category"
        />
      )}

      {shopsWithCoords.length === 0 && shops.length > 0 && (
        <p className={styles.encouragement}>
          💡 Want to see shops on the map? Add your location in shop settings.
        </p>
      )}
    </div>
  )
}
