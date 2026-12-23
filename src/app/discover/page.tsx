'use client'

import { useState, useCallback, useEffect, useMemo, useRef } from 'react'
import type { RefObject } from 'react'
import type { Map as LeafletMap } from 'leaflet'
import Link from 'next/link'
import IpfsImage from '@/components/IpfsImage'
import { useSession } from 'next-auth/react'
import styles from './page.module.css'
import Breadcrumbs from '@/components/Breadcrumbs'
import Button from '@/components/ui/Button'
import Loading from '@/components/Loading'
import { EmptyState } from '@/components/EmptyState'
import ConstellationExplorer from '@/components/ConstellationExplorer'
import { MapContainer, TileLayer, Marker, Popup } from '@/components/LeafletComponents'
import MapControls from '@/components/MapControls'
import EntityMarker from '@/components/EntityMarker'
import { getEntityIcon, getEntityColor } from '@/lib/entity-icons'
import { usePassportLocation } from '@/hooks/usePassportLocation'
import LocationCard from '@/components/LocationCard'
import HashtagChips from '@/components/HashtagChips'
import Avatar from '@/components/Avatar'
import { humanizeEnum } from '@/lib/utils'
import { useTheme } from '@/context/ThemeContext'
import { cartoDarkTileUrl, OSM_TILE_URL } from '@/lib/map-tiles'

const ENTITY_TYPES = [
  { key: '', label: 'All', icon: '🌐' },
  { key: 'PRODUCT', label: 'Products', icon: '🛒' },
  { key: 'SERVICE', label: 'Services', icon: '🔧' },
  { key: 'GROUP', label: 'Groups', icon: '👥' },
  { key: 'EVENT', label: 'Events', icon: '📅' },
  { key: 'PROJECT', label: 'Projects', icon: '🚀' },
  { key: 'BOARD', label: 'Boards', icon: '🪵' },
  { key: 'REQUEST', label: 'Requests', icon: '📝' },
  { key: 'SHOP', label: 'Shops', icon: '🏪' },
  { key: 'SCHOOL', label: 'Schools', icon: '🏫' },
  { key: 'RENTAL', label: 'Rentals', icon: '🏠' },
  { key: 'MEMBER', label: 'Members', icon: '👤' },
]

const INTENT_FILTERS = [
  { key: '', label: 'All', icon: '' },
  { key: 'COLLABORATE', label: 'Collaborate', icon: '🤝' },
]

interface DiscoverItem {
  id: string
  type: string
  title: string
  description: string | null
  image: string | null
  location: string | null
  latitude: number | null
  longitude: number | null
  distance: number | null
  price: number | null
  category: string | null
  lookingForCollaborators: boolean
  userId: string
  userName: string | null
  userImage: string | null
  username: string | null
  hashtags: string[]
  eventDate: string | null
  createdAt: string
}

function EntityCard({ item, mapRef, setMapVisible, onHover, onLeave }: { item: DiscoverItem; mapRef: RefObject<LeafletMap | null>; setMapVisible: (v: boolean) => void; onHover?: (id: string | null) => void; onLeave?: () => void; selected?: boolean }) {
  const href =
    item.type === 'PRODUCT' ? `/products/${item.id}` :
    item.type === 'SERVICE' ? `/services/${item.id}` :
    item.type === 'GROUP' ? `/groups/${item.id}` :
    item.type === 'EVENT' ? `/events/${item.id}` :
    item.type === 'PROJECT' ? `/projects/${item.id}` :
    item.type === 'BOARD' ? `/boards/${item.id}` :
    item.type === 'RENTAL' ? `/products/${item.id}` :
    item.type === 'REQUEST' ? `/requests/${item.id}` :
    item.type === 'SHOP' ? `/shop/${item.id}` :
    item.type === 'SCHOOL' ? `/school/${item.id}` :
    item.type === 'MEMBER' ? `/profile/${item.username || item.userId}` : '#'

  return (
    <Link href={href} className={styles.card} onMouseEnter={() => onHover?.(item.id)} onMouseLeave={() => onLeave?.()}>
      <div className={styles.cardImage}>
        {item.image ? (
          <IpfsImage src={item.image} alt={item.title} width={160} height={120} style={{ objectFit: 'cover' }} thumbWidth={512} />
        ) : (
          <span className={styles.cardIcon}>{getEntityIcon(item.type)}</span>
        )}
        <span className={styles.typeBadge} style={{ background: getEntityColor(item.type) }}>
          {getEntityIcon(item.type)} {humanizeEnum(item.type)}
        </span>
      </div>
      <div className={styles.cardBody}>
        <h3 className={styles.cardTitle}>{item.title}</h3>
        {item.description && <p className={styles.cardDesc}>{item.description.slice(0, 100)}</p>}
        <div className={styles.cardMeta}>
          {item.price != null && <span className={styles.price}>${item.price}</span>}
          {item.distance != null && <span className={styles.distance}>📍 {item.distance} mi</span>}
          {item.location && <span className={styles.location}>{item.location}</span>}
          {item.latitude && item.longitude && (
            <button className={styles.flyBtn} onClick={(e) => { e.preventDefault(); e.stopPropagation(); onHover?.(null); setMapVisible(true); setTimeout(() => mapRef.current?.flyTo([item.latitude!, item.longitude!], 10, { duration: 0.8 }), 100) }} title="Show on map">📍</button>
          )}
        </div>
        <div className={styles.cardFooter}>
          {item.userName && (
            <span className={styles.userInfo}>
              <Avatar src={item.userImage} name={item.userName} size={18} />
              {item.userName}
            </span>
          )}
          {item.lookingForCollaborators && <span className={styles.collabBadge}>🤝</span>}
          <HashtagChips tags={item.hashtags} max={3} small />
        </div>
      </div>
    </Link>
  )
}

