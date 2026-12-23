'use client'

import { useState, useEffect } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useSession } from 'next-auth/react'
import styles from './page.module.css'
import CollaborateButton from '@/components/CollaborateButton'
import IpfsImage from '@/components/IpfsImage'
import GoalCurrencySelect from '@/components/GoalCurrencySelect'
import PinToBoardButton from '@/components/PinToBoardButton'
import Button from '@/components/ui/Button'
import { useSiteSettings } from '@/hooks/useSiteSettings'
import { useToast } from '@/context/ToastContext'
import Rating from '@/components/Rating'
import { getUserProfileUrl, humanizeEnum } from '@/lib/utils'
import { MakeOfferModal } from '@/components/MakeOfferModal'
import { ComingSoonModal } from '@/components/ComingSoonModal'
import EntityActions from '@/components/EntityActions'
import BookAppointmentModal from '@/components/BookAppointmentModal'
import { AppointmentSettings } from '@/components/listings/AppointmentSettings'
import { FieldListEditor } from '@/components/listings/FieldListEditor'
import FormFieldInput, { fieldDefaultValue, isFieldAnswered } from '@/components/listings/FormFieldInput'
import type { FormField } from '@/types/service'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import ShareBar from '@/components/ShareBar'
import ViewCount from '@/components/ViewCount'
import { useRecordView } from '@/hooks/useRecordView'
import Breadcrumbs from '@/components/Breadcrumbs'
import RoleBadge from '@/components/RoleBadge'
import { getCryptoPrices } from '@/lib/prices'
import { CRYPTO_LOGOS } from '@/lib/constants'
import { useDonationAddresses } from '@/hooks/useDonationAddresses'
import DonationAddressPicker from '@/components/DonationAddressPicker'
import { hydrateDonationAddresses, serializeDonationAddresses, donationAddressesToLegacy } from '@/lib/donations'
import type { DonationAddr } from '@/types/product'

import TranslateButton from '@/components/TranslateButton'
import Skeleton from '@/components/Skeleton'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import LinkedItemsSection from '@/components/LinkedItemsSection'
import { MapContainer, Popup } from '@/components/LeafletComponents'
import ThemedTileLayer from '@/components/ThemedTileLayer'
import EntityMarker from '@/components/EntityMarker'

interface Product {
  id: string
  title: string
  description: string | null
  price: number | null
  type: string
  category: string | null
  condition: string | null
  location: string | null
  locationDetails: string | null
  latitude: number | null
  longitude: number | null
  isGlobal: boolean
  travelsWithOwner?: boolean
  effectiveLocation?: string | null
  effectiveLatitude?: number | null
  effectiveLongitude?: number | null
  ownerTraveling?: boolean
  imageUrl: string | null
  userId: string
  user: {
    id: string
    name: string | null
    email: string
    shopSlug: string | null
    role: string
    userClass: string | null
  }
  createdAt: string
  acceptsRequests: boolean
  acceptsOffers: boolean
  requestPrice: number | null
  acceptsDonations: boolean
  donationAddress: string | null
  donationCurrency: string | null
  sellerPayoutAddress: string | null
  sellerCryptoCurrency: string | null
  rentalDaily: number | null
  rentalWeekly: number | null
  rentalMonthly: number | null
  rentalDeposit: number | null
  rentalMinDays: number
  rentalMaxDays: number | null
  rentalAvailable: boolean
  acceptsAppointments: boolean
  appointmentDuration?: number | null
  appointmentLeadTime?: number | null
  appointmentLocation?: string | null
  appointmentMeetingLink?: string | null
  appointmentFormFields?: FormField[] | null
  customizationFields?: FormField[] | null
  hashtags?: { id: string; tag?: string; hashtag?: { id: string; tag: string } }[]
  viewCount?: number
}

interface ProjectData {
  id: string
  title: string
  status: string
}

interface ProjectData {
  id: string
  title: string
}

const CRYPTO_DISPLAY = [
  { symbol: 'XMR', decimals: 4, fallback: 165 },
  { symbol: 'XTM', decimals: 4, fallback: 0.06 },
  { symbol: 'ZANO', decimals: 4, fallback: 0.50 },
  { symbol: 'FUSD', decimals: 2, fallback: 1 },
]

function computeRentalPrice(p: { rentalDaily: number | null; rentalWeekly: number | null; rentalMonthly: number | null; rentalDeposit: number | null }, days: number): number | null {
  const daily = p.rentalDaily
  if (!daily || days <= 0) return null
  let total = 0
  let remaining = days
  if (p.rentalMonthly && remaining >= 30) {
    const months = Math.floor(remaining / 30)
    total += months * p.rentalMonthly
    remaining -= months * 30
  }
  if (p.rentalWeekly && remaining >= 7) {
    const weeks = Math.floor(remaining / 7)
    total += weeks * p.rentalWeekly
    remaining -= weeks * 7
  }
  total += remaining * daily
  if (p.rentalDeposit) total += p.rentalDeposit
  return total
}

