'use client'

import { useState, useEffect, useRef, Suspense } from 'react'
import type { Map as LeafletMap } from 'leaflet'
import Link from 'next/link'
import Image from 'next/image'
import { useParams, useRouter, useSearchParams } from 'next/navigation'
import styles from './page.module.css'
import dynamic from 'next/dynamic'
import { useToast } from '@/context/ToastContext'
import { useDonationAddresses } from '@/hooks/useDonationAddresses'
import Button from '@/components/ui/Button'
import { hydrateDonationAddresses, serializeDonationAddresses, donationAddressesToLegacy } from '@/lib/donations'
import EventFormFields, { getDefaultEventFormData } from '@/components/EventFormFields'
import type { EventFormData } from '@/components/EventFormFields'
import { getUserProfileUrl } from '@/lib/utils'
import { CRYPTO_LOGOS } from '@/lib/constants'
import { getRecurrenceLabel } from '@/lib/recurrence'
import RoleBadge from '@/components/RoleBadge'
import ShareBar from '@/components/ShareBar'
import EntityActions from '@/components/EntityActions'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import type { Event } from '@/types/event'
import type { DonationAddr } from '@/types/product'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import TranslateButton from '@/components/TranslateButton'
import IpfsImage from '@/components/IpfsImage'
import CollaborateButton from '@/components/CollaborateButton'
import TicketPaymentModal from '@/components/TicketPaymentModal'
import TicketQRModal from '@/components/TicketQRModal'
import TicketScanModal from '@/components/TicketScanModal'
import AddToCalendar from '@/components/AddToCalendar'
import MapControls from '@/components/MapControls'
import EventCountdown from '@/components/EventCountdown'
import PinToBoardButton from '@/components/PinToBoardButton'
import Skeleton from '@/components/Skeleton'
import Loading from '@/components/Loading'
import LinkedItemsSection from '@/components/LinkedItemsSection'
import Breadcrumbs from '@/components/Breadcrumbs'
import { MapContainer, Popup } from '@/components/LeafletComponents'
import ThemedTileLayer from '@/components/ThemedTileLayer'
import EntityMarker from '@/components/EntityMarker'

const QRCodeModal = dynamic(() => import('@/components/QRCodeModal').then(mod => mod.QRCodeModal), { ssr: false })