export default function DiscoverPage() {
  const { data: session } = useSession()
  const { location: passportLoc } = usePassportLocation()
  const { mode } = useTheme()
  const [query, setQuery] = useState('')
  const [typeFilter, setTypeFilter] = useState('')
  const [eventTime, setEventTime] = useState('upcoming')
  const [intentFilter, setIntentFilter] = useState('')
  const [hashtagFilter, setHashtagFilter] = useState('')
  const [sortBy, setSortBy] = useState('newest')
  const [calVisible, setCalVisible] = useState(false)
  const [constellationVisible, setConstellationVisible] = useState(false)
  const [currentMonth, setCurrentMonth] = useState(new Date())
  const [results, setResults] = useState<DiscoverItem[]>([])
  const [loading, setLoading] = useState(false)
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [mapCenter, setMapCenter] = useState<[number, number]>([40.7128, -74.006])
  const [homeCoords, setHomeCoords] = useState<[number, number] | null>(null)
  const [mapVisible, setMapVisible] = useState(true)
  const [hoveredId, setHoveredId] = useState<string | null>(null)
  const [selectedId] = useState<string | null>(null)
  const [L, setL] = useState<typeof import('leaflet') | null>(null)
  const mapRef = useRef<LeafletMap | null>(null)
  const mapWrapRef = useRef<HTMLDivElement | null>(null)
  const [navDest, setNavDest] = useState<{ lat: number; lng: number; title: string; nonce: number } | null>(null)

  const fetchResults = useCallback(async (p = 1, append = false) => {
    setLoading(true)
    const params = new URLSearchParams()
    if (query) params.set('q', query)
    if (typeFilter) params.set('type', typeFilter)
    if (typeFilter === '' || typeFilter === 'EVENT') params.set('eventTime', eventTime)
    if (intentFilter) params.set('intent', intentFilter)
    if (hashtagFilter) params.set('hashtag', hashtagFilter)
    params.set('page', String(p))
    params.set('limit', '50')

    const loc = passportLoc?.latitude ? { lat: passportLoc.latitude, lng: passportLoc.longitude, r: passportLoc.searchRadius || 250 } : null
    if (loc) {
      params.set('lat', String(loc.lat))
      params.set('lng', String(loc.lng))
      params.set('radius', String(loc.r))
    }

    try {
      const res = await fetch(`/api/discover?${params}`)
      if (!res.ok) { console.error('Discover API error:', res.status); setLoading(false); return }
      const data = await res.json()
      const resData = data?.data || data
      setResults(prev => append ? [...prev, ...(resData.results || [])] : (resData.results || []))
      setTotal(resData.total || 0)
      setPage(p)

      const locResults = resData.results?.filter((r: DiscoverItem) => r.latitude && r.longitude) || []
      const userHasLocation = passportLoc?.latitude || mapCenter[0] !== 51.505
      if (locResults.length > 0 && !userHasLocation) {
        const avgLat = locResults.reduce((s: number, r: DiscoverItem) => s + r.latitude!, 0) / locResults.length
        const avgLng = locResults.reduce((s: number, r: DiscoverItem) => s + r.longitude!, 0) / locResults.length
        setMapCenter([avgLat, avgLng])
      }
    } catch { /* ignore */ }
    setLoading(false)
  }, [query, typeFilter, intentFilter, hashtagFilter, passportLoc, eventTime, mode])

  useEffect(() => {
    fetchResults(1, false)
  }, [fetchResults])

  useEffect(() => {
    import('leaflet').then(mod => setL(mod))
  }, [])

  useEffect(() => {
    if (!L) return
    delete (L.Icon.Default.prototype as { _getIconUrl?: string })._getIconUrl
    L.Icon.Default.mergeOptions({
      iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
      iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
      shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
    })
  }, [L])

  useEffect(() => {
    if (passportLoc?.latitude && passportLoc?.longitude) {
      setHomeCoords([passportLoc.latitude, passportLoc.longitude])
      setMapCenter([passportLoc.latitude, passportLoc.longitude])
    }
  }, [passportLoc])

  useEffect(() => {
    if (homeCoords && mapRef.current) {
      mapRef.current.flyTo(homeCoords, 10, { duration: 1.5 })
    }
  }, [homeCoords])

  const sortedResults = useMemo(() => {
    const sorted = [...results]
    if (sortBy === 'newest') {
      sorted.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    } else if (sortBy === 'popular') {
      sorted.sort((a, b) => {
        if (a.lookingForCollaborators !== b.lookingForCollaborators) {
          return a.lookingForCollaborators ? -1 : 1
        }
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      })
    } else if (sortBy === 'nearest') {
      sorted.sort((a, b) => {
        if (a.distance === null && b.distance === null) return 0
        if (a.distance === null) return 1
        if (b.distance === null) return -1
        return a.distance - b.distance
      })
    }
    return sorted
  }, [results, sortBy])

  function getCalendarDays() {
    const year = currentMonth.getFullYear()
    const month = currentMonth.getMonth()
    const firstDay = new Date(year, month, 1)
    const lastDay = new Date(year, month + 1, 0)
    const startPadding = firstDay.getDay()
    const days: React.ReactNode[] = []

    for (let i = 0; i < startPadding; i++) {
      days.push(<div key={`empty-${i}`} className={styles.calendarCellEmpty}></div>)
    }

    for (let day = 1; day <= lastDay.getDate(); day++) {
      const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
      const itemsOnDay = sortedResults.filter(r => {
        if (r.type !== 'EVENT') return false
        const date = r.eventDate || r.createdAt
        if (!date) return false
        const d = new Date(date).toISOString().split('T')[0]
        return d === dateStr
      })

      days.push(
        <div key={day} className={`${styles.calendarCell} ${itemsOnDay.length > 0 ? styles.hasEvents : ''}`}>
          <span className={styles.calendarDayNumber}>{day}</span>
          <div className={styles.calendarEvents}>
            {itemsOnDay.slice(0, 3).map(item => {
              const href =
                item.type === 'PRODUCT' ? `/products/${item.id}` :
                item.type === 'SERVICE' ? `/services/${item.id}` :
                item.type === 'GROUP' ? `/groups/${item.id}` :
                item.type === 'EVENT' ? `/events/${item.id}` :
                item.type === 'PROJECT' ? `/projects/${item.id}` :
                item.type === 'BOARD' ? `/boards/${item.id}` :
                item.type === 'RENTAL' ? `/products/${item.id}` :
                item.type === 'REQUEST' ? `/requests/${item.id}` :
                item.type === 'SHOP' ? `/shop/${item.id}` :
                item.type === 'SCHOOL' ? `/school/${item.id}` :
                item.type === 'MEMBER' ? `/profile/${item.username || item.userId}` : '#'
              return (
                <Link key={`${item.type}-${item.id}`} href={href} className={styles.calendarEventItem}>
                  <span className={styles.calendarEventIcon}>{getEntityIcon(item.type)}</span>
                  <span className={styles.calendarEventTitle}>{item.title}</span>
                </Link>
              )
            })}
            {itemsOnDay.length > 3 && <span className={styles.moreEvents}>+{itemsOnDay.length - 3} more</span>}
          </div>
        </div>
      )
    }

    return days
  }

  const hoverItem =
    sortedResults.find(r => r.id === hoveredId && r.latitude != null && r.longitude != null) ||
    sortedResults.find(r => r.id === selectedId && r.latitude != null && r.longitude != null) ||
    null
  const destination = navDest
    ? { lat: navDest.lat, lng: navDest.lng, title: navDest.title }
    : hoverItem
      ? { lat: hoverItem.latitude!, lng: hoverItem.longitude!, title: hoverItem.title }
      : null

  return (
    <div className={styles.page}>
      <Breadcrumbs items={[
        { label: 'Home', href: '/' },
        { label: 'Discover' },
      ]} />
      <div className={styles.header}>
        <h1 className={styles.title}>Discover</h1>
        <p className={styles.subtitle}>Find people, products, groups, events, and projects near you</p>
      </div>

      {session?.user && (
        <LocationCard
          homeCoords={homeCoords}
          homeName={passportLoc?.location || ''}
          passportLocName={passportLoc?.location}
          settingLocation={false}
          onSetLocation={() => {}}
          onDetect={() => {}}
          onFlyHome={() => { if (mapRef.current && homeCoords) mapRef.current.flyTo(homeCoords, 10, { duration: 1 }) }}
        />
      )}

      <div className={styles.toolbar}>
        <input
          type="text"
          className={styles.searchInput}
          placeholder="Search anything..."
          value={query}
          onChange={e => setQuery(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && fetchResults(1, false)}
        />
        <button className={styles.searchBtn} onClick={() => fetchResults(1, false)} aria-label="Search">🔍</button>
        <details className={styles.filtersDetails}>
          <summary className={styles.filtersSummary}>
            ⚙️ Filters{(sortBy !== 'newest' ? 1 : 0) + (eventTime !== 'upcoming' ? 1 : 0) > 0 ? ` (${(sortBy !== 'newest' ? 1 : 0) + (eventTime !== 'upcoming' ? 1 : 0)})` : ''}
          </summary>
          <div className={styles.filtersBody}>
            <select className={styles.sortSelect} value={sortBy} onChange={e => setSortBy(e.target.value)} aria-label="Sort results">
              <option value="newest">🕐 Newest</option>
              <option value="popular">🔥 Most Popular</option>
              <option value="nearest">📍 Nearest</option>
            </select>
            {(typeFilter === '' || typeFilter === 'EVENT') && (
              <select className={styles.sortSelect} value={eventTime} onChange={e => setEventTime(e.target.value)} aria-label="Event dates">
                <option value="upcoming">📅 Upcoming events</option>
                <option value="past">📜 Past events</option>
                <option value="all">🗓️ All dates</option>
              </select>
            )}
          </div>
        </details>
        <div className={styles.viewToggle}>
          <Button variant="ghost" className={`${styles.viewBtn} ${mapVisible ? styles.viewBtnActive : ''}`} onClick={() => { setMapVisible(v => !v); setConstellationVisible(false) }}>
            {mapVisible ? '🙈' : '🗺️'} {mapVisible ? 'Hide Map' : 'Map'}
          </Button>
          <Button variant="ghost" className={`${styles.viewBtn} ${calVisible ? styles.viewBtnActive : ''}`} onClick={() => { setCalVisible(v => !v); setConstellationVisible(false) }}>
            📅 {calVisible ? 'Hide Calendar' : 'Calendar'}
          </Button>
          <Button variant="ghost" className={`${styles.viewBtn} ${constellationVisible ? styles.viewBtnActive : ''}`} onClick={() => setConstellationVisible(v => !v)}>
            🌌 {constellationVisible ? 'Hide Stars' : 'Stars'}
          </Button>
        </div>
      </div>

      <div className={styles.filterRow}>
        <div className={styles.typeFilters}>
          {ENTITY_TYPES.map(t => (
            <Button
              key={t.key}
              variant="secondary"
              className={`${styles.typePill} ${typeFilter === t.key ? styles.typePillActive : ''}`}
              onClick={() => { setTypeFilter(t.key); setPage(1) }}
            >
              {t.icon} {t.label}
            </Button>
          ))}
          {INTENT_FILTERS.filter(f => f.key).map(f => (
            <Button
              key={f.key}
              variant="secondary"
              className={`${styles.intentPill} ${intentFilter === f.key ? styles.intentPillActive : ''}`}
              onClick={() => { setIntentFilter(f.key); setPage(1) }}
            >
              {f.icon} {f.label}
            </Button>
          ))}
        </div>
        <input
          type="text"
          className={styles.hashtagInput}
          placeholder="Filter by #hashtag..."
          value={hashtagFilter}
          onChange={e => setHashtagFilter(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && fetchResults(1)}
        />
      </div>

      {constellationVisible && (
        <div className={styles.constellationWrap}>
          <ConstellationExplorer height={600} />
        </div>
      )}

      {!constellationVisible && loading && <Loading size="medium" message="Searching..." />}

      {!constellationVisible && !loading && mapVisible && (
        <div className={styles.mapContainer} ref={mapWrapRef} style={{ position: 'relative' }}>
          <MapContainer ref={mapRef} center={mapCenter} zoom={4} className={styles.map} scrollWheelZoom={true} zoomControl={false}>
            <MapControls
              mapRef={mapRef}
              containerRef={mapWrapRef}
              destination={destination}
              openRouteSignal={navDest?.nonce}
              fallbackOrigin={homeCoords ? { lat: homeCoords[0], lng: homeCoords[1] } : null}
            />
            <TileLayer
              attribution={mode === 'dark' ? '&copy; <a href="https://www.openstreetmap.org/copyright">OSM</a> &copy; <a href="https://carto.com/">CARTO</a>' : '&copy; <a href="https://openstreetmap.org">OSM</a>'}
              url={mode === 'dark' ? cartoDarkTileUrl() : OSM_TILE_URL}
            />
            {homeCoords && (
              <Marker position={homeCoords}>
                <Popup>
                  <div style={{ textAlign: 'center', minWidth: 120 }}>
                    <strong>🏠 Your Location</strong>
                    <br />
                    <span style={{ fontSize: '0.8rem', color: '#666' }}>{passportLoc?.location || `${homeCoords[0].toFixed(4)}, ${homeCoords[1].toFixed(4)}`}</span>
                  </div>
                </Popup>
              </Marker>
            )}
            {sortedResults.filter(r => r.latitude && r.longitude).map(r => (
              <EntityMarker key={`${r.type}-${r.id}`} type={r.type} position={[r.latitude!, r.longitude!]} highlighted={r.id === hoveredId || r.id === selectedId}>
                <Popup>
                  <div className={styles.popup}>
                    <strong>{r.title}</strong>
                    <span style={{ color: getEntityColor(r.type), fontSize: '0.8rem' }}>
                      {getEntityIcon(r.type)} {humanizeEnum(r.type)}
                    </span>
                    {r.distance != null && <span>📍 {r.distance} mi</span>}
                    <Link href={
                      r.type === 'PRODUCT' ? `/products/${r.id}` :
                      r.type === 'SERVICE' ? `/services/${r.id}` :
                      r.type === 'GROUP' ? `/groups/${r.id}` :
                      r.type === 'EVENT' ? `/events/${r.id}` :
                      r.type === 'PROJECT' ? `/projects/${r.id}` :
                      r.type === 'BOARD' ? `/boards/${r.id}` :
                      r.type === 'RENTAL' ? `/products/${r.id}` :
                      r.type === 'REQUEST' ? `/requests/${r.id}` :
                      r.type === 'SHOP' ? `/shop/${r.id}` :
                      r.type === 'SCHOOL' ? `/school/${r.id}` :
                      r.type === 'MEMBER' ? `/profile/${r.userId}` : '#'
                    } className={styles.popupLink}>View Details →</Link>
                    <button
                      type="button"
                      onClick={() => setNavDest({ lat: r.latitude!, lng: r.longitude!, title: r.title, nonce: Date.now() })}
                      style={{ marginTop: 6, width: '100%', minHeight: 44, borderRadius: 8, border: '1px solid var(--border-color)', background: 'var(--bg-secondary)', color: 'inherit', cursor: 'pointer', fontSize: '0.85rem' }}
                    >
                      🧭 Directions
                    </button>
                  </div>
                </Popup>
              </EntityMarker>
            ))}
          </MapContainer>
        </div>
      )}

      {!constellationVisible && !loading && calVisible && (
        <div className={styles.calendarWrap}>
          <div className={styles.calendarHeader}>
            <Button onClick={() => setCurrentMonth(new Date(currentMonth.getFullYear(), currentMonth.getMonth() - 1))} className={styles.calendarNavBtn} variant="ghost">←</Button>
            <h2>{currentMonth.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</h2>
            <Button onClick={() => setCurrentMonth(new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 1))} className={styles.calendarNavBtn} variant="ghost">→</Button>
          </div>
          <div className={styles.calendarGrid}>
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(day => (
              <div key={day} className={styles.calendarDayHeader}>{day}</div>
            ))}
            {getCalendarDays()}
          </div>
        </div>
      )}

      {!constellationVisible && !loading && (
        <>
          <div className={styles.resultInfo}>{total} result{total !== 1 ? 's' : ''} found</div>
          <div className={styles.grid}>
            {sortedResults.map(r => <EntityCard key={`${r.type}-${r.id}`} item={r} mapRef={mapRef} setMapVisible={setMapVisible} onHover={setHoveredId} onLeave={() => setHoveredId(null)} selected={r.id === selectedId} />)}
          </div>
          {results.length === 0 && (
            <EmptyState icon="🔍" title="No results found" description="Try adjusting your filters." />
          )}
          {total > page * 50 && (
            <Button variant="primary" className={styles.loadMore} onClick={() => fetchResults(page + 1, true)}>
              Load More ({Math.min(50, total - page * 50)} remaining)
            </Button>
          )}
        </>
      )}
    </div>
  )
}