export default function ProductDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { data: session } = useSession()
  const { settings } = useSiteSettings()
  const { success, error, warning, info } = useToast()
  const router = useRouter()
  const [product, setProduct] = useState<Product | null>(null)
  const [loading, setLoading] = useState(true)
  const [isOwner, setIsOwner] = useState(false)
  const [isEditing, setIsEditing] = useState(false)
  const [sellerShop, setSellerShop] = useState<{hasShop: boolean, shopSlug?: string, shopName?: string} | null>(null)
  const [editData, setEditData] = useState({
    title: '',
    description: '',
    price: '',
    type: 'PRODUCT',
    category: '',
    condition: '',
    location: '',
    locationDetails: '',
    isGlobal: false,
    published: true,
    acceptsOffers: true,
    acceptsRequests: false,
    acceptsDonations: false,
    selectedDonationAddrs: [] as DonationAddr[],
    sellerPayoutAddress: '',
    sellerCryptoCurrency: 'XMR',
    rentalDaily: '',
    rentalWeekly: '',
    rentalMonthly: '',
    rentalDeposit: '',
    rentalMinDays: 1,
    rentalMaxDays: '',
    rentalAvailable: true,
    acceptsAppointments: false,
    appointmentDuration: '',
    appointmentLeadTime: '',
    appointmentLocation: '',
    appointmentMeetingLink: '',
    appointmentFormFields: [] as FormField[],
    customizationFields: [] as FormField[],
  })
  const userDonationAddrs = useDonationAddresses()
  const [saving, setSaving] = useState(false)
  const [resolvedParams, setResolvedParams] = useState<{ id: string } | null>(null)
  const [showProjectModal, setShowPlanModal] = useState(false)
  const [projects, setProjects] = useState<ProjectData[]>([])
  const [selectedProject, setSelectedPlan] = useState('')
  const [addingToProject, setAddingToPlan] = useState(false)
  const [showRequestModal, setShowRequestModal] = useState(false)
  const [requestTitle, setRequestTitle] = useState('')
  const [requestDesc, setRequestDesc] = useState('')
  const [requestGoal, setRequestGoal] = useState('')
  const [requestCurrency, setRequestCurrency] = useState('FUSD')
  const [requestLoading, setRequestLoading] = useState(false)
  const [showEscrowModal, setShowEscrowModal] = useState(false)
  const [escrowLoading, setEscrowLoading] = useState(false)
  const [orderQty, setOrderQty] = useState(1)
  const [rentalStart, setRentalStart] = useState('')
  const [rentalEnd, setRentalEnd] = useState('')
  const [customAnswers, setCustomAnswers] = useState<Record<string, string>>({})
  const [courierServices, setCourierServices] = useState<{id: string, name: string, basePrice: number}[]>([])
  const [selectedCourier, setSelectedCourier] = useState('')
  const [deliveryAddress, setDeliveryAddress] = useState('')
  const [showFundingModal, setShowFundingModal] = useState(false)
  const [fundAmount, setFundAmount] = useState('')
  const [fundingLoading, setFundingLoading] = useState(false)
  const [currentFunding, setCurrentFunding] = useState(0)
  const [fetchError, setFetchError] = useState<string | null>(null)
  const [showOfferModal, setShowOfferModal] = useState(false)
  const [showCartModal, setShowCartModal] = useState(false)
  const [showAppointmentModal, setShowAppointmentModal] = useState(false)
  const [showEscrowComingSoon, setShowEscrowComingSoon] = useState(false)
  const [showMessageModal, setShowMessageModal] = useState(false)
  const [messageContent, setMessageContent] = useState('')
  const [messageSending, setMessageSending] = useState(false)
  const [messageSent, setMessageSent] = useState(false)
  const [mapExpanded, setMapExpanded] = useState(false)

  // Effective location: listings opted into "travels with me" sit at the
  // owner's current passport location while the owner is traveling.
  const ownerTraveling = product?.ownerTraveling === true
  const effectiveLocation = product?.effectiveLocation ?? null
  const mapLat = ownerTraveling ? (product?.effectiveLatitude ?? product?.latitude ?? null) : (product?.latitude ?? null)
  const mapLng = ownerTraveling ? (product?.effectiveLongitude ?? product?.longitude ?? null) : (product?.longitude ?? null)
  const showLocationMap = product != null && !product.isGlobal && mapLat != null && mapLng != null
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [cryptoPrices, setCryptoPrices] = useState<Record<string, number>>({})
  const [relatedProducts, setRelatedProducts] = useState<Product[]>([])
  const [relatedLoading, setRelatedLoading] = useState(false)

  useEffect(() => {
    getCryptoPrices().then(prices => {
      const map: Record<string, number> = {}
      for (const p of prices) map[p.symbol] = p.price
      setCryptoPrices(map)
    }).catch(() => {})
  }, [])

  useEffect(() => {
    params.then(setResolvedParams).catch(() => {})
  }, [params])

  useEffect(() => {
    if (!resolvedParams) return
    setFetchError(null)
    
    fetch(`/api/products/${resolvedParams.id}`)
      .then(res => {
        if (res.status === 404) {
          throw new Error('not-found')
        }
        if (!res.ok) {
          return res.json().catch(() => ({ error: 'Failed to fetch product' })).then(data => {
            throw new Error(data.error || 'Request failed')
          })
        }
        return res.json()
      })
      .then(data => {
        setProduct(data)
        setEditData({
          title: data.title,
          description: data.description || '',
          price: data.price?.toString() || '',
          type: data.type,
          category: data.category || '',
          condition: data.condition || '',
          location: data.location || '',
          locationDetails: data.locationDetails || '',
          isGlobal: data.isGlobal,
          published: data.published,
          acceptsOffers: data.acceptsOffers ?? true,
          acceptsRequests: data.acceptsRequests ?? false,
          acceptsDonations: data.acceptsDonations ?? false,
          selectedDonationAddrs: hydrateDonationAddresses(data.donationAddress, data.donationCurrency, data.donationAddresses),
          sellerPayoutAddress: data.sellerPayoutAddress || '',
          sellerCryptoCurrency: data.sellerCryptoCurrency || 'XMR',
          rentalDaily: data.rentalDaily?.toString() || '',
          rentalWeekly: data.rentalWeekly?.toString() || '',
          rentalMonthly: data.rentalMonthly?.toString() || '',
          rentalDeposit: data.rentalDeposit?.toString() || '',
          rentalMinDays: data.rentalMinDays || 1,
          rentalMaxDays: data.rentalMaxDays?.toString() || '',
          rentalAvailable: data.rentalAvailable ?? true,
          acceptsAppointments: data.acceptsAppointments ?? false,
          appointmentDuration: data.appointmentDuration?.toString() || '',
          appointmentLeadTime: data.appointmentLeadTime?.toString() || '',
          appointmentLocation: data.appointmentLocation || '',
          appointmentMeetingLink: data.appointmentMeetingLink || '',
          appointmentFormFields: Array.isArray(data.appointmentFormFields)
            ? data.appointmentFormFields.map((ff: FormField) => ({ label: String(ff.label), type: (ff.type as FormField['type']) || 'text', required: ff.required === true, options: Array.isArray(ff.options) && ff.options.length > 0 ? ff.options : null }))
            : [],
          customizationFields: Array.isArray(data.customizationFields)
            ? data.customizationFields.map((ff: FormField) => ({ label: String(ff.label), type: (ff.type as FormField['type']) || 'text', required: ff.required === true, options: Array.isArray(ff.options) && ff.options.length > 0 ? ff.options : null }))
            : [],
        })
        fetch(`/api/user/shop?userId=${data.user.id}`)
          .then(r => {
            if (!r.ok) throw new Error('Failed to fetch shop')
            return r.json()
          })
          .then(shop => setSellerShop(shop?.data || shop))
        setLoading(false)
        if (data.category) {
          setRelatedLoading(true)
          fetch(`/api/products?category=${encodeURIComponent(data.category)}&limit=5`)
            .then(res => res.json())
            .then(related => {
              const items = Array.isArray(related?.products) 
                ? related.products.filter((p: Product) => p.id !== data.id).slice(0, 4)
                : []
              setRelatedProducts(items)
              setRelatedLoading(false)
            })
            .catch(() => setRelatedLoading(false))
        }
      })
      .catch((err) => {
        if (err.message === 'not-found') {
          setFetchError('Product not found')
        } else {
          setFetchError(err instanceof Error ? err.message : 'Failed to load product')
        }
        setLoading(false)
      })
  }, [resolvedParams])

  useEffect(() => {
    if (session?.user?.id && product) {
      setIsOwner(session.user.id === product.user.id)
    }
  }, [session, product])

  useEffect(() => {
    if (showProjectModal) {
      fetch('/api/projects')
        .then(res => {
          if (!res.ok) {
            return res.json().catch(() => ({ error: 'Failed to fetch projects' })).then(data => {
              throw new Error(data.error || 'Request failed')
            })
          }
          return res.json()
        })
        .then(data => {
          const userPlans = Array.isArray(data) ? data.filter((p: ProjectData) => p.status === 'ACTIVE') : []
          setProjects(userPlans)
        })
    }
  }, [showProjectModal])

  useRecordView('product', product?.id || '')

  const handleMakeRequest = async () => {
    if (!requestTitle.trim() || !product) return
    setRequestLoading(true)

    try {
      const res = await fetch('/api/requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: requestTitle || `Wanted: ${product.title}`,
          description: requestDesc || `Looking for: ${product.title}`,
          productId: product.id,
          goalAmount: requestGoal ? parseFloat(requestGoal) : (product.price || 0),
          payoutCurrency: requestCurrency,
          isPublic: true
        })
      })

      if (res.ok) {
        success('Request posted! Request is now live for community funding.')
        setShowRequestModal(false)
        setRequestTitle('')
        setRequestDesc('')
        setRequestGoal('')
      } else {
        const err = await res.json()
        error(err.error || 'Failed to post request')
      }
    } catch (err) {
      console.error(err)
    } finally {
      setRequestLoading(false)
    }
  }

  const handleAddToProject = async () => {
    if (!selectedProject || !product) return
    setAddingToPlan(true)

    try {
      const res = await fetch('/api/requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: `Request: ${product.title}`,
          description: `Request for product: ${product.title}`,
          projectId: selectedProject,
          productId: product.id
        })
      })

      if (res.ok) {
        success('Added to project!')
        setShowPlanModal(false)
        setSelectedPlan('')
      } else {
        const err = await res.json()
        error(err.error || 'Failed to add to project')
      }
    } catch (err) {
      console.error(err)
    } finally {
      setAddingToPlan(false)
    }
  }

  const handleDirectCheckout = async () => {
    if (!product || !session?.user) {
      info('Please sign in to place an order')
      return
    }
    const requiredMissing = (product.customizationFields || [])
      .filter(f => f.required && !isFieldAnswered(f, customAnswers[f.label] || ''))
    if (requiredMissing.length > 0) {
      error(`Please answer: ${requiredMissing.map(f => f.label).join(', ')}`)
      return
    }

    let rentalAmount: number | null = null
    if (product.type === 'RENTAL') {
      if (!rentalStart || !rentalEnd) {
        error('Please select rental start and end dates')
        return
      }
      const start = new Date(rentalStart)
      const end = new Date(rentalEnd)
      if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
        error('Please select a valid rental window')
        return
      }
      const days = Math.round((end.getTime() - start.getTime()) / 86400000)
      if (product.rentalMinDays && days < product.rentalMinDays) {
        error(`Minimum rental period is ${product.rentalMinDays} day${product.rentalMinDays > 1 ? 's' : ''}`)
        return
      }
      if (product.rentalMaxDays && days > product.rentalMaxDays) {
        error(`Maximum rental period is ${product.rentalMaxDays} days`)
        return
      }
      rentalAmount = computeRentalPrice(product, days)
      if (!rentalAmount) {
        error('This rental has no daily, weekly, or monthly price set')
        return
      }
    }

    setEscrowLoading(true)
    try {
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sellerId: product.user.id,
          amount: product.type === 'RENTAL'
            ? (rentalAmount ?? 0)
            : (product.price == null ? Number(product.price) || 0 : Number(product.price) * orderQty),
          productId: product.id,
          description: product.type === 'RENTAL'
            ? `Rental: ${product.title} (${rentalStart} → ${rentalEnd})`
            : `Purchase: ${product.title}`,
          quantity: product.type === 'RENTAL' || product.price == null ? 1 : orderQty,
          customizationAnswers: (product.customizationFields || []).map(f => ({
            label: f.label,
            value: customAnswers[f.label] != null ? String(customAnswers[f.label]) : fieldDefaultValue(f)
          })),
          rentalStart: product.type === 'RENTAL' ? new Date(rentalStart).toISOString() : undefined,
          rentalEnd: product.type === 'RENTAL' ? new Date(rentalEnd).toISOString() : undefined,
          sellerPayoutAddress: product.sellerPayoutAddress,
          sellerPayoutCurrency: product.sellerCryptoCurrency,
          courierServiceId: selectedCourier || null,
          deliveryAddress: selectedCourier ? (deliveryAddress || null) : null
        })
      })
      if (res.ok) {
        success('Order created! Pay the seller directly, then mark it as paid from your Orders.')
        setShowEscrowModal(false)
        router.push('/orders')
      } else {
        const err = await res.json()
        error(err.error || 'Failed to create order')
      }
    } catch (err) {
      console.error(err)
    } finally {
      setEscrowLoading(false)
    }
  }

  const handleFundRequest = async () => {
    if (!product || !session?.user || !fundAmount || parseFloat(fundAmount) <= 0) {
      warning('Please enter a valid amount')
      return
    }
    setFundingLoading(true)
    try {
      const res = await fetch('/api/products/fund', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          productId: product.id,
          amount: parseFloat(fundAmount)
        })
      })
      if (res.ok) {
        const data = await res.json()
        setCurrentFunding(data.currentFunding)
        success('Thank you for your contribution!')
        setShowFundingModal(false)
        setFundAmount('')
      } else {
        const err = await res.json()
        error(err.error || 'Failed to contribute')
      }
    } catch (err) {
      console.error(err)
    } finally {
      setFundingLoading(false)
    }
  }

  const openCheckoutModal = async () => {
    if (!settings.enableCheckout) {
      setShowEscrowComingSoon(true)
      return
    }
    if (!session?.user) {
      info('Please sign in to place an order')
      return
    }
    try {
      const res = await fetch('/api/courier')
      if (res.ok) {
        const data = await res.json()
        setCourierServices(data)
      }
    } catch (err) {
      console.error(err)
    }
    setShowEscrowModal(true)
    setOrderQty(1)
    setCustomAnswers({})
  }

  const handleSave = async () => {
    if (!product) return
    setSaving(true)

    try {
      const { selectedDonationAddrs, ...rest } = editData
      const legacy = donationAddressesToLegacy(editData.acceptsDonations ? selectedDonationAddrs : [])
      const res = await fetch(`/api/products/${product.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...rest,
          ...legacy,
          donationAddresses: editData.acceptsDonations ? serializeDonationAddresses(selectedDonationAddrs) : null,
        })
      })

      if (res.ok) {
        const updated = await res.json()
        setProduct(updated)
        setIsEditing(false)
      } else {
        error('Failed to update')
      }
    } catch (err) {
      console.error(err)
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async () => {
    if (!product) return
    try {
      const res = await fetch(`/api/products/${product.id}`, { method: 'DELETE' })
      if (res.ok) {
        router.push('/products')
      } else {
        error('Failed to delete')
      }
    } catch {
      error('Failed to delete')
    }
  }

  const handleSendMessage = async () => {
    if (!product || !messageContent.trim()) return
    setMessageSending(true)
    try {
      const res = await fetch('/api/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ receiverId: product.user.id, content: messageContent })
      })
      if (res.ok) {
        success('Message sent!')
        setMessageSent(true)
        setMessageContent('')
      } else {
        error('Failed to send message')
      }
    } catch {
      error('Failed to send message')
    } finally {
      setMessageSending(false)
    }
  }

  if (loading) {
    return <Skeleton width="100%" height="2rem" />
  }

  if (fetchError) {
    return <div className={styles.error}>{fetchError}</div>
  }

  if (!product) {
    return <div className={styles.error}>Product not found</div>
  }

  return (
    <ErrorBoundary>
      <div className={styles.page}>
      <Breadcrumbs items={
        product.type === 'RENTAL'
          ? [
              { label: 'Home', href: '/' },
              { label: 'Rentals', href: '/rentals' },
              { label: product.title },
            ]
          : [
              { label: 'Home', href: '/' },
              { label: 'Marketplace', href: '/products' },
              { label: product.title },
            ]
      } />
      <ShareBar entityType="PRODUCT" title={product.title} description={product.description} image={product.imageUrl} variant="compact" />

      <div className={styles.content}>
        <div className={styles.main}>
          {product.imageUrl && (
            <div className={styles.imageContainer}>
              <IpfsImage src={product.imageUrl} alt={product.title} className={styles.image} eager />
            </div>
          )}

          {isEditing ? (
            <div className={styles.editForm}>
              <div className="form-group">
                <label htmlFor="title">Title</label>
                <input
                  type="text"
                  value={editData.title}
                  onChange={e => setEditData({...editData, title: e.target.value})}
                 id="title"/>
              </div>
              <div className="form-group">
                <label htmlFor="description">Description</label>
                <textarea
                  value={editData.description}
                  onChange={e => setEditData({...editData, description: e.target.value})}
                  rows={4}
                 id="description"/>
              </div>
              <div className="form-row">
                <div className="form-group">
                  <label htmlFor="type">Type</label>
                  <select
                    value={editData.type}
                    onChange={e => setEditData({...editData, type: e.target.value})}
                   id="type">
                    <option value="PRODUCT">Product</option>
                    <option value="RENTAL">Rental</option>
                  </select>
                </div>
                {editData.type !== 'RENTAL' && (
                  <div className="form-group">
                    <label htmlFor="price">Price</label>
                    <input
                      type="number"
                      value={editData.price}
                      onChange={e => setEditData({...editData, price: e.target.value})}
                      step="0.01"
                     id="price"/>
                  </div>
                )}
              </div>
              <div className="form-row">
                <div className="form-group">
                  <label htmlFor="category">Category</label>
                  <input
                    type="text"
                    value={editData.category}
                    onChange={e => setEditData({...editData, category: e.target.value})}
                   id="category"/>
                </div>
                <div className="form-group">
                  <label htmlFor="condition">Condition</label>
                  <select
                    value={editData.condition}
                    onChange={e => setEditData({...editData, condition: e.target.value})}
                   id="condition">
                    <option value="">Select...</option>
                    <option value="NEW">New</option>
                    <option value="LIKE_NEW">Like New</option>
                    <option value="GOOD">Good</option>
                    <option value="FAIR">Fair</option>
                  </select>
                </div>
              </div>
              {editData.type === 'RENTAL' && (
                <div className={styles.rentalPricing}>
                  <div className="form-row">
                    <div className="form-group">
                      <label htmlFor="daily-rate">Daily Rate ($)</label>
                      <input type="number" value={editData.rentalDaily} onChange={e => setEditData({...editData, rentalDaily: e.target.value})} placeholder="0.00" step="0.01"  id="daily-rate"/>
                    </div>
                    <div className="form-group">
                      <label htmlFor="weekly-rate">Weekly Rate ($)</label>
                      <input type="number" value={editData.rentalWeekly} onChange={e => setEditData({...editData, rentalWeekly: e.target.value})} placeholder="0.00" step="0.01"  id="weekly-rate"/>
                    </div>
                    <div className="form-group">
                      <label htmlFor="monthly-rate">Monthly Rate ($)</label>
                      <input type="number" value={editData.rentalMonthly} onChange={e => setEditData({...editData, rentalMonthly: e.target.value})} placeholder="0.00" step="0.01"  id="monthly-rate"/>
                    </div>
                  </div>
                  <div className="form-row">
                    <div className="form-group">
                      <label htmlFor="deposit">Deposit ($)</label>
                      <input type="number" value={editData.rentalDeposit} onChange={e => setEditData({...editData, rentalDeposit: e.target.value})} placeholder="0.00" step="0.01"  id="deposit"/>
                    </div>
                    <div className="form-group">
                      <label htmlFor="min-days">Min Days</label>
                      <input type="number" value={editData.rentalMinDays} onChange={e => setEditData({...editData, rentalMinDays: parseInt(e.target.value) || 1})} min="1"  id="min-days"/>
                    </div>
                    <div className="form-group">
                      <label htmlFor="max-days">Max Days</label>
                      <input type="number" value={editData.rentalMaxDays} onChange={e => setEditData({...editData, rentalMaxDays: e.target.value})} placeholder="Unlimited" min="1"  id="max-days"/>
                    </div>
                  </div>
                  <div className="form-group">
                    <label className={styles.checkboxLabel}>
                      <input type="checkbox" checked={editData.rentalAvailable} onChange={e => setEditData({...editData, rentalAvailable: e.target.checked})} />
                      Available for Rent
                    </label>
                  </div>
                </div>
              )}
              <div className="form-group">
                <label className={styles.checkboxLabel}>
                  <input
                    type="checkbox"
                    checked={editData.isGlobal}
                    onChange={e => setEditData({...editData, isGlobal: e.target.checked})}
                  />
                  Available Globally
                </label>
              </div>
              {!editData.isGlobal && (
                <div className="form-group">
                  <label htmlFor="location">Location</label>
                  <input
                    type="text"
                    value={editData.location}
                    onChange={e => setEditData({...editData, location: e.target.value})}
                   id="location"/>
                </div>
              )}
              <div className="form-group">
                <label htmlFor="location-details">Location Details</label>
                <input
                  type="text"
                  value={editData.locationDetails}
                  onChange={e => setEditData({...editData, locationDetails: e.target.value})}
                 id="location-details"/>
              </div>
              <details className={styles.listingSettings}>
                <summary className={styles.settingsSummary}>⚙️ Listing Settings</summary>
                <div className={styles.settingsBody}>
                  <label className={styles.checkboxLabel}>
                    <input type="checkbox" checked={editData.acceptsOffers} onChange={e => setEditData({...editData, acceptsOffers: e.target.checked})} />
                    Accept Barter Offers
                  </label>
                  <label className={styles.checkboxLabel}>
                    <input type="checkbox" checked={editData.acceptsRequests} onChange={e => setEditData({...editData, acceptsRequests: e.target.checked})} />
                    Allow adding to Projects
                  </label>
                  <label className={styles.checkboxLabel}>
                    <input type="checkbox" checked={editData.acceptsDonations} onChange={e => setEditData({...editData, acceptsDonations: e.target.checked})} />
                    Accept Donations
                  </label>
                  {editData.acceptsDonations && (
                    <DonationAddressPicker
                      savedAddresses={userDonationAddrs}
                      selectedAddresses={editData.selectedDonationAddrs}
                      onAddressesChange={(addrs) => setEditData({...editData, selectedDonationAddrs: addrs})}
                    />
                  )}
                  <AppointmentSettings
                    value={{
                      acceptsAppointments: editData.acceptsAppointments,
                      appointmentDuration: editData.appointmentDuration,
                      appointmentLeadTime: editData.appointmentLeadTime,
                      appointmentLocation: editData.appointmentLocation,
                      appointmentMeetingLink: editData.appointmentMeetingLink,
                      appointmentFormFields: editData.appointmentFormFields,
                    }}
                    onChange={(v) => setEditData({...editData, ...v})}
                  />
                  <FieldListEditor
                    fields={editData.customizationFields}
                    onChange={(fields) => setEditData({...editData, customizationFields: fields})}
                    title="Order Customization Options"
                    hint="Questions buyers answer when ordering this item — e.g. size, color, engraving, personalization."
                    placeholder="e.g. What size?"
                  />
                </div>
              </details>

              <div className="form-group">
                <label>Payout Address</label>
                {userDonationAddrs.length === 0 ? (
                      <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                        No addresses saved.{' '}
                        <Link href="/profile/edit" style={{ color: 'var(--accent-primary)' }}>Add one in profile settings</Link>
                      </p>
                    ) : (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
                        {userDonationAddrs.map(da => {
                          const selected = editData.sellerPayoutAddress === da.address && editData.sellerCryptoCurrency === da.currency
                          const shortAddr = da.address.length > 12 ? da.address.slice(0, 4) + '...' + da.address.slice(-4) : da.address
                          return (
                            <button
                              key={da.id}
                              type="button"
                              onClick={() => setEditData({...editData, sellerPayoutAddress: da.address, sellerCryptoCurrency: da.currency})}
                              style={{
                                padding: '6px 12px', borderRadius: 20, border: selected ? '2px solid var(--accent-primary)' : '1px solid var(--border-color)',
                                background: selected ? 'var(--accent-primary)' : 'var(--bg-tertiary)',
                                color: selected ? 'var(--bg-primary)' : 'var(--text-secondary)',
                                cursor: 'pointer', fontSize: '0.8rem',
                              }}
                            >
                              <span style={{ fontWeight: 600, marginRight: 4 }}>{da.currency}</span>
                              {shortAddr}
                            </button>
                          )
                        })}
                      </div>
                    )}
                  </div>
              <div className={styles.editActions}>
                <Button onClick={() => setIsEditing(false)} variant="ghost">
                  Cancel
                </Button>
                <Button onClick={handleSave} variant="primary" disabled={saving}>
                  {saving ? 'Saving...' : 'Save Changes'}
                </Button>
              </div>
            </div>
          ) : (
            <>
              <div className={styles.header}>
                <div>
                  <span className={`badge badge-${product.type.toLowerCase()}`}>
                    {humanizeEnum(product.type)}
                  </span>
                  {product.category && (
                    <span className={styles.category}>{product.category}</span>
                  )}
                </div>
                {isOwner && (
                  <div className={styles.ownerActions}>
                    <Button onClick={() => setIsEditing(true)} className={styles.editBtn} variant="ghost">
                      Edit
                    </Button>
                    <Button onClick={() => setConfirmDelete(true)} className={styles.deleteBtn} variant="danger">
                      Delete
                    </Button>
                  </div>
                )}
              </div>

              <h1>{product.title}</h1>
              
              {product.type === 'RENTAL' ? (
                <div className={styles.rentalPricingDisplay}>
                  <p className={styles.price}>
                    {product.rentalDaily ? `$${product.rentalDaily}/day` : 'Contact for pricing'}
                  </p>
                  <div className={styles.rentalRates}>
                    {product.rentalWeekly && <span>${product.rentalWeekly}/week</span>}
                    {product.rentalMonthly && <span>${product.rentalMonthly}/month</span>}
                  </div>
                  {product.rentalDeposit && <p className={styles.rentalDeposit}>Deposit: ${product.rentalDeposit}</p>}
                  <div className={styles.rentalTerms}>
                    <span>Min: {product.rentalMinDays} day{product.rentalMinDays !== 1 ? 's' : ''}</span>
                    {product.rentalMaxDays && <span>Max: {product.rentalMaxDays} days</span>}
                    <span>{product.rentalAvailable ? '✅ Available' : '❌ Unavailable'}</span>
                  </div>
                </div>
              ) : (
                product.price && <p className={styles.price}>${product.price}</p>
              )}

              {product.description && (
                <div className={styles.description}>
                  <h3>Description</h3>
                  <p>{product.description}</p>
                  <TranslateButton text={product.description} />
                </div>
              )}

              {product.condition && (
                <div className={styles.details}>
                  <h3>Condition</h3>
                  <p>{humanizeEnum(product.condition)}</p>
                </div>
              )}

              {product.hashtags && product.hashtags.length > 0 && (
                <div className={styles.hashtags}>
                  <h3>Tags</h3>
                  <div className={styles.hashtagList}>
                    {product.hashtags.map(h => (
                      <Link key={h.hashtag?.id || h.id} href={`/hashtag/${h.hashtag?.tag || h.tag}`} className={styles.hashtag}>#{h.hashtag?.tag || h.tag}</Link>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        <div className={styles.sidebar}>
          <div className={styles.sellerCard}>
            <h3>Seller</h3>
            <Link href={getUserProfileUrl(product.user)} className={styles.sellerName}>
              {product.user.name || 'Unknown'}
            </Link>
            {product.user.role && <RoleBadge role={product.user.role} />}
            {product.user.userClass && (
              <div className={styles.sellerClasses}>
                {product.user.userClass.split(',').map(c => c.trim()).filter(Boolean).map(cls => (
                  <span key={cls} className={styles.classBadge}>{cls}</span>
                ))}
              </div>
            )}
            <Rating userId={product.user.id} productId={product.id} type="SELLER" />
            {sellerShop?.hasShop && sellerShop.shopSlug && (
              <Link href={`/shop/${sellerShop.shopSlug}`} className={styles.shopLink}>
                Visit {sellerShop.shopName || 'Shop'}
              </Link>
            )}
              {session?.user && !isOwner && (
                <>
                  <Button
                    className={styles.messageBtn}
                    variant="secondary"
                    onClick={() => { setMessageSent(false); setShowMessageModal(true) }}
                  >
                    ✉️ Message Seller
                  </Button>
                  <CollaborateButton entityType="PRODUCT" entityId={product.id} label="🤝 Collaborate" variant="secondary" />
                </>
              )}
            {session?.user && (
              <PinToBoardButton
                entityType="PRODUCT"
                entityId={product.id}
                entityTitle={product.title}
                entityImage={product.imageUrl || undefined}
                entityLatitude={product.latitude || undefined}
                entityLongitude={product.longitude || undefined}
                variant="ghost"
                label="Pin to Board"
              />
            )}
          </div>

          <div className={styles.locationCard}>
            <h3>Location</h3>
            <p>
              {product.isGlobal
                ? '🌍 Available Globally'
                : ownerTraveling
                  ? effectiveLocation
                    ? `✈️ Near ${effectiveLocation} · traveling with owner`
                    : '✈️ Traveling with owner'
                  : `📍 ${product.location || 'Local'}`}
            </p>
            {ownerTraveling && effectiveLocation && (
              <p className={styles.locationDetails}>
                This listing travels with its owner — it shows and filters by their current
                passport location while they&apos;re on the move. Home location: {product.location || 'not set'}.
              </p>
            )}
            {!ownerTraveling && product.locationDetails && (
              <p className={styles.locationDetails}>{product.locationDetails}</p>
            )}
          </div>

          {showLocationMap && (
            <div className={styles.mapCard}>
              <div className={styles.mapCardHeader}>
                <h3>{ownerTraveling ? '✈️ Current Location (traveling)' : '📍 Product Location'}</h3>
                <Button
                  className={styles.mapToggleBtn}
                  variant="ghost"
                  onClick={() => setMapExpanded(!mapExpanded)}
                >
                  {mapExpanded ? 'Collapse' : 'Expand'}
                </Button>
              </div>
              <div className={`${styles.mapContainer} ${mapExpanded ? styles.mapExpanded : ''}`}>
                <MapContainer
                  center={[mapLat!, mapLng!]}
                  zoom={13}
                  style={{ height: '100%', width: '100%', position: 'relative', zIndex: 1 }}
                >
                  <ThemedTileLayer />
                  <EntityMarker type="PRODUCT" position={[mapLat!, mapLng!]}>
                    <Popup>
                      <strong>{product.title}</strong>
                      <br />
                      {ownerTraveling
                        ? `✈️ Near ${effectiveLocation || 'owner'} (traveling)`
                        : product.location}
                    </Popup>
                  </EntityMarker>
                </MapContainer>
              </div>
            </div>
          )}

          {product.price != null && (
            <div className={styles.priceCard}>
              <p className={styles.price}>${product.price}</p>
              <div className={styles.cryptoConversions}>
                {CRYPTO_DISPLAY.map(({ symbol, decimals, fallback }) => (
                  <span key={symbol} className={styles.cryptoLabel}>
                    <img
                      src={`/crypto-logos/${CRYPTO_LOGOS[symbol] || 'crypto.svg'}`}
                      alt={symbol}
                      className={styles.cryptoLogo}
                    />
                    ≈ {(product.price! / (cryptoPrices[symbol] || fallback)).toFixed(decimals)} {symbol}
                  </span>
                ))}
              </div>
               {settings.enableCheckout ? (
                 <>
                   <Button 
                     className={styles.addToCartBtn}
                     variant="primary"
                     onClick={() => setShowCartModal(true)}
                     title="Add to cart"
                   >
                     Add to Cart
                   </Button>
                   {session?.user && !isOwner && (
                     <Button 
                       className={styles.escrowBtn}
                       variant="secondary"
                       onClick={openCheckoutModal}
                       title="Direct order checkout"
                     >
                       🛒 Buy Now
                     </Button>
                   )}
                 </>
               ) : (
                 <Button 
                   className={`${styles.addToCartBtn} ${styles.addToCartBtnDisabled}`}
                   variant="primary"
                   disabled
                   title="Checkout is currently disabled"
                 >
                   Add to Cart
                 </Button>
               )}
              {session?.user && !isOwner && product.acceptsOffers !== false && (
                <Button 
                  className={styles.addToProjectBtn}
                  variant="ghost"
                  onClick={() => setShowOfferModal(true)}
                >
                  🤝 Make Offer
                </Button>
              )}
              {product.acceptsRequests && (
                <Button 
                  className={styles.addToProjectBtn}
                  variant="ghost"
                  onClick={() => setShowPlanModal(true)}
                >
                  Add to Project
                </Button>
              )}
              {session?.user && (
                <Button 
                  className={styles.addToProjectBtn}
                  variant="ghost"
                  onClick={() => router.push('/dashboard/projects')}
                >
                  Create Project
                </Button>
              )}
            </div>
          )}

          {product.acceptsAppointments && (
            <div className={styles.priceCard}>
              <Button className={styles.addToProjectBtn} variant="ghost" onClick={() => setShowAppointmentModal(true)}>
                📅 Book Appointment
              </Button>
            </div>
          )}

          <div className={styles.priceCard}>
            {session?.user && (
              <Button 
                className={styles.addToProjectBtn}
                variant="ghost"
                onClick={() => {
                  setRequestTitle(`Wanted: ${product.title}`)
                  setRequestDesc(`Looking for: ${product.title}`)
                  setRequestGoal(product.price?.toString() || '')
                  setShowRequestModal(true)
                }}
              >
                📝 Request Funding
              </Button>
            )}
          </div>

          <div className={styles.metaCard}>
            <p>Listed {new Date(product.createdAt).toLocaleDateString()}</p>
            <ViewCount count={product.viewCount || 0} size="md" />
          </div>

          <EntityActions
            entityType="PRODUCT"
            entityId={product.id}
            title={product.title}
            authorId={product.user.id}
            image={product.imageUrl}
            variant="bar"
          />
        </div>
      </div>

      {showProjectModal && (
        <div className="modal-overlay" onClick={() => setShowPlanModal(false)}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <h2>Add to Project</h2>
            <p className={styles.projectModalDesc}>Select a project to add this request to:</p>
            {projects.length === 0 ? (
              <p className={styles.noProjects}>No active projects. Create a plan first.</p>
            ) : (
              <div className="form-group">
                <select
                  value={selectedProject}
                  onChange={e => setSelectedPlan(e.target.value)}
                  className={styles.projectSelect}
                >
                  <option value="">Select a project...</option>
                  {projects.map(project => (
                    <option key={project.id} value={project.id}>{project.title}</option>
                  ))}
                </select>
              </div>
            )}
            <div className={styles.modalActions}>
              <Button 
                type="button" 
                onClick={() => setShowPlanModal(false)}
                variant="ghost"
              >
                Cancel
              </Button>
              <Button 
                type="button"
                variant="primary" 
                disabled={!selectedProject || addingToProject}
                onClick={handleAddToProject}
              >
                {addingToProject ? 'Adding...' : 'Add to Project'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {showRequestModal && product && (
        <div className="modal-overlay" onClick={() => setShowRequestModal(false)}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <h2>💝 Request Community Funding</h2>
            <p className={styles.projectModalDesc}>
              Ask the community to help fund this purchase. Share your request to get funded!
            </p>
            <div className="form-group">
              <label htmlFor="request-title">Request Title</label>
              <input
                id="request-title"
                type="text"
                value={requestTitle}
                onChange={e => setRequestTitle(e.target.value)}
                placeholder="What do you need?"
                required
              />
            </div>
            <div className="form-group">
              <label htmlFor="request-desc">Description</label>
              <textarea
                id="request-desc"
                value={requestDesc}
                onChange={e => setRequestDesc(e.target.value)}
                placeholder="Provide more details about your request..."
                rows={4}
              />
            </div>
            <div className="form-group">
              <label htmlFor="request-goal">Funding Goal</label>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  id="request-goal"
                  type="number"
                  inputMode="decimal"
                  value={requestGoal}
                  onChange={e => setRequestGoal(e.target.value)}
                  placeholder={product.price ? String(product.price) : "0"}
                  min="1"
                  step="0.01"
                  style={{ flex: 1 }}
                />
                <GoalCurrencySelect style={{ width: 'auto', flexShrink: 0 }} value={requestCurrency} onChange={setRequestCurrency} />
              </div>
            </div>
            <div className={styles.modalActions}>
              <Button 
                type="button" 
                onClick={() => setShowRequestModal(false)}
                variant="ghost"
              >
                Cancel
              </Button>
              <Button 
                type="button"
                variant="primary" 
                disabled={!requestTitle.trim() || requestLoading}
                onClick={handleMakeRequest}
              >
                {requestLoading ? 'Creating...' : 'Start Funding Request'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {showEscrowModal && product && (
        <div className="modal-overlay" onClick={() => setShowEscrowModal(false)}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <h2>{product.type === 'RENTAL' ? '📅 Rent Now' : '🛒 Buy Now'}</h2>
            <p className={styles.projectModalDesc}>
              This is a direct sale — the platform never holds funds. You pay the seller directly,
              then mark the order as paid once you transfer.
            </p>

            <div className={styles.escrowSummary}>
              <div className={styles.escrowRow}>
                <span>Item:</span>
                <strong>{product.title}</strong>
              </div>
              <div className={styles.escrowRow}>
                <span>Price:</span>
                <strong>${product.price}</strong>
              </div>
              <div className={styles.escrowRow}>
                <span>Seller:</span>
                <span>{product.user.name || 'Unknown'}</span>
              </div>
              {product.sellerPayoutAddress && (
                <div className={styles.escrowRow}>
                  <span>Payout:</span>
                  <span>{product.sellerCryptoCurrency || 'USD'} — {product.sellerPayoutAddress}</span>
                </div>
              )}
            </div>

            {courierServices.length > 0 && (
              <div className="form-group">
                <label htmlFor="courier-service-optional">Courier Service (Optional)</label>
                <select
                  value={selectedCourier}
                  onChange={e => setSelectedCourier(e.target.value)}
                  className={styles.projectSelect}
                 id="courier-service-optional">
                  <option value="">No delivery needed</option>
                  {courierServices.map(courier => (
                    <option key={courier.id} value={courier.id}>
                      {courier.name} - ${courier.basePrice}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {selectedCourier && (
              <div className="form-group">
                <label htmlFor="delivery-address">Delivery Address</label>
                <textarea
                  value={deliveryAddress}
                  onChange={e => setDeliveryAddress(e.target.value)}
                  placeholder="Enter delivery address..."
                  rows={2}
                 id="delivery-address"/>
              </div>
            )}

            {product.type !== 'RENTAL' && product.price != null && (
              <div className="form-group">
                <label htmlFor="quantity">Quantity</label>
                <input
                  type="number"
                  min={1}
                  value={orderQty}
                  onChange={e => setOrderQty(Math.max(1, parseInt(e.target.value) || 1))}
                  style={{ maxWidth: 120 }}
                 id="quantity"/>
              </div>
            )}

            {product.type === 'RENTAL' && (
              <div className="form-group">
                <label>Rental Period</label>
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  <div style={{ flex: 1, minWidth: 130 }}>
                    <label style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }} htmlFor="start-date">Start Date</label>
                    <input
                      type="date"
                      className={styles.projectSelect}
                      style={{ width: '100%', marginTop: 4 }}
                      value={rentalStart}
                      min={new Date().toISOString().split('T')[0]}
                      onChange={e => setRentalStart(e.target.value)}
                     id="start-date"/>
                  </div>
                  <div style={{ flex: 1, minWidth: 130 }}>
                    <label style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }} htmlFor="end-date">End Date</label>
                    <input
                      type="date"
                      className={styles.projectSelect}
                      style={{ width: '100%', marginTop: 4 }}
                      value={rentalEnd}
                      min={rentalStart || new Date().toISOString().split('T')[0]}
                      onChange={e => setRentalEnd(e.target.value)}
                     id="end-date"/>
                  </div>
                </div>
                <small style={{ color: 'var(--text-muted)', display: 'block', marginTop: 6 }}>
                  Min {product.rentalMinDays} day{product.rentalMinDays !== 1 ? 's' : ''}
                  {product.rentalMaxDays ? `, max ${product.rentalMaxDays} days` : ''} ·{' '}
                  {product.rentalDaily ? `$${product.rentalDaily}/day` : ''}
                  {product.rentalWeekly ? ` · $${product.rentalWeekly}/week` : ''}
                  {product.rentalMonthly ? ` · $${product.rentalMonthly}/month` : ''}
                  {product.rentalDeposit ? ` · +$${product.rentalDeposit} deposit` : ''}
                </small>
                {rentalStart && rentalEnd && new Date(rentalEnd) > new Date(rentalStart) && (() => {
                  const days = Math.round((new Date(rentalEnd).getTime() - new Date(rentalStart).getTime()) / 86400000)
                  const total = computeRentalPrice(product, days)
                  return (
                    <div className={styles.escrowSummary} style={{ marginTop: 10 }}>
                      <div className={styles.escrowRow}>
                        <span>Duration:</span>
                        <strong>{days} day{days !== 1 ? 's' : ''}</strong>
                      </div>
                      <div className={styles.escrowRow}>
                        <span>Total{product.rentalDeposit ? ' (incl. deposit)' : ''}:</span>
                        <strong>${total?.toFixed(2) ?? '—'}</strong>
                      </div>
                    </div>
                  )
                })()}
              </div>
            )}

            {product.customizationFields && product.customizationFields.length > 0 && (
              <div className={styles.escrowSummary}>
                <h4 style={{ margin: '0 0 10px' }}>Customization</h4>
                {product.customizationFields.map((field, index) => (
                  <div className="form-group" key={`${field.label}-${index}`}>
                    <label>
                      {field.label}{field.required ? ' *' : ''}
                    </label>
                    <FormFieldInput
                      field={field}
                      value={customAnswers[field.label] ?? ''}
                      onChange={v => setCustomAnswers(prev => ({ ...prev, [field.label]: v }))}
                      id={`custom-${index}`}
                    />
                  </div>
                ))}
              </div>
            )}

            <div className={styles.modalActions}>
              <Button 
                type="button" 
                onClick={() => setShowEscrowModal(false)}
                variant="ghost"
              >
                Cancel
              </Button>
              <Button 
                type="button"
                variant="primary" 
                disabled={escrowLoading || (!!selectedCourier && !deliveryAddress.trim())}
                onClick={handleDirectCheckout}
              >
                {escrowLoading ? 'Creating...' : 'Place Order'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {showFundingModal && product && (
        <div className="modal-overlay" onClick={() => setShowFundingModal(false)}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <h2>💝 Contribute to Request</h2>
            <p className={styles.projectModalDesc}>
              Help fund this product request. When the goal is reached, the seller will be notified.
            </p>
            
            <div className={styles.escrowSummary}>
              <div className={styles.escrowRow}>
                <span>Request:</span>
                <strong>{product.title}</strong>
              </div>
              <div className={styles.escrowRow}>
                <span>Goal:</span>
                <strong>${product.requestPrice}</strong>
              </div>
              <div className={styles.escrowRow}>
                <span>Already raised:</span>
                <span>${currentFunding}</span>
              </div>
            </div>

            <div className="form-group">
              <label htmlFor="contribution-amount">Contribution Amount</label>
              <input
                type="number"
                value={fundAmount}
                onChange={e => setFundAmount(e.target.value)}
                placeholder="Enter amount..."
                min="1"
                step="0.01"
               id="contribution-amount"/>
            </div>

            <div className={styles.modalActions}>
              <Button 
                type="button" 
                onClick={() => setShowFundingModal(false)}
                variant="ghost"
              >
                Cancel
              </Button>
              <Button 
                type="button"
                variant="primary" 
                disabled={fundingLoading || !fundAmount || parseFloat(fundAmount) <= 0}
                onClick={handleFundRequest}
              >
                {fundingLoading ? 'Processing...' : 'Contribute'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {showMessageModal && product && (
        <div className="modal-overlay" onClick={() => { setShowMessageModal(false); setMessageContent(''); setMessageSent(false) }}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <h2>✉️ Message to {product.user.name || 'Seller'}</h2>
            {messageSent ? (
              <div style={{ textAlign: 'center', padding: '8px 0 4px' }}>
                <div style={{ fontSize: '2rem' }} aria-hidden="true">✅</div>
                <p style={{ margin: '8px 0 16px' }}>Sent! {product.user.name || 'The seller'} will reply in your messages.</p>
                <div className={styles.modalActions} style={{ justifyContent: 'center' }}>
                  <Button type="button" variant="ghost" onClick={() => { setShowMessageModal(false); setMessageSent(false) }}>
                    Close
                  </Button>
                  <Link href={`/dashboard/messages?user=${product.user.id}`} className="btn-primary" style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', minHeight: 44, padding: '0 16px', borderRadius: 8 }}>
                    Open conversation →
                  </Link>
                </div>
              </div>
            ) : (
            <>
            <div className="form-group">
              <textarea
                value={messageContent}
                onChange={e => setMessageContent(e.target.value)}
                placeholder={`Ask about ${product.title}...`}
                rows={4}
                style={{ width: '100%', padding: '12px', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-color)', background: 'var(--bg-secondary)', color: 'var(--text-primary)', fontSize: '0.95rem', resize: 'vertical' }}
              />
            </div>
            <div className={styles.modalActions}>
              <Button
                type="button"
                onClick={() => { setShowMessageModal(false); setMessageContent('') }}
                variant="ghost"
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="primary"
                disabled={!messageContent.trim() || messageSending}
                onClick={handleSendMessage}
              >
                {messageSending ? 'Sending...' : 'Send Message'}
              </Button>
            </div>
            </>
            )}
          </div>
        </div>
      )}

      {product && (
        <MakeOfferModal
          isOpen={showOfferModal}
          onClose={() => setShowOfferModal(false)}
          listingId={product.id}
          listingTitle={product.title}
          listingType="PRODUCT"
          listingOwnerName={product.user.name || undefined}
        />
      )}

      <ComingSoonModal
        isOpen={showCartModal}
        onClose={() => setShowCartModal(false)}
        feature="Shopping cart"
      />

      <ComingSoonModal
        isOpen={showEscrowComingSoon}
        onClose={() => setShowEscrowComingSoon(false)}
        feature="Ordering"
      />

      <ConfirmDialog
        isOpen={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={handleDelete}
        title="Delete Listing"
        message="Are you sure you want to delete this listing? This cannot be undone."
        confirmLabel="Delete"
        variant="danger"
      />

      <BookAppointmentModal
        isOpen={showAppointmentModal}
        onClose={() => setShowAppointmentModal(false)}
        sellerId={product.userId}
        sellerName={product.user?.name}
        productId={product.id}
        productTitle={product.title}
        defaultDuration={product.appointmentDuration}
        defaultLeadTime={product.appointmentLeadTime}
        defaultLocation={product.appointmentLocation}
        defaultMeetingLink={product.appointmentMeetingLink}
        formFields={product.appointmentFormFields as FormField[] | null}
      />

      <LinkedItemsSection
        entityType="PRODUCT"
        entityId={product?.id || ''}
        currentUserId={session?.user?.id}
      />

      {relatedProducts.length > 0 && (
        <div className={styles.relatedSection}>
          <h2 className={styles.relatedTitle}>Related Products</h2>
          <div className={styles.relatedGrid}>
            {relatedProducts.map(rp => (
              <Link key={rp.id} href={`/products/${rp.id}`} className={styles.relatedCard}>
                {rp.imageUrl && (
                  <div className={styles.relatedCardImage}>
                    <IpfsImage src={rp.imageUrl} alt={rp.title} thumbWidth={512} />
                  </div>
                )}
                <div className={styles.relatedCardBody}>
                  <span className={styles.relatedCardType}>{rp.type}</span>
                  <span className={styles.relatedCardTitle}>{rp.title}</span>
                  {rp.price != null && <span className={styles.relatedCardPrice}>${rp.price}</span>}
                </div>
              </Link>
            ))}
          </div>
        </div>
      )}
      {relatedLoading && (
        <div className={styles.relatedSection}>
          <h2 className={styles.relatedTitle}>Related Products</h2>
          <div className={styles.relatedGrid}>
            {[1,2,3,4].map(i => (
              <div key={i} className={styles.relatedCard}>
                <Skeleton height="140px" borderRadius="8px 8px 0 0" />
                <div className={styles.relatedCardBody}>
                  <Skeleton width="40%" height="0.75rem" />
                  <Skeleton width="80%" height="0.9rem" />
                  <Skeleton width="30%" height="1rem" />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
    </ErrorBoundary>
  )
}