function EventDetailContent() {
  const params = useParams()
  const { success, error, info } = useToast()
  const [event, setEvent] = useState<Event | null>(null)
  const detailMapRef = useRef<LeafletMap | null>(null)
  const detailMapWrapRef = useRef<HTMLDivElement | null>(null)
  const [navSignal, setNavSignal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [joining, setJoining] = useState(false)
  const [userId, setUserId] = useState<string | null>(null)
  const [showJoiners, setShowJoiners] = useState(false)
  const [bulkMessage, setBulkMessage] = useState('')
  const [sendingBulk, setSendingBulk] = useState(false)
  const [bulkSuccess, setBulkSuccess] = useState('')
  const [joinRole] = useState<'ATTENDEE' | 'VOLUNTEER'>('ATTENDEE')
  const [copiedDonation, setCopiedDonation] = useState(false)
  const [qrOpen, setQrOpen] = useState<string | null>(null)
  const [ticketQuantity, setTicketQuantity] = useState(1)
  const [showPaymentModal, setShowPaymentModal] = useState(false)
  const [showTicketQR, setShowTicketQR] = useState(false)
  const [showTicketScan, setShowTicketScan] = useState(false)
  const [myTicket, setMyTicket] = useState<{ paymentStatus: string; ticketCode: string } | null>(null)
  const [showInviteModal, setShowInviteModal] = useState(false)
  const [savingToPlanner, setSavingToPlanner] = useState(false)
  const [savedToPlanner, setSavedToPlanner] = useState(false)
  const [inviteSearch, setInviteSearch] = useState('')
  const [inviteResults, setInviteResults] = useState<Array<{ id: string; name: string | null; image: string | null }>>([])
  const [selectedUsers, setSelectedUsers] = useState<Array<{ id: string; name: string | null }>>([])
  const [searchingUsers, setSearchingUsers] = useState(false)
  const [, setInvitations] = useState<Array<{ id: string; user: { id: string; name: string | null; image: string | null }; status: string }>>([])
  const [tickets, setTickets] = useState<Array<{
    id: string
    user: { id: string; name: string | null; image: string | null }
    quantity: number
    paymentStatus: string
    ticketCode: string
    txHash: string | null
    paymentNote: string | null
    selectedCurrency: string | null
    selectedAddress: string | null
  }>>([])
  const [showTicketModal, setShowTicketModal] = useState(false)
  const [updatingTicket, setUpdatingTicket] = useState<string | null>(null)
  useDonationAddresses()
  const [isEditing, setIsEditing] = useState(false)
  const [editFormData, setEditFormData] = useState<EventFormData>(() => getDefaultEventFormData())
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [confirmDeleteModal, setConfirmDeleteModal] = useState(false)
  const router = useRouter()
  const searchParams = useSearchParams()
  const isFresh = searchParams.get('fresh') === '1'
  const [freshDismissed, setFreshDismissed] = useState(false)
  const [previewAttendee, setPreviewAttendee] = useState(false)
  const dismissFresh = () => {
    setFreshDismissed(true)
    router.replace(`/events/${params.id}`, { scroll: false })
  }
  const [relatedEvents, setRelatedEvents] = useState<Event[]>([])
  const [relatedLoading, setRelatedLoading] = useState(false)
  const [showNextDates, setShowNextDates] = useState(false)
  const [nextDates, setNextDates] = useState<Array<{ date: string; isPersisted: boolean; childEventId: string | null }>>([])

  const confirmDelete = async () => {
    if (!event) return
    setConfirmDeleteModal(true)
  }

  const handleDeleteConfirmed = async () => {
    if (!event) return
    setDeleting(true)
    setConfirmDeleteModal(false)
    try {
      const res = await fetch(`/api/events/${event.id}`, { method: 'DELETE' })
      if (res.ok) {
        success('Event deleted')
        router.push('/events')
      } else {
        const data = await res.json()
        error(data.error || 'Failed to delete event')
      }
    } catch (err) {
      console.error(err)
      error('Failed to delete event')
    } finally {
      setDeleting(false)
    }
  }

  const startEditing = () => {
    if (!event) return
    setEditFormData({
      title: event.title,
      description: event.description || '',
      imageUrl: event.imageUrl || '',
      images: event.imageUrl ? [event.imageUrl] : [],
      eventCategory: event.eventCategory || 'GENERAL',
      eventDate: event.eventDate ? event.eventDate.slice(0, 16) : '',
      endDate: event.endDate ? event.endDate.slice(0, 16) : '',
      location: event.location || '',
      locationDetails: event.locationDetails || '',
      gateLocation: event.gateLocation || false,
      exactAddress: event.exactAddress || '',
      latitude: event.latitude,
      longitude: event.longitude,
      maxJoiners: event.maxJoiners,
      isTicketed: event.isTicketed,
      ticketPrice: event.ticketPrice,
      currency: event.currency,
      visibility: 'PUBLIC',
      eventType: 'public',
      needsVolunteers: event.needsVolunteers || false,
      volunteerRoles: event.volunteerRoles ? (Array.isArray(event.volunteerRoles) ? event.volunteerRoles.join(', ') : '') : '',
      volunteerDescription: event.volunteerDescription || '',
      acceptsDonations: event.acceptsDonations || false,
      selectedDonationAddrs: hydrateDonationAddresses(event.donationAddress, event.donationCurrency, event.donationAddresses),
      isVirtual: event.isVirtual || false,
      meetingLink: event.meetingLink || '',
      videoRoomId: null,
      hashtags: event.hashtags || [],
      projectId: event.projectId || null,
      projectTitle: event.projectTitle || null,
      groupId: event.group?.id || null,
      groupTitle: event.group?.name || null,
      schoolId: event.schoolId || null,
      shopId: event.shopId || null,
      recurrenceRule: event.recurrenceRule || null,
      recurrenceEnd: event.recurrenceEnd ? event.recurrenceEnd.slice(0, 10) : '',
    })
    setIsEditing(true)
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!event) return
    setSaving(true)
    try {
      let volunteerRoles = editFormData.volunteerRoles
      if (editFormData.needsVolunteers && volunteerRoles) {
        try { JSON.parse(volunteerRoles) } catch {
          volunteerRoles = JSON.stringify(volunteerRoles.split(',').map(r => r.trim()).filter(Boolean))
        }
      }

      const legacy = donationAddressesToLegacy(editFormData.acceptsDonations ? editFormData.selectedDonationAddrs : [])
      const res = await fetch(`/api/events/${event.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: editFormData.title,
          description: editFormData.description,
          imageUrl: editFormData.images[0] || editFormData.imageUrl || null,
          eventCategory: editFormData.eventCategory,
          eventDate: editFormData.eventDate || undefined,
          endDate: editFormData.endDate || undefined,
          location: editFormData.location,
          locationDetails: editFormData.locationDetails,
          gateLocation: editFormData.gateLocation,
          exactAddress: editFormData.exactAddress || null,
          maxJoiners: editFormData.maxJoiners,
          isTicketed: editFormData.isTicketed,
          ticketPrice: editFormData.ticketPrice,
          currency: editFormData.currency,
          acceptsDonations: editFormData.acceptsDonations,
          ...legacy,
          donationAddresses: editFormData.acceptsDonations ? serializeDonationAddresses(editFormData.selectedDonationAddrs) : null,
          needsVolunteers: editFormData.needsVolunteers,
          volunteerRoles,
          volunteerDescription: editFormData.volunteerDescription,
          hashtags: editFormData.hashtags,
          projectId: editFormData.projectId,
          groupId: editFormData.groupId,
          schoolId: editFormData.schoolId,
          shopId: editFormData.shopId,
          recurrenceRule: editFormData.recurrenceRule,
          recurrenceEnd: editFormData.recurrenceEnd || null,
        })
      })

      if (res.ok) {
        const updated = await res.json()
        const evt = updated?.data || updated
        setEvent(prev => prev ? { ...prev, ...evt, volunteerRoles: editFormData.needsVolunteers ? editFormData.volunteerRoles.split(',').map(r => r.trim()).filter(Boolean) : [] } : prev)
        success('Event updated')
        setIsEditing(false)
      } else {
        const data = await res.json()
        error(data.error || 'Failed to update event')
      }
    } catch (err) {
      console.error(err)
      error('Failed to update event')
    } finally {
      setSaving(false)
    }
  }

  useEffect(() => {
    fetch('/api/auth/session')
      .then(res => {
        if (!res.ok) throw new Error('Failed to fetch session')
        return res.json()
      })
      .then(data => {
        if (data?.user?.id) {
          setUserId(data.user.id)
        }
      })
      .catch(() => {})
  }, [])

  useEffect(() => {
    setLoading(true)
    fetch(`/api/events/${params.id}`)
      .then(res => {
        if (!res.ok) {
          if (res.status === 404) {
            return null
          }
          throw new Error('Failed to fetch event')
        }
        return res.json()
      })
      .then(data => {
        const ev = data?.data || data
        setEvent(ev)
        setMyTicket(ev?.myTicket || null)
        setLoading(false)
        if (ev) {
          setRelatedLoading(true)
          fetch('/api/events')
            .then(res => res.ok ? res.json() : [])
            .then(events => {
              const itemsList = events?.data?.items || events?.items || []
              const items = Array.isArray(itemsList)
                ? itemsList
                    .filter((e: Event) => e.id !== ev.id && (!ev.eventCategory || e.eventCategory === ev.eventCategory))
                    .slice(0, 3)
                : []
              setRelatedEvents(items)
              setRelatedLoading(false)
            })
            .catch(() => setRelatedLoading(false))
        }
      })
      .catch(() => setLoading(false))
  }, [params.id])

  useEffect(() => {
    if (event?.recurrenceRule && event.parentEventId === null) {
      fetch(`/api/events/${event.id}/instances`)
        .then(res => res.ok ? res.json() : null)
        .then(data => {
          const instances = data?.data?.instances
          if (Array.isArray(instances)) {
            const upcoming = instances
              .filter((i: { date: string }) => new Date(i.date) >= new Date())
              .slice(0, 10)
            setNextDates(upcoming.map((i: { date: string; isPersisted: boolean; childEventId: string | null }) => ({
              date: i.date,
              isPersisted: i.isPersisted,
              childEventId: i.childEventId,
            })))
          }
        })
        .catch(() => {})
    } else if (event?.isCancelled === undefined) {
      setNextDates([])
    }
  }, [event?.id, event?.recurrenceRule])

  useEffect(() => {
    if (event?.id && userId) {
      fetch('/api/user/events')
        .then(r => (r.ok ? r.json() : null))
        .then(d => {
          const items = d?.items || []
          setSavedToPlanner(items.some((i: { description?: string | null }) => (i.description || '').includes(`[evtid:${event.id}]`)))
        })
        .catch(() => {})
    }
  }, [event?.id, userId])

  useEffect(() => {
    if (event?.isTicketed && userId === event.organizer?.id) {
      loadTickets()
    }
  }, [event, userId])

  const handleJoin = async (role?: 'ATTENDEE' | 'VOLUNTEER') => {
    if (!userId || !event) {
      info('Please sign in to join events')
      return
    }
    setJoining(true)
    try {
      const res = await fetch(`/api/events/${event.id}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: role || joinRole })
      })
      if (res.ok) {
        fetch(`/api/events/${event.id}`)
          .then(r => r.json())
          .then(data => {
            const ev = data?.data || data
            setEvent(ev)
            setMyTicket(ev.myTicket || null)
          })
          .catch(() => {
            setEvent({
              ...event,
              joined: true,
              joiners: [...event.joiners, { id: '', userId, role: role || joinRole, user: { name: null, email: '', role: 'USER', userClass: null } }],
              _count: event._count ? { eventJoiners: event._count.eventJoiners + 1 } : undefined
            })
          })
      } else {
        const data = await res.json()
        error(data.error || 'Failed to join event')
      }
    } catch (err) {
      console.error(err)
      error('Failed to join event')
    } finally {
      setJoining(false)
    }
  }

  const handleLeave = async () => {
    if (!userId || !event) return
    setJoining(true)
    try {
      const res = await fetch(`/api/events/${event.id}/join`, { method: 'DELETE' })
      if (res.ok) {
        fetch(`/api/events/${event.id}`)
          .then(r => r.json())
          .then(data => {
            const ev = data?.data || data
            setEvent(ev)
            setMyTicket(ev.myTicket || null)
          })
          .catch(() => {
            setEvent({
              ...event,
              joined: false,
              joiners: event.joiners.filter(j => j.userId !== userId),
              _count: event._count ? { eventJoiners: event._count.eventJoiners - 1 } : undefined
            })
          })
      } else {
        const data = await res.json()
        error(data.error || 'Failed to leave event')
      }
    } catch (err) {
      console.error(err)
      error('Failed to leave event')
    } finally {
      setJoining(false)
    }
  }

  const handlePurchaseTickets = () => {
    if (!userId || !event) { info('Please sign in to request tickets'); return }
    setShowPaymentModal(true)
  }

  const handleTicketPurchased = () => {
    setShowPaymentModal(false)
    fetch(`/api/events/${params.id}`)
      .then(r => r.json())
      .then(data => {
        const ev = data?.data || data
        setEvent(ev)
        setMyTicket(ev.myTicket || null)
      })
      .catch(() => {})
  }

  const loadInvitations = async () => {
    if (!event) return
    try {
      const res = await fetch(`/api/events/${event.id}/invite`)
      const data = await res.json()
      setInvitations(data?.data?.invitations || data?.invitations || [])
    } catch {}
  }

  const handleSearchUsers = async (q: string) => {
    setInviteSearch(q)
    if (q.length < 2) { setInviteResults([]); return }
    setSearchingUsers(true)
    try {
      const res = await fetch(`/api/users/search?q=${encodeURIComponent(q)}&limit=10`)
      const data = await res.json()
      setInviteResults(data?.data?.users || data?.users || [])
    } catch {} finally { setSearchingUsers(false) }
  }

  const handleSendInvites = async () => {
    if (!event || selectedUsers.length === 0) return
    try {
      const res = await fetch(`/api/events/${event.id}/invite`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userIds: selectedUsers.map(u => u.id), message: '' })
      })
      if (res.ok) {
        success('Invitations sent!')
        setShowInviteModal(false)
        setSelectedUsers([])
        loadInvitations()
      } else {
        const data = await res.json()
        error(data.error || 'Failed to send invites')
      }
    } catch {
      error('Failed to send invites')
    }
  }

  const handleTicketAction = async (ticketId: string, action: string) => {
    if (!event) return
    setUpdatingTicket(ticketId)
    try {
      const res = await fetch(`/api/events/${event.id}/tickets/${ticketId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action })
      })
      if (res.ok) {
        const statusLabels: Record<string, string> = {
          'mark-paid': 'Marked as paid',
          'approve': 'Approved',
          'cancel': 'Cancelled',
        }
        const newStatus = action === 'mark-paid' ? 'PAID' : action === 'approve' ? 'APPROVED' : 'CANCELLED'
        setTickets(prev => prev.map(t => t.id === ticketId ? { ...t, paymentStatus: newStatus } : t))
        success(statusLabels[action] || 'Ticket updated!')
      } else {
        const data = await res.json()
        error(data.error || 'Failed to update ticket')
      }
    } catch {
      error('Failed to update ticket')
    } finally {
      setUpdatingTicket(null)
    }
  }

  const loadTickets = async () => {
    if (!event) return
    try {
      const res = await fetch(`/api/events/${event.id}/tickets`)
      const data = await res.json()
      setTickets(data?.data?.tickets || data?.tickets || [])
    } catch {}
  }

  const handleBulkMessage = async () => {
    if (!bulkMessage.trim() || !event) return
    
    setSendingBulk(true)
    setBulkSuccess('')
    
    try {
      const res = await fetch(`/api/events/${event.id}/broadcast`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: bulkMessage.trim() })
      })
      
      const data = await res.json()
      if (res.ok) {
        setBulkSuccess(`Message sent to ${data?.data?.sent || data?.sent || 0} attendee(s)!`)
        setBulkMessage('')
      } else {
        error(data.error || 'Failed to send message')
      }
    } catch {
      error('Failed to send message')
    } finally {
      setSendingBulk(false)
    }
  }

  if (loading) return <Skeleton width="100%" height="2rem" />
  if (!event) return (
    <div className={styles.page}>
      <div className={styles.notFound}>
        <h2>Event not found</h2>
        <p>This event may have been deleted or doesn&apos;t exist.</p>
        <Link href="/events" className="btn-primary">Browse Events</Link>
      </div>
    </div>
  )

  const isOwner = userId === event.userId || event.isOrganizer
  const joinerCount = event._count?.eventJoiners ?? event.joiners.length
  const center: [number, number] = event.latitude && event.longitude 
    ? [event.latitude, event.longitude]
    : [34.8697, -111.7610]

  return (
    <div className={styles.page}>
      <Breadcrumbs items={[
        { label: 'Home', href: '/' },
        { label: 'Events', href: '/events' },
        { label: event.title || 'Event' },
      ]} />
      <ShareBar entityType="EVENT" title={event.title} description={event.description} image={event.imageUrl} variant="compact" />
      <Link href="/events" className={styles.backLink}>
        ← Back to Events
      </Link>

      {isFresh && !freshDismissed && isOwner && (
        <div style={{ padding: '12px 16px', background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 10, margin: '12px 0' }} role="status">
          <div style={{ fontWeight: 700, marginBottom: 4 }}>🎉 Event posted! Two quick next steps:</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <span style={{ fontSize: '0.85rem' }}>{event.isTicketed ? '🎫 Tickets are on — watch requests under Manage Tickets.' : '🎫 Want tickets? Edit event → enable Ticketed.'}</span>
            <span style={{ fontSize: '0.85rem' }}>📌 Pin it to your local boards below to get found.</span>
            <Link href="/dashboard/calendar" style={{ fontSize: '0.85rem' }}>🗓️ View in My Planner</Link>
            <button onClick={dismissFresh} style={{ marginLeft: 'auto', background: 'transparent', border: '1px solid #86efac', borderRadius: 6, padding: '4px 10px', cursor: 'pointer', fontSize: '0.78rem' }}>Dismiss</button>
          </div>
        </div>
      )}

      <div className={styles.content}>
        <div className={styles.mainSection}>
          <div className={styles.card}>
            <div className={styles.eventHeader}>
              {event.eventCategory && (
                <span className={`badge badge-${event.eventCategory.toLowerCase()}`}>
                  {event.eventCategory}
                </span>
              )}
              {event.recurrenceRule && (
                <span className="badge badge-recurring" title={event.recurrenceRule}>
                  🔁 {event.eventDate ? getRecurrenceLabel(event.recurrenceRule, new Date(event.eventDate)) : 'Repeats'}
                </span>
              )}
              {event.isTicketed && (
                <span className="badge badge-active">
                  🎟️ Ticketed (${event.ticketPrice} {event.currency})
                </span>
              )}
              {event.eventDate && (
                <span className={styles.eventDate}>
                  📅 {new Date(event.eventDate).toLocaleDateString('en-US', { 
                    weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' 
                  })}
                  {' '}
                  {new Date(event.eventDate).toLocaleTimeString('en-US', {
                    hour: 'numeric',
                    minute: '2-digit'
                  })}
                </span>
              )}
            </div>

            {!event.isCancelled && (
              <div style={{ marginBottom: 12 }}>
                <EventCountdown
                  variant="detail"
                  start={event.isRescheduled && event.rescheduledTo ? event.rescheduledTo : event.eventDate}
                  end={event.endDate}
                />
              </div>
            )}

            {event.isCancelled && (
              <div style={{
                padding: '12px 16px', background: '#fef2f2', border: '1px solid #fecaca',
                borderRadius: 8, marginBottom: 16, color: '#dc2626', fontSize: '0.9rem',
                fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8,
              }}>
                ⚠️ This event was cancelled{event.cancelReason ? `: ${event.cancelReason}` : ''}
              </div>
            )}
            {event.isRescheduled && event.rescheduledTo && (
              <div style={{
                padding: '12px 16px', background: '#eff6ff', border: '1px solid #bfdbfe',
                borderRadius: 8, marginBottom: 16, color: '#1d4ed8', fontSize: '0.9rem',
                fontWeight: 600,
              }}>
                📅 Rescheduled to {new Date(event.rescheduledTo).toLocaleString('en-US', {
                  weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
                  hour: 'numeric', minute: '2-digit',
                })}
              </div>
            )}
            
            {event.recurrenceRule && event.parentEventId === null && (
              <details style={{ marginBottom: 16 }}>
                <summary
                  onClick={e => { e.preventDefault(); setShowNextDates(!showNextDates); }}
                  style={{ cursor: 'pointer', fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-secondary)' }}
                >
                  📆 Next dates {showNextDates ? '▲' : '▼'}
                </summary>
                {showNextDates && (
                  <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 4 }}>
                    {nextDates.length === 0 ? (
                      <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Loading dates...</span>
                    ) : (
                      nextDates.map((nd, i) => (
                        <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.85rem' }}>
                          <span style={{ color: 'var(--text-secondary)' }}>
                            {new Date(nd.date).toLocaleDateString('en-US', {
                              weekday: 'short', month: 'short', day: 'numeric'
                            })}
                            {' '}
                            {new Date(nd.date).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}
                          </span>
                          {nd.isPersisted && nd.childEventId ? (
                            <Link href={`/events/${nd.childEventId}`} style={{ color: 'var(--accent-primary)', fontWeight: 500 }}>
                              Modified
                            </Link>
                          ) : (
                            <span style={{ color: 'var(--text-muted)' }}>Upcoming</span>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                )}
              </details>
            )}
            
            <div className={styles.titleRow}>
              <h1>{isEditing ? 'Editing Event' : event.title}</h1>
              <div className={styles.titleActions}>
                <Button onClick={() => navigator.clipboard.writeText(window.location.href)} className={styles.editBtn} variant="ghost" title="Copy link">🔗</Button>
                {isOwner && !isEditing && (
                  <>
                    <Button onClick={startEditing} className={styles.editBtn} variant="ghost">Edit</Button>
                    <Button onClick={confirmDelete} className={styles.deleteBtn} variant="danger" disabled={deleting}>
                      {deleting ? 'Deleting...' : 'Delete'}
                    </Button>
                  </>
                )}
              </div>
            </div>

            {isEditing ? (
              <>
                <EventFormFields
                  formData={editFormData}
                  onChange={(patch) => setEditFormData(prev => ({ ...prev, ...patch }))}
                  onSubmit={handleSave}
                  mode="edit"
                  saving={saving}
                  onCancel={() => setIsEditing(false)}
                  submitLabel="Save"
                />
              </>
            ) : (
              <>
                <p className={styles.author}>
                  by{' '}
                  <Link href={getUserProfileUrl({ id: event.userId, username: event.organizer?.username })} className={styles.authorLink}>
                    {event.userName || 'Unknown'}
                  </Link>
                  {event.organizer?.role && <RoleBadge role={event.organizer.role} />}
                </p>
                {event.projectTitle && (() => {
                  let href = ''
                  let icon = ''
                  if (event.projectId) { href = `/projects/${event.projectId}`; icon = '🚀' }
                  else if (event.groupId) { href = `/groups/${event.groupId}`; icon = '👥' }
                  else if (event.schoolId) { href = `/schools`; icon = '🏫' }
                  else if (event.shopId) { href = `/shops`; icon = '🏪' }
                  return href ? (
                    <p className={styles.projectRef}>{icon} From: <Link href={href} className={styles.projectLink}>{event.projectTitle}</Link></p>
                  ) : null
                })()}
                
                {event.imageUrl && (
                  <div className={styles.detailImageWrapper}>
                    <IpfsImage src={event.imageUrl} alt={event.title} width={800} height={400} className={styles.detailImage} style={{ width: '100%', height: 'auto' }} eager />
                  </div>
                )}

                {event.description && (
                  <>
                    <p className={styles.description}>{event.description}</p>
                    <TranslateButton text={event.description} />
                  </>
                )}

                {event.hashtags && event.hashtags.length > 0 && (
                  <div className={styles.hashtagList}>
                    {event.hashtags.map(tag => (
                      <Link key={tag} href={`/hashtag/${tag}`} className={styles.hashtagChip}>
                        #{tag}
                      </Link>
                    ))}
                  </div>
                )}

                <div className={styles.locationSection}>
                  <h3>📍 Location</h3>
                  {isOwner && event.gateLocation && (
                    <button
                      onClick={() => setPreviewAttendee(v => !v)}
                      style={{ marginBottom: 8, background: 'transparent', border: '1px solid var(--border-color)', borderRadius: 6, padding: '4px 10px', cursor: 'pointer', fontSize: '0.76rem' }}
                      aria-pressed={previewAttendee}
                    >
                      {previewAttendee ? '👁 Exit attendee preview' : '👁 View as attendee'}
                    </button>
                  )}
                  <p className={styles.locationType}>{event.location || 'Not specified'}</p>
                  {(() => {
                    const lockedForMe = event.isGated && !isOwner && !(event.myTicket?.paymentStatus === 'PAID' || (!event.isTicketed && event.joined))
                    const previewing = previewAttendee && isOwner && !!event.gateLocation
                    if (lockedForMe || previewing) {
                      return (
                        <div style={{ padding: '10px 14px', background: 'var(--bg-secondary)', borderRadius: 8, border: '1px dashed var(--border-color)', marginTop: 8 }}>
                          <div style={{ fontSize: '0.82rem', fontWeight: 600 }}>🔒 Exact address is private{previewing ? ' (attendee preview)' : ''}</div>
                          <p style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', margin: '4px 0 0' }}>
                            {event.isTicketed
                              ? 'Get a verified ticket to unlock the exact address.'
                              : 'RSVP to this event to unlock the exact address.'}
                          </p>
                        </div>
                      )
                    }
                    return (
                      <>
                        {event.locationDetails && (
                          <p className={styles.locationDetails}>{event.locationDetails}</p>
                        )}
                        {event.exactAddress && (
                          <p className={styles.locationDetails}>📮 {event.exactAddress}</p>
                        )}
                      </>
                    )
                  })()}
                </div>
              </>
            )}

            {event.latitude && event.longitude && !(previewAttendee && isOwner && event.gateLocation) && (
              <div className={styles.mapSection}>
                <h3>🗺️ Event Location</h3>
                <div className={styles.mapContainer} ref={detailMapWrapRef} style={{ position: 'relative' }}>
                  <MapContainer center={center} zoom={13} style={{ height: '100%', width: '100%', position: 'relative', zIndex: 1 }} ref={detailMapRef} zoomControl={false}>
                    <MapControls
                      mapRef={detailMapRef}
                      containerRef={detailMapWrapRef}
                      destination={{ lat: event.latitude, lng: event.longitude, title: event.title }}
                      openRouteSignal={navSignal}
                    />
                    <ThemedTileLayer />
                    <EntityMarker type="EVENT" position={[event.latitude, event.longitude]}>
                      <Popup>
                        <strong>{event.title}</strong>
                        <br />
                        {event.location}
                      </Popup>
                    </EntityMarker>
                  </MapContainer>
                </div>
              </div>
            )}

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', margin: '8px 0' }}>
              {event.eventDate && (
                <AddToCalendar params={{
                  title: event.title,
                  description: event.description || undefined,
                  location: event.location || undefined,
                  startTime: event.eventDate!,
                  endTime: event.endDate || event.eventDate!,
                }} label="Add to Calendar" />
              )}
              {event.latitude != null && event.longitude != null && (
                <button
                  type="button"
                  onClick={() => { setNavSignal(Date.now()); detailMapWrapRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }) }}
                  style={{ minHeight: 44, padding: '0 14px', borderRadius: 8, border: '1px solid var(--border-color)', background: 'transparent', color: 'inherit', cursor: 'pointer', fontSize: '0.85rem' }}
                >
                  🧭 Directions
                </button>
              )}
              {event.eventDate && userId && (
                <Button
                  variant="secondary"
                  disabled={savingToPlanner}
                  onClick={async () => {
                    setSavingToPlanner(true)
                    try {
                      if (savedToPlanner) {
                        const del = await fetch(`/api/user/events?sourceEventId=${event.id}`, { method: 'DELETE' })
                        if (del.ok) {
                          setSavedToPlanner(false)
                          success('Removed from My Planner')
                        } else { error('Failed to remove') }
                      } else {
                        const res = await fetch('/api/user/events', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({
                            title: event.title,
                            description: event.description || null,
                            startDate: event.eventDate,
                            endDate: event.endDate || event.eventDate,
                            location: event.location || null,
                            sourceEventId: event.id,
                          }),
                        })
                        if (res.ok) {
                          setSavedToPlanner(true)
                          success('Saved to My Planner — see Planner + Trips can link it')
                        } else {
                          const d = await res.json().catch(() => ({}))
                          error(d.error || 'Failed to save')
                        }
                      }
                    } catch { error('Failed to save') }
                    finally { setSavingToPlanner(false) }
                  }}
                >
                  {savingToPlanner ? 'Saving...' : savedToPlanner ? '✓ In My Planner (tap to remove)' : '🗓️ Save to My Planner'}
                </Button>
              )}
              <Link href="/dashboard/planning" className={styles.joinBtn} style={{ textDecoration: 'none', textAlign: 'center' }}>
                🗺️ Plan a trip around this
              </Link>
            </div>
            <div className={styles.joinActions}>
              {!isOwner && !event.joined && (
                <>
                  {event.maxJoiners === 0 || joinerCount < event.maxJoiners ? (
                    event.isTicketed ? (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                          <button onClick={() => setTicketQuantity(Math.max(1, ticketQuantity - 1))} className={styles.qtyBtn}>−</button>
                          <span style={{ minWidth: 24, textAlign: 'center', fontWeight: 600 }}>{ticketQuantity}</span>
                          <button onClick={() => setTicketQuantity(Math.min(10, ticketQuantity + 1))} className={styles.qtyBtn}>+</button>
                        </div>
                        <Button onClick={handlePurchaseTickets} variant="primary" className={styles.joinBtn}>
                          Request {ticketQuantity} Ticket{ticketQuantity > 1 ? 's' : ''} — ${(event.ticketPrice * ticketQuantity).toFixed(2)}
                        </Button>
                        {event.needsVolunteers && !event.isTicketed && (
                          <Button onClick={() => handleJoin('VOLUNTEER')} disabled={joining} variant="secondary" className={styles.volunteerBtn}>
                            🙋 Volunteer
                          </Button>
                        )}
                      </div>
                    ) : (
                      <div className={styles.joinButtonGroup}>
                        <Button onClick={() => handleJoin('ATTENDEE')} disabled={joining} className={styles.joinBtn} variant="primary">
                          {joining ? 'Processing...' : 'RSVP as Attendee'}
                        </Button>
                        {event.needsVolunteers && (
                          <Button onClick={() => handleJoin('VOLUNTEER')} disabled={joining} className={styles.volunteerBtn} variant="secondary">
                            🙋 Volunteer
                          </Button>
                        )}
                      </div>
                    )
                  ) : (
                    <span className={styles.fullBadge}>Event is Full</span>
                  )}
                </>
              )}
              {!isOwner && event.joined && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    {myTicket && (
                      <>
                        <span style={{
                          fontSize: '0.78rem', fontWeight: 600, padding: '4px 10px', borderRadius: 10,
                          background: myTicket.paymentStatus === 'PAID' ? '#22c55e20' : myTicket.paymentStatus === 'APPROVED' ? '#ef444420' : '#f59e0b20',
                          color: myTicket.paymentStatus === 'PAID' ? '#22c55e' : myTicket.paymentStatus === 'APPROVED' ? '#ef4444' : '#f59e0b',
                        }}>
                          {myTicket.paymentStatus === 'PAID' ? 'Confirmed' : myTicket.paymentStatus === 'APPROVED' ? 'Used' : 'Payment Pending'}
                        </span>
                        <Button onClick={() => setShowTicketQR(true)} variant="primary" className={styles.joinBtn}>
                          🎫 View My Ticket
                        </Button>
                      </>
                    )}
                    <Button onClick={handleLeave} disabled={joining} variant="secondary" className={styles.leaveBtn}>
                      {joining ? 'Processing...' : 'Leave Event'}
                    </Button>
                  </div>
                  {event.isVirtual && event.meetingLink && (myTicket?.paymentStatus === 'PAID' || !event.isTicketed) && (
                    <div style={{ padding: '10px 14px', background: '#e8f5e9', borderRadius: 8, border: '1px solid #c8e6c9' }}>
                      <div style={{ fontSize: '0.78rem', fontWeight: 600, color: '#2e7d32', marginBottom: 4 }}>
                        🔗 Meeting Link
                      </div>
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                        <code style={{ flex: 1, fontSize: '0.75rem', padding: '4px 8px', background: 'white', borderRadius: 4, wordBreak: 'break-all', fontFamily: 'monospace', color: '#333' }}>
                          {event.meetingLink}
                        </code>
                        <button onClick={() => { navigator.clipboard.writeText(event.meetingLink!) }}
                          style={{
                            padding: '4px 10px', background: '#2e7d32', color: 'white',
                            border: 'none', borderRadius: 4, fontSize: '0.72rem', fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap',
                          }}>
                          Copy
                        </button>
                      </div>
                      {event.eventDate && (
                        <div style={{ marginTop: 6 }}>
                          <AddToCalendar params={{
                            title: event.title,
                            description: event.description || undefined,
                            location: event.location || undefined,
                            meetingLink: event.meetingLink || undefined,
                            startTime: event.eventDate!,
                            endTime: event.endDate || event.eventDate!,
                          }} />
                        </div>
                      )}
                    </div>
                  )}
                  {event.isVirtual && event.isTicketed && myTicket && myTicket.paymentStatus !== 'PAID' && (
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', fontStyle: 'italic' }}>
                      Meeting link will be available once your payment is confirmed.
                    </div>
                  )}
                </div>
              )}
              {!isOwner && (
                <CollaborateButton entityType="EVENT" entityId={event.id} label="🤝 Propose Collab" variant="secondary" />
              )}
              {userId && (
                <PinToBoardButton
                  entityType="EVENT"
                  entityId={event.id}
                  entityTitle={event.title}
                  entityImage={event.imageUrl || undefined}
                  entityLatitude={!event.isGated ? (event.latitude || undefined) : undefined}
                  entityLongitude={!event.isGated ? (event.longitude || undefined) : undefined}
                  variant="secondary"
                  label="Pin to Board"
                />
              )}
              {isOwner && (
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8, width: '100%' }}>
                  <Button onClick={() => { loadInvitations(); setShowInviteModal(true) }} variant="secondary">
                    👥 Invite People
                  </Button>
                  {event.isTicketed && (
                    <>
                      <Button onClick={() => { loadTickets(); setShowTicketModal(true) }} variant="secondary">
                        🎟️ Manage Tickets ({tickets.length})
                      </Button>
                      {!event.isVirtual && (
                        <Button onClick={() => setShowTicketScan(true)} variant="secondary">
                          📷 Scan Tickets
                        </Button>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>

            {/* Invite Modal */}
            {showInviteModal && (
              <div className={styles.modalOverlay} onClick={() => setShowInviteModal(false)}>
                <div className={styles.modalContent} onClick={e => e.stopPropagation()}>
                  <div className={styles.modalHeader}>
                    <h3>Invite People</h3>
                    <button onClick={() => setShowInviteModal(false)} className={styles.modalClose}>✕</button>
                  </div>
                  <div className={styles.modalBody}>
                    <input
                      type="text" value={inviteSearch} onChange={e => handleSearchUsers(e.target.value)}
                      placeholder="Search users by name..."
                      className={styles.inviteSearch}
                    />
                    {searchingUsers && <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Searching...</p>}
                    {inviteResults.length > 0 && (
                      <div className={styles.inviteResults}>
                        {inviteResults.map(u => (
                          <div key={u.id} className={styles.inviteResultItem}
                            onClick={() => {
                              if (!selectedUsers.find(s => s.id === u.id)) {
                                setSelectedUsers([...selectedUsers, { id: u.id, name: u.name }])
                              }
                            }}
                          >
                            <span>{u.name || 'Unknown'}</span>
                            {selectedUsers.find(s => s.id === u.id) && <span>✓</span>}
                          </div>
                        ))}
                      </div>
                    )}
                    {selectedUsers.length > 0 && (
                      <div className={styles.selectedUsers}>
                        {selectedUsers.map(u => (
                          <span key={u.id} className={styles.selectedUserChip}>
                            {u.name} <button onClick={() => setSelectedUsers(selectedUsers.filter(s => s.id !== u.id))}>✕</button>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className={styles.modalFooter}>
                    <Button onClick={() => setShowInviteModal(false)} variant="ghost">Cancel</Button>
                    <Button onClick={handleSendInvites} disabled={selectedUsers.length === 0} variant="primary">
                      Send Invitations ({selectedUsers.length})
                    </Button>
                  </div>
                </div>
              </div>
            )}

            {/* Ticket Payment Modal (Buyer) */}
            {showPaymentModal && event && (
              <TicketPaymentModal
                eventId={event.id}
                eventTitle={event.title}
                organizerId={event.organizer?.id || event.userId}
                ticketPrice={event.ticketPrice}
                currency={event.currency}
                quantity={ticketQuantity}
                onClose={() => setShowPaymentModal(false)}
                onPurchased={handleTicketPurchased}
              />
            )}

            {/* Ticket Management Modal (Organizer) */}
            {showTicketModal && (
              <div className={styles.modalOverlay} onClick={() => setShowTicketModal(false)}>
                <div className={styles.modalContent} onClick={e => e.stopPropagation()}>
                  <div className={styles.modalHeader}>
                    <h3>Ticket Management</h3>
                    <button onClick={() => setShowTicketModal(false)} className={styles.modalClose}>✕</button>
                  </div>
                  <div className={styles.modalBody}>
                    {tickets.length === 0 ? (
                      <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>No tickets purchased yet.</p>
                    ) : (
                      <div className={styles.ticketList}>
                        {tickets.map(t => {
                          const statusColors: Record<string, string> = {
                            PENDING: '#f59e0b',
                            PAID: '#22c55e',
                            APPROVED: '#ef4444',
                            CANCELLED: '#ef4444',
                          }
                          return (
                          <div key={t.id} className={styles.ticketCard}>
                            <div className={styles.ticketInfo}>
                              <strong>{t.user.name || 'Unknown'}</strong>
                              <span className={styles.ticketMeta}>
                                Qty: {t.quantity} ·{' '}
                                <span style={{ color: statusColors[t.paymentStatus] || '#666', fontWeight: 600 }}>
                                  {t.paymentStatus}
                                </span>
                                {t.selectedCurrency && <span> · {t.selectedCurrency}</span>}
                              </span>
                              <code className={styles.ticketCode}>Code: {t.ticketCode.slice(0, 8)}...</code>
                              {t.selectedAddress && (
                                <code className={styles.ticketCode}>To: {t.selectedAddress.slice(0, 10)}...{t.selectedAddress.slice(-6)}</code>
                              )}
                              {t.txHash && (
                                <code className={styles.ticketCode}>TX: {t.txHash.slice(0, 10)}...{t.txHash.slice(-6)}</code>
                              )}
                              {t.paymentNote && (
                                <span className={styles.ticketMeta}>Note: {t.paymentNote}</span>
                              )}
                            </div>
                            <div className={styles.ticketActions}>
                              {t.paymentStatus === 'PENDING' && (
                                <button onClick={() => handleTicketAction(t.id, 'mark-paid')} disabled={updatingTicket === t.id} className={styles.ticketActionBtn}>Mark Paid</button>
                              )}
                              {t.paymentStatus === 'PAID' && !event.isVirtual && (
                                <button onClick={() => handleTicketAction(t.id, 'approve')} disabled={updatingTicket === t.id} className={styles.ticketActionBtn}>Approve</button>
                              )}
                              {t.paymentStatus === 'APPROVED' && (
                                <span className={styles.verifiedBadge}>✅ Approved</span>
                              )}
                              {!['APPROVED', 'CANCELLED'].includes(t.paymentStatus) && (
                                <button onClick={() => handleTicketAction(t.id, 'cancel')} disabled={updatingTicket === t.id} className={styles.ticketActionBtnDanger}>Cancel</button>
                              )}
                            </div>
                          </div>
                          )
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {event.needsVolunteers && event.volunteerDescription && (
              <div className={styles.volunteerSection}>
                <h3>🙋 Volunteer Opportunities</h3>
                <p>{event.volunteerDescription}</p>
                {event.volunteerRoles && event.volunteerRoles.length > 0 && (
                  <div className={styles.volunteerRoles}>
                    {event.volunteerRoles.map((role, i) => (
                      <span key={i} className={styles.volRoleBadge}>{role}</span>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        <div className={styles.sidebar}>
          <div className={styles.statsCard}>
            <h3>Event Stats</h3>
            <div className={styles.stat}>
              <span>👥 Attendees</span>
              <span>{joinerCount} {event.maxJoiners > 0 ? `/ ${event.maxJoiners}` : ''}</span>
            </div>
            {event.eventDate && (
              <div className={styles.stat}>
                <span>📅 Date</span>
                <span>{new Date(event.eventDate).toLocaleDateString()}</span>
              </div>
            )}
            {event.location && (
              <div className={styles.stat}>
                <span>📍 Location</span>
                <span>{event.location}</span>
              </div>
            )}
            {event.isTicketed && (
              <div className={styles.stat}>
                <span>🎟️ Ticket</span>
                <span>${event.ticketPrice} {event.currency}</span>
              </div>
            )}
            {event.needsVolunteers && (
              <div className={styles.stat}>
                <span>🙋 Volunteers</span>
                <span>{event.joiners.filter(j => j.role === 'VOLUNTEER').length} signed up</span>
              </div>
            )}
          </div>

          {event.acceptsDonations && (
            <div className={styles.donationCard}>
              <h3>Donations Accepted</h3>
              {(() => {
                let addrs: DonationAddr[] = []
                if (event.donationAddresses) {
                  try { const p = JSON.parse(event.donationAddresses); if (Array.isArray(p)) addrs = p } catch {}
                }
                if (addrs.length > 0) return addrs.map(da => {
                  const shortAddr = da.address.length > 20 ? da.address.slice(0, 10) + '...' + da.address.slice(-8) : da.address
                  return (
                    <div key={da.id || da.address} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', borderBottom: '1px solid var(--border-color)' }}>
                      <Image src={`/crypto-logos/${CRYPTO_LOGOS[da.currency] || 'crypto.svg'}`} alt="" width={20} height={20} style={{ borderRadius: '50%' }} />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: '0.8rem', fontWeight: 600 }}>{da.label || da.currency}</div>
                        <code style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', wordBreak: 'break-all' }}>{shortAddr}</code>
                      </div>
                      <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
                        <Button className={styles.copyDonationBtn} variant="ghost" onClick={() => { navigator.clipboard.writeText(da.address); setCopiedDonation(true); setTimeout(() => setCopiedDonation(false), 2000) }}>
                          {copiedDonation ? 'Copied' : 'Copy'}
                        </Button>
                        <Button className={styles.copyDonationBtn} variant="ghost" onClick={() => setQrOpen(da.address)}>QR</Button>
                      </div>
                    </div>
                  )
                })
                if (event.donationAddress) return (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '4px 0' }}>
                    <Image src={`/crypto-logos/${CRYPTO_LOGOS[event.donationCurrency || 'XMR'] || 'crypto.svg'}`} alt="" width={20} height={20} style={{ borderRadius: '50%' }} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: '0.8rem', fontWeight: 600 }}>{event.donationCurrency || 'XMR'}</div>
                      <code style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', wordBreak: 'break-all' }}>{event.donationAddress.length > 20 ? event.donationAddress.slice(0, 10) + '...' + event.donationAddress.slice(-8) : event.donationAddress}</code>
                    </div>
                    <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
                      <Button className={styles.copyDonationBtn} variant="ghost" onClick={() => { navigator.clipboard.writeText(event.donationAddress || ''); setCopiedDonation(true); setTimeout(() => setCopiedDonation(false), 2000) }}>
                        {copiedDonation ? 'Copied' : 'Copy'}
                      </Button>
                      <Button className={styles.copyDonationBtn} variant="ghost" onClick={() => setQrOpen(event.donationAddress || '')}>QR</Button>
                    </div>
                  </div>
                )
                return null
              })()}
              <p className={styles.donationHint}>Send private money to any address above to support</p>
            </div>
          )}
          {qrOpen && (() => {
            let addrs: DonationAddr[] = []
            if (event?.donationAddresses) {
              try { const p = JSON.parse(event.donationAddresses); if (Array.isArray(p)) addrs = p } catch {}
            }
            const addr = addrs.find(a => a.address === qrOpen)
            return (
              <QRCodeModal isOpen={true} onClose={() => setQrOpen(null)} currency={addr?.currency || event?.donationCurrency || 'XMR'} address={qrOpen} />
            )
          })()}

          {isOwner && joinerCount > 0 && (
            <div className={styles.joinersCard}>
              <Button 
                className={styles.ownerToggle}
                variant="ghost"
                onClick={() => setShowJoiners(!showJoiners)}
              >
                <h3>👥 Attendees ({joinerCount})</h3>
                <span>{showJoiners ? '▼' : '▶'}</span>
              </Button>
              
               {showJoiners && (
                <div className={styles.joinerList}>
                  {event.joiners.map((j, i) => (
                    <div key={`${j.id}-${i}`} className={styles.joinerItem}>
                      <Link href={getUserProfileUrl({ id: j.userId, username: j.user.username })} className={styles.joinerLink}>
                        <span className={styles.joinerName}>
                          {j.user.name || j.user.email || `User ${i + 1}`}
                        </span>
                        {j.role === 'VOLUNTEER' && (
                          <span className={styles.volRoleBadgeSmall}>🙋</span>
                        )}
                        {j.user.role && j.user.role !== 'USER' && (
                          <span className={styles.joinerRoleBadge}><RoleBadge role={j.user.role} /></span>
                        )}
                        {j.user.userClass && (
                          <span className={styles.joinerClass}>{j.user.userClass.split(',')[0].trim()}</span>
                        )}
                      </Link>
                      <Link href={`/messages?user=${j.userId}`} className={styles.messageBtn}>
                        💬
                      </Link>
                    </div>
                  ))}
                </div>
              )}

              {showJoiners && (
                <div className={styles.bulkMessageSection}>
                  <h4>📢 Send Message to All</h4>
                  <textarea
                    value={bulkMessage}
                    onChange={(e) => setBulkMessage(e.target.value)}
                    placeholder="Type your message to all attendees..."
                    rows={3}
                    className={styles.bulkTextarea}
                  />
                  <Button
                    onClick={handleBulkMessage}
                    disabled={sendingBulk || !bulkMessage.trim()}
                    className={styles.bulkSendBtn}
                    variant="primary"
                  >
                    {sendingBulk ? 'Sending...' : 'Send to All'}
                  </Button>
                  {bulkSuccess && (
                    <p className={styles.bulkSuccess}>{bulkSuccess}</p>
                  )}
                </div>
              )}
            </div>
          )}

           {!isOwner && joinerCount > 0 && (
            <div className={styles.joinersCard}>
              <h3>Joined ({joinerCount})</h3>
              <div className={styles.joinerList}>
                {event.joiners.slice(0, 10).map((j, i) => (
                  <Link key={`${j.id}-${i}`} href={getUserProfileUrl({ id: j.userId, username: j.user.username })} className={styles.joinerBadgeLink}>
                    <span className={styles.joinerBadge}>
                      {j.user.name || j.user.email || `User ${i + 1}`}
                      {j.role === 'VOLUNTEER' && ' 🙋'}
                    </span>
                    {j.user.role && j.user.role !== 'USER' && (
                      <span className={styles.badgeDot} title={j.user.role}></span>
                    )}
                  </Link>
                ))}
                {joinerCount > 10 && (
                  <span className={styles.joinerBadge}>
                    +{joinerCount - 10} more
                  </span>
                )}
              </div>
            </div>
          )}

          <div className={styles.statsCard}>
            <EntityActions
              entityType="EVENT"
              entityId={event.id}
              title={event.title}
              authorId={event.userId}
              variant="bar"
            />
          </div>
        </div>
      </div>

      <ConfirmDialog
        isOpen={confirmDeleteModal}
        onClose={() => setConfirmDeleteModal(false)}
        onConfirm={handleDeleteConfirmed}
        title="Delete Event"
        message="Are you sure you want to delete this event? This action cannot be undone."
        confirmLabel="Delete"
        variant="danger"
      />

      {showTicketQR && myTicket && (
        <TicketQRModal
          ticketCode={myTicket.ticketCode}
          onClose={() => setShowTicketQR(false)}
        />
      )}

      {showTicketScan && event && (
        <TicketScanModal
          eventId={event.id}
          onClose={() => setShowTicketScan(false)}
        />
      )}

      <LinkedItemsSection
        entityType="EVENT"
        entityId={event?.id || ''}
        currentUserId={userId}
      />

      {relatedEvents.length > 0 && (
        <div className={styles.relatedSection}>
          <h2 className={styles.relatedTitle}>More Events</h2>
          <div className={styles.relatedGrid}>
            {relatedEvents.map(re => (
              <Link key={re.id} href={`/events/${re.id}`} className={styles.relatedCard}>
                {re.imageUrl && (
                  <div className={styles.relatedCardImage}>
                    <IpfsImage src={re.imageUrl} alt={re.title} width={300} height={120} style={{ objectFit: 'cover', width: '100%' }} thumbWidth={512} />
                  </div>
                )}
                <div className={styles.relatedCardBody}>
                  {re.eventCategory && <span className={styles.relatedCardType}>{re.eventCategory}</span>}
                  <span className={styles.relatedCardTitle}>{re.title}</span>
                  {re.eventDate && <span className={styles.relatedCardDate}>{new Date(re.eventDate).toLocaleDateString()}</span>}
                </div>
              </Link>
            ))}
          </div>
        </div>
      )}
      {relatedLoading && (
        <div className={styles.relatedSection}>
          <h2 className={styles.relatedTitle}>More Events</h2>
          <div className={styles.relatedGrid}>
            {[1,2,3].map(i => (
              <div key={i} className={styles.relatedCard}>
                <Skeleton height="120px" borderRadius="8px 8px 0 0" />
                <div className={styles.relatedCardBody}>
                  <Skeleton width="40%" height="0.75rem" />
                  <Skeleton width="80%" height="0.9rem" />
                  <Skeleton width="50%" height="0.75rem" />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

export default function PublicEventPage() {
  return (
    <ErrorBoundary>
      <Suspense fallback={<Loading size="medium" />}>
        <EventDetailContent />
      </Suspense>
    </ErrorBoundary>
  )
}