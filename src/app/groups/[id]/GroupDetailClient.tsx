'use client'

import { useState, useEffect, Suspense, useRef } from 'react'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import { useSession } from 'next-auth/react'
import MentionInput, { type MentionInputHandle } from '@/components/MentionInput'
import HashtagText from '@/components/HashtagText'
import TranslateButton from '@/components/TranslateButton'
import styles from './page.module.css'
import Breadcrumbs from '@/components/Breadcrumbs'
import { useToast } from '@/context/ToastContext'
import { EmptyState } from '@/components/EmptyState'
import { getUserProfileUrl, humanizeEnum } from '@/lib/utils'
import { REQUEST_CATEGORY_MAP } from '@/lib/request-categories'
import { getCategoryIcon, getCategoryLabel } from '@/lib/project-categories'
import { getProjectStatusIcon, getProjectStatusLabel } from '@/lib/project-status'
import ImageUploader from '@/components/ImageUploader'
import HashtagInput from '@/components/HashtagInput'
import Button from '@/components/ui/Button'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { SkeletonCard } from '@/components/Skeleton'
import Loading from '@/components/Loading'
import LinkedItemsSection from '@/components/LinkedItemsSection'
import CollaborateButton from '@/components/CollaborateButton'
import DonationAddressPicker from '@/components/DonationAddressPicker'
import { QRCodeModal } from '@/components/QRCodeModal'
import { DonationActions } from '@/components/DonationActions'
import { useDonationAddresses } from '@/hooks/useDonationAddresses'
import { hydrateDonationAddresses, serializeDonationAddresses, donationAddressesToLegacy } from '@/lib/donations'
import type { DonationAddr } from '@/types/product'
import PinToBoardButton from '@/components/PinToBoardButton'
import NextStepsSheet from '@/components/NextStepsSheet'
import IpfsImage from '@/components/IpfsImage'
import IpfsCover from '@/components/IpfsCover'
import { ConfirmDialog } from '@/components/ConfirmDialog'

interface Member {
  id: string
  role: string
  user: { id: string; name: string | null; image: string | null; email: string; username: string | null }
}

interface GroupPost {
  id: string
  content: string
  imageUrl: string | null
  pinned: boolean
  likes: number
  createdAt: string
  user: { id: string; name: string | null; image: string | null }
}

interface GroupBuy {
  id: string
  title: string
  description: string | null
  targetPrice: number
  currentPrice: number
  minSupporters: number
  currentSupporters: number
  status: string
  productUrl: string | null
  productImage: string | null
  organizer: { id: string; name: string | null; image: string | null }
  completedAt: string | null
  createdAt: string
  _count: { supporters: number }
}

interface GroupRequest {
  id: string
  title: string
  description: string | null
  category: string
  priority: string
  status: string
  budget: number | null
  goalAmount: number | null
  currentFunding: number
  isPublic: boolean
  createdAt: string
  user: { id: string; name: string | null; image: string | null }
  _count: { comments: number; fulfillments: number }
}

interface MarketplaceProduct {
  id: string
  title: string
  description: string | null
  price: number | null
  type: string
  category: string | null
  condition: string | null
  imageUrl: string | null
  published: boolean
  createdAt: string
  user: { id: string; name: string | null; image: string | null }
}

interface ActivityItem {
  id: string
  title: string
  description: string | null
  status?: string
  type?: string
  category?: string | null
  location?: string | null
  imageUrl?: string | null
  price?: number
  eventDate?: string | null
  joinerCount?: number
  createdAt: string
  user: { id: string; name: string | null; image: string | null }
}

interface Activity {
  projects: ActivityItem[]
  requests: ActivityItem[]
  products: ActivityItem[]
  events: ActivityItem[]
}

interface Group {
  id: string
  name: string
  description: string | null
  imageUrl: string | null
  coverImage: string | null
  bannerColor: string | null
  isPrivate: boolean
  acceptsDonations: boolean
  donationAddress: string | null
  donationCurrency: string
  donationAddresses: string | null
  user: { id: string; name: string | null; image: string | null }
  members: Member[]
  posts: GroupPost[]
  groupBuys: GroupBuy[]
  requests: GroupRequest[]
  marketplaceProducts: MarketplaceProduct[]
  _count: { members: number; posts: number }
  isMember: boolean
  isAdmin: boolean
  hashtags?: Array<{ id: string; tag?: string; hashtag?: { id: string; tag: string } }>
}

function GroupDetailContent() {
  const { data: session } = useSession()
  const params = useParams()
  const router = useRouter()
  const { success, error, warning } = useToast()
  const [group, setGroup] = useState<Group | null>(null)

  // Post-create sheet for QuickCreate landings (?fresh=1).
  const [showFreshSheet, setShowFreshSheet] = useState(false)
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search)
      if (params.get('fresh') === '1') {
        setShowFreshSheet(true)
        params.delete('fresh')
        const url = new URL(window.location.href)
        url.search = params.toString()
        window.history.replaceState({}, '', url.toString())
      }
    } catch {}
  }, [])
  const dismissFreshSheet = () => setShowFreshSheet(false)

  const [loading, setLoading] = useState(true)
  const [joining, setJoining] = useState(false)
  const [postContent, setPostContent] = useState('')
  const [postImages, setPostImages] = useState<string[]>([])
  const [posting, setPosting] = useState(false)
  const groupMentionRef = useRef<MentionInputHandle>(null)
  const [activeTab, setActiveTab] = useState<'posts' | 'buys' | 'requests' | 'marketplace' | 'activity'>('posts')
  const [activity, setActivity] = useState<Activity>({ projects: [], requests: [], products: [], events: [] })
  const [loadingActivity, setLoadingActivity] = useState(false)
  const [likedPosts, setLikedPosts] = useState<Set<string>>(new Set())
  const [showEditModal, setShowEditModal] = useState(false)
  const [editForm, setEditForm] = useState({ name: '', description: '', imageUrl: '', coverImage: '', isPrivate: false, hashtags: [] as string[] })
  const [editAcceptsDonations, setEditAcceptsDonations] = useState(false)
  const [editSelectedDonationAddrs, setEditSelectedDonationAddrs] = useState<DonationAddr[]>([])
  const [qrAddr, setQrAddr] = useState<DonationAddr | null>(null)
  const userDonationAddrs = useDonationAddresses()
  const [saving, setSaving] = useState(false)
  const [showBuyModal, setShowBuyModal] = useState(false)
  const [buyForm, setBuyForm] = useState({ title: '', description: '', targetPrice: '', minSupporters: '5', productUrl: '', productImage: '', linkedProductId: '' })
  const [creatingBuy, setCreatingBuy] = useState(false)
  const [supportingBuyId, setSupportingBuyId] = useState<string | null>(null)
  const [selectedBuy, setSelectedBuy] = useState<GroupBuy | null>(null)
  const [showRequestModal, setShowRequestModal] = useState(false)
  const [requestForm, setRequestForm] = useState({ title: '', description: '', category: 'FUNDING', priority: 'MEDIUM', budget: '', goalAmount: '', isPublic: true })
  const [creatingRequest, setCreatingRequest] = useState(false)
  const [showMarketplaceModal, setShowMarketplaceModal] = useState(false)
  const [marketplaceSearch, setMarketplaceSearch] = useState('')
  const [marketplaceResults, setMarketplaceResults] = useState<MarketplaceProduct[]>([])
  const [linkingProduct, setLinkingProduct] = useState(false)
  const [selectedBuySupporters, setSelectedBuySupporters] = useState<null | Array<{ id: string; user: { id: string; name: string | null; image: string | null; username: string | null }; createdAt: string }>>(null)
  const [loadingSupporters, setLoadingSupporters] = useState(false)

  useEffect(() => {
    fetch(`/api/groups/${params.id}`)
      .then(res => res.ok ? res.json() : Promise.reject())
      .then(data => {
        setGroup(data)
        setEditForm({
          name: data.name || '',
          description: data.description || '',
          imageUrl: data.imageUrl || '',
          coverImage: data.coverImage || '',
          isPrivate: data.isPrivate || false,
          hashtags: data.hashtags || []
        })
        setEditAcceptsDonations(!!data.acceptsDonations)
        setEditSelectedDonationAddrs(hydrateDonationAddresses(data.donationAddress, data.donationCurrency, data.donationAddresses))
      })
      .catch(() => error('Failed to load group'))
      .finally(() => setLoading(false))
  }, [params.id])

  useEffect(() => {
    if (activeTab === 'activity' && group?.isMember) {
      setLoadingActivity(true)
      fetch(`/api/groups/${params.id}/members-activity`)
        .then(res => res.ok ? res.json() : Promise.reject())
        .then(data => setActivity(data))
        .catch(() => {})
        .finally(() => setLoadingActivity(false))
    }
  }, [activeTab, group?.isMember, params.id])

  const refreshGroup = () => fetch(`/api/groups/${params.id}`).then(r => r.json()).then(data => setGroup(data)).catch(() => {})

  const handleJoin = async () => {
    if (!session?.user?.id) {
      warning('Please log in to join this group')
      return
    }
    setJoining(true)
    try {
      const res = await fetch(`/api/groups/${params.id}/join`, { method: 'POST' })
      const data = await res.json()
      if (res.ok) {
        setGroup(g => g ? { ...g, isMember: true, members: [...g.members, data], _count: { ...g._count, members: g._count.members + 1 } } : g)
        success('Joined group!')
      } else {
        error(data.error)
      }
    } catch {
      error('Failed to join group')
    } finally {
      setJoining(false)
    }
  }

  const handleLeave = async () => {
    if (!session?.user?.id) return
    setJoining(true)
    try {
      const res = await fetch(`/api/groups/${params.id}/join`, { method: 'DELETE' })
      if (res.ok) {
        setGroup(g => g ? { ...g, isMember: false, members: g.members.filter(m => m.user.id !== session.user?.id), _count: { ...g._count, members: Math.max(0, g._count.members - 1) } } : g)
        success('Left group')
      }
    } catch {
      error('Failed to leave group')
    } finally {
      setJoining(false)
    }
  }

  const handlePost = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!postContent.trim() || !group?.isMember) return
    setPosting(true)
    try {
      const res = await fetch(`/api/groups/${params.id}/posts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: postContent, images: postImages.length > 0 ? postImages : undefined })
      })
      if (res.ok) {
        const newPost = await res.json()
        setGroup(g => g ? { ...g, posts: [newPost, ...g.posts], _count: { ...g._count, posts: g._count.posts + 1 } } : g)
        setPostContent('')
        setPostImages([])
      }
    } catch {
      error('Failed to post')
    } finally {
      setPosting(false)
    }
  }

  const handleLikePost = async (postId: string, currentLikes: number) => {
    const isLiked = likedPosts.has(postId)
    const newCount = isLiked ? currentLikes - 1 : currentLikes + 1
    setLikedPosts(prev => { const next = new Set(prev); isLiked ? next.delete(postId) : next.add(postId); return next })
    setGroup(g => g ? { ...g, posts: g.posts.map(p => p.id === postId ? { ...p, likes: newCount } : p) } : g)
    try {
      await fetch(`/api/groups/${params.id}/posts/${postId}/like`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ liked: !isLiked })
      })
    } catch { /* best effort */ }
  }

  const [deletePostTarget, setDeletePostTarget] = useState<string | null>(null)

  const handleDeletePost = async () => {
    if (!deletePostTarget) return
    try {
      const res = await fetch(`/api/groups/${params.id}/posts/${deletePostTarget}`, { method: 'DELETE' })
      if (res.ok) {
        setGroup(g => g ? { ...g, posts: g.posts.filter(p => p.id !== deletePostTarget), _count: { ...g._count, posts: Math.max(0, g._count.posts - 1) } } : g)
        success('Post deleted')
      }
    } catch {
      error('Failed to delete post')
    }
  }

  const handleSaveGroup = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try {
      const legacy = donationAddressesToLegacy(editAcceptsDonations ? editSelectedDonationAddrs : [])
      const res = await fetch(`/api/groups/${params.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...editForm,
          hashtags: editForm.hashtags,
          acceptsDonations: editAcceptsDonations,
          donationAddress: legacy.donationAddress,
          donationCurrency: legacy.donationCurrency,
          donationAddresses: editAcceptsDonations ? serializeDonationAddresses(editSelectedDonationAddrs) : null,
        })
      })
      if (res.ok) {
        const data = await res.json()
        setGroup(g => g ? { ...g, ...data } : g)
        setShowEditModal(false)
        success('Group updated!')
      } else {
        const err = await res.json()
        error(err.error || 'Failed to update')
      }
    } catch {
      error('Failed to update')
    } finally {
      setSaving(false)
    }
  }

  const handleCreateBuy = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!buyForm.title || !buyForm.targetPrice || !buyForm.minSupporters) return
    setCreatingBuy(true)
    try {
      const res = await fetch(`/api/groups/${params.id}/group-buys`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...buyForm,
          targetPrice: parseFloat(buyForm.targetPrice),
          minSupporters: parseInt(buyForm.minSupporters),
          linkedProductId: buyForm.linkedProductId || null
        })
      })
      if (res.ok) {
        const newBuy = await res.json()
        setGroup(g => g ? { ...g, groupBuys: [newBuy, ...(g.groupBuys || [])] } : g)
        setShowBuyModal(false)
        setBuyForm({ title: '', description: '', targetPrice: '', minSupporters: '5', productUrl: '', productImage: '', linkedProductId: '' })
        success('Group buy created!')
      } else {
        const err = await res.json()
        error(err.error || 'Failed to create')
      }
    } catch {
      error('Failed to create group buy')
    } finally {
      setCreatingBuy(false)
    }
  }

  const handleSupportBuy = async (buyId: string) => {
    if (!session?.user?.id) {
      warning('Log in to support group buys')
      return
    }
    setSupportingBuyId(buyId)
    try {
      const res = await fetch(`/api/group-buys/${buyId}/support`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ amount: 1 }) })
      if (res.ok) {
        if (group) {
          fetch(`/api/groups/${params.id}/group-buys`)
            .then(r => r.json())
            .then(buys => setGroup(g => g ? { ...g, groupBuys: buys } : g))
        }
        success('You joined this group buy!')
      } else {
        const err = await res.json()
        error(err.error || 'Failed to support')
      }
    } catch {
      error('Failed to support')
    } finally {
      setSupportingBuyId(null)
    }
  }

  const handleViewSupporters = async (buyId: string) => {
    setLoadingSupporters(true)
    setSelectedBuySupporters(null)
    try {
      const res = await fetch(`/api/group-buys/${buyId}/support`)
      if (res.ok) {
        const data = await res.json()
        setSelectedBuySupporters(data.supporters)
      }
    } catch {
      error('Failed to load supporters')
    } finally {
      setLoadingSupporters(false)
    }
  }

  const [deleteBuyTarget, setDeleteBuyTarget] = useState<string | null>(null)

  const handleDeleteBuy = async () => {
    if (!deleteBuyTarget) return
    try {
      const res = await fetch(`/api/group-buys/${deleteBuyTarget}`, { method: 'DELETE' })
      if (res.ok) {
        setGroup(g => g ? { ...g, groupBuys: g.groupBuys.filter(b => b.id !== deleteBuyTarget) } : g)
        success('Group buy deleted')
      }
    } catch {
      error('Failed to delete')
    }
  }

  const [submittingBuyId, setSubmittingBuyId] = useState<string | null>(null)
  const [linkedRequest, setLinkedRequest] = useState<{ id: string; title: string } | null>(null)

  // Barter-friendly close-out: pledges/support pool first, then the organizer
  // submits one supplier request. Trade offers run natively on that request
  // (listingType REQUEST) — no schema change; linked via [groupbuy:<id>] tag.
  const handleSubmitBuyToSupplier = async (buyId: string) => {
    const buy = group?.groupBuys?.find(b => b.id === buyId)
    if (!buy || !group) return
    setSubmittingBuyId(buyId)
    try {
      const res = await fetch('/api/requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: `Group buy: ${buy.title}`,
          description: `${buy.description || ''}\n\nPooled by ${group.name}: $${buy.currentPrice} pledged by ${buy.currentSupporters} supporter${buy.currentSupporters === 1 ? '' : 's'} toward $${buy.targetPrice}.${buy.productUrl ? `\nSupplier listing: ${buy.productUrl}` : ''}\n[groupbuy:${buy.id}]`,
          groupId: group.id,
          goalAmount: buy.targetPrice,
        }),
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        throw new Error(err.error || 'Failed to create supplier request')
      }
      const created = await res.json()
      const req = created?.data || created
      const reqId: string | undefined = req?.id || req?.request?.id
      await fetch(`/api/group-buys/${buyId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'SUBMITTED' }),
      })
      if (group) {
        fetch(`/api/groups/${params.id}/group-buys`)
          .then(r => r.json())
          .then(buys => {
            setGroup(g => g ? { ...g, groupBuys: buys } : g)
            const updated = (buys as typeof buy[]).find(b => b.id === buyId)
            if (updated) setSelectedBuy(updated)
          })
          .catch(() => {})
      }
      if (reqId) setLinkedRequest({ id: reqId, title: `Group buy: ${buy.title}` })
      success('Supplier request submitted — trade offers now run on that request!')
    } catch (e) {
      error(e instanceof Error ? e.message : 'Failed to submit')
    } finally {
      setSubmittingBuyId(null)
    }
  }

  useEffect(() => {
    setLinkedRequest(null)
    if (!selectedBuy || selectedBuy.status === 'ACTIVE' || !group) return
    fetch(`/api/requests?groupId=${group.id}&pageSize=50`)
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        const items = d?.items || d?.data?.items || []
        const match = (Array.isArray(items) ? items : []).find((r: { description?: string }) =>
          (r.description || '').includes(`[groupbuy:${selectedBuy.id}]`))
        if (match) setLinkedRequest({ id: match.id, title: match.title })
      })
      .catch(() => {})
  }, [selectedBuy?.id])

  const handleCreateRequest = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!requestForm.title.trim()) return
    setCreatingRequest(true)
    try {
      const res = await fetch('/api/requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...requestForm,
          groupId: params.id,
          budget: requestForm.budget ? parseFloat(requestForm.budget) : null,
          goalAmount: requestForm.goalAmount ? parseFloat(requestForm.goalAmount) : null
        })
      })
      if (res.ok) {
        const newReq = await res.json()
        setGroup(g => g ? { ...g, requests: [newReq, ...(g.requests || [])] } : g)
        setShowRequestModal(false)
        setRequestForm({ title: '', description: '', category: 'FUNDING', priority: 'MEDIUM', budget: '', goalAmount: '', isPublic: true })
        success('Request created!')
      } else {
        const err = await res.json()
        error(err.error || 'Failed to create request')
      }
    } catch {
      error('Failed to create request')
    } finally {
      setCreatingRequest(false)
    }
  }

  const [deleteReqTarget, setDeleteReqTarget] = useState<string | null>(null)

  const handleDeleteRequest = async () => {
    if (!deleteReqTarget) return
    try {
      const res = await fetch(`/api/requests/${deleteReqTarget}`, { method: 'DELETE' })
      if (res.ok) {
        setGroup(g => g ? { ...g, requests: (g.requests || []).filter(r => r.id !== deleteReqTarget) } : g)
        success('Request deleted')
      }
    } catch {
      error('Failed to delete request')
    }
  }

  const searchMarketplace = async () => {
    if (!marketplaceSearch.trim()) {
      setMarketplaceResults([])
      return
    }
    try {
      const res = await fetch(`/api/products?q=${encodeURIComponent(marketplaceSearch)}&limit=10`)
      if (res.ok) {
        const data = await res.json()
        setMarketplaceResults(data?.items ? data.items.slice(0, 10) : [])
      }
    } catch {
      error('Failed to search marketplace')
    }
  }

  const handleLinkProduct = async (product: MarketplaceProduct) => {
    if (!group?.isMember) return
    setLinkingProduct(true)
    try {
      const res = await fetch(`/api/groups/${params.id}/marketplace`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ productId: product.id })
      })
      if (res.ok) {
        const updatedProduct = await res.json()
        setGroup(g => g ? { ...g, marketplaceProducts: [updatedProduct, ...(g.marketplaceProducts || [])] } : g)
        setShowMarketplaceModal(false)
        setMarketplaceResults([])
        setMarketplaceSearch('')
        success('Product linked!')
      } else {
        const err = await res.json()
        error(err.error || 'Failed to link product')
      }
    } catch {
      error('Failed to link product')
    } finally {
      setLinkingProduct(false)
    }
  }

  const [unlinkTarget, setUnlinkTarget] = useState<string | null>(null)

  const handleUnlinkProduct = async () => {
    if (!unlinkTarget) return
    try {
      const res = await fetch(`/api/groups/${params.id}/marketplace/${unlinkTarget}`, { method: 'DELETE' })
      if (res.ok) {
        setGroup(g => g ? { ...g, marketplaceProducts: (g.marketplaceProducts || []).filter(p => p.id !== unlinkTarget) } : g)
        success('Product unlinked')
      }
    } catch {
      error('Failed to unlink product')
    }
  }

  const [deleteGroupOpen, setDeleteGroupOpen] = useState(false)

  const handleDeleteGroup = async () => {
    if (!deleteGroupOpen) return
    try {
      const res = await fetch(`/api/groups/${params.id}`, { method: 'DELETE' })
      if (res.ok) {
        success('Group deleted')
        router.push('/groups')
      } else {
        const err = await res.json()
        error(err.error || 'Failed to delete')
      }
    } catch {
      error('Failed to delete')
    }
  }

  const handlePin = async (type: string, id: string, currentPinned: boolean) => {
    try {
      const res = await fetch('/api/pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type, id, pinned: !currentPinned })
      })
      if (res.ok) {
        refreshGroup()
      }
    } catch { /* ignore */ }
  }

  if (loading) return <SkeletonCard />
  if (!group) return <div className={styles.error}>Group not found</div>

  const postProgress = (buy: GroupBuy) => {
    const supporterPct = Math.min((buy.currentSupporters / buy.minSupporters) * 100, 100)
    const pricePct = Math.min((buy.currentPrice / buy.targetPrice) * 100, 100)
    return Math.max(supporterPct, pricePct)
  }

  const myUserId = session?.user?.id || null
  const isPostOwner = (post: GroupPost) => myUserId === post.user.id
  const isBuyOwner = (buy: GroupBuy) => myUserId === buy.organizer.id
  const isReqOwner = (req: GroupRequest) => myUserId === req.user.id

  return (
    <ErrorBoundary>
      <div className={styles.page}>
      <Breadcrumbs items={[
        { label: 'Home', href: '/' },
        { label: 'Groups', href: '/groups' },
        { label: group.name }
      ]} />

      <div className={styles.groupHeader}>
        <IpfsCover
          src={group.coverImage}
          className={styles.coverImage}
          style={{
            background: group.coverImage ? undefined : (group.bannerColor || 'linear-gradient(135deg, #1a1a2e, #16213e, #0f3460)')
          }}
        >
          {!group.coverImage && <div className={styles.coverOverlay} />}
        </IpfsCover>
        <div className={styles.headerContent}>
          <div className={styles.avatarSection}>
            <div className={styles.avatar}>
              {group.imageUrl ? <IpfsImage src={group.imageUrl} alt={group.name} thumbWidth={256} /> : <span>👥</span>}
            </div>
          </div>
          <div className={styles.groupInfo}>
            <div className={styles.nameRow}>
              <h1>{group.name}</h1>
              {group.isPrivate && <span className={styles.privateBadge}>🔒 Private</span>}
            </div>
            {group.description && (
              <>
                <p className={styles.description}>{group.description}</p>
                <TranslateButton text={group.description} />
              </>
            )}
            {group.hashtags && group.hashtags.length > 0 && (
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                {group.hashtags.map(h => (
                  <Link key={h.hashtag?.id || h.id} href={`/hashtag/${h.hashtag?.tag || h.tag}`} className="hashtag-link" style={{ fontSize: '0.85rem' }}>#{h.hashtag?.tag || h.tag}</Link>
                ))}
              </div>
            )}
            <div className={styles.stats}>
              <div className={styles.stat}>
                <span className={styles.statValue}>{group._count.members}</span>
                <span className={styles.statLabel}>Members</span>
              </div>
              <div className={styles.stat}>
                <span className={styles.statValue}>{group._count.posts}</span>
                <span className={styles.statLabel}>Posts</span>
              </div>
              <div className={styles.stat}>
                <span className={styles.statValue}>{group.groupBuys?.filter(b => b.status === 'ACTIVE').length || 0}</span>
                <span className={styles.statLabel}>Active Buys</span>
              </div>
            </div>
            {group.acceptsDonations && (() => {
              const addrs = hydrateDonationAddresses(group.donationAddress, group.donationCurrency, group.donationAddresses)
              if (addrs.length === 0) return null
              return (
                <div className={styles.stats} style={{ marginTop: 8 }}>
                  <div className={styles.stat} style={{ alignItems: 'flex-start' }}>
                    <span className={styles.statLabel}>💎 Support this group</span>
                    <span style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 4 }}>
                      {addrs.map(da => (
                        <span key={da.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.8rem' }}>
                          <strong>{da.label || da.currency}</strong>
                          <code title={da.address}>{da.address.length > 20 ? `${da.address.slice(0, 10)}…${da.address.slice(-6)}` : da.address}</code>
                          <DonationActions address={da.address} onQrClick={() => setQrAddr(da)} size="sm" />
                        </span>
                      ))}
                    </span>
                  </div>
                </div>
              )
            })()}
          </div>
          <div className={styles.actions}>
            {myUserId && (
              group.isMember ? (
                <Button onClick={handleLeave} disabled={joining} className={styles.leaveBtn}>Leave</Button>
              ) : (
                <>
                  <Button onClick={handleJoin} disabled={joining} className={styles.joinBtn}>{joining ? 'Joining...' : 'Join Group'}</Button>
                  <CollaborateButton entityType="GROUP" entityId={group.id} label="🤝 Propose Collab" variant="secondary" />
                </>
              )
            )}
            {group.isMember && (
              <Link href={`/projects/new?fromGroup=${group.id}`} className={styles.editBtn}>🚀 Start group project</Link>
            )}
            {group.isAdmin && (
              <>
                <Button onClick={() => setShowEditModal(true)} className={styles.editBtn}>Edit</Button>
                <Button onClick={() => setDeleteGroupOpen(true)} className={styles.deleteBtn}>Delete</Button>
              </>
            )}
            {session?.user && (
              <PinToBoardButton
                entityType="GROUP"
                entityId={group.id}
                entityTitle={group.name}
                entityImage={group.imageUrl || undefined}
                variant="secondary"
                label="Pin to Board"
              />
            )}
          </div>
        </div>
      </div>

      {group.isMember && (
        <>
          <div className={styles.tabs}>
            <Button className={`${styles.tab} ${activeTab === 'posts' ? styles.active : ''}`} onClick={() => setActiveTab('posts')}>
              💬 Posts ({group._count.posts})
            </Button>
            <Button className={`${styles.tab} ${activeTab === 'buys' ? styles.active : ''}`} onClick={() => setActiveTab('buys')}>
              🛍️ Group Buys
            </Button>
            <Button className={`${styles.tab} ${activeTab === 'requests' ? styles.active : ''}`} onClick={() => setActiveTab('requests')}>
              📝 Requests
            </Button>
            <Button className={`${styles.tab} ${activeTab === 'marketplace' ? styles.active : ''}`} onClick={() => setActiveTab('marketplace')}>
              🏪 Marketplace
            </Button>
            <Button className={`${styles.tab} ${activeTab === 'activity' ? styles.active : ''}`} onClick={() => setActiveTab('activity')}>
              🚀 Activity
            </Button>
          </div>

          <div className={styles.content}>
            <div className={styles.mainSection}>
              {activeTab === 'posts' && (
                <>
                  <div className={styles.postForm}>
                    <form onSubmit={handlePost}>
                      <div className={styles.mentionInputWrapper}>
                        <MentionInput
                          ref={groupMentionRef}
                          value={postContent}
                          onChange={setPostContent}
                          placeholder="Share something with the group..."
                          rows={3}
                          className={styles.groupPostTextarea}
                        />
                        <Button
                          type="button"
                          onClick={() => groupMentionRef.current?.insertAtCursor('@')}
                          className={styles.mentionBtn}
                          title="Mention someone"
                        >
                          @
                        </Button>
                      </div>
                      <div className={styles.postFormRow}>
                        <ImageUploader images={postImages} onChange={setPostImages} maxImages={6} />
                        <Button type="submit" disabled={posting || !postContent.trim()} variant="primary">
                          {posting ? 'Posting...' : 'Post'}
                        </Button>
                      </div>
                    </form>
                  </div>

                  <div className={styles.postsList}>
                    {group.posts.length === 0 ? (
                      <EmptyState icon="💬" title="No posts yet" description="Be the first to post in this group!" />
                    ) : (
                      group.posts.map(post => (
                        <div key={post.id} className={`${styles.postCard} ${post.pinned ? styles.pinnedCard : ''}`}>
                          <div className={styles.postHeader}>
                            <div className={styles.postAuthor}>
                              <Link href={getUserProfileUrl(post.user)} className={styles.authorAvatar}>
                                {post.user.image ? <IpfsImage src={post.user.image} alt="" thumbWidth={256} /> : <span>{(post.user.name?.[0] || 'U').toUpperCase()}</span>}
                              </Link>
                              <div>
                                <Link href={getUserProfileUrl(post.user)} className={styles.authorName}>{post.user.name || 'Unknown'}</Link>
                                <span className={styles.postDate}>{new Date(post.createdAt).toLocaleDateString()}</span>
                              </div>
                            </div>
                            <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                              {isPostOwner(post) && (
                                <Button
                                  onClick={() => handlePin('groupPost', post.id, post.pinned)}
                                  className={`${styles.pinBtn} ${post.pinned ? styles.pinBtnActive : ''}`}
                                  title={post.pinned ? 'Unpin' : 'Pin to top'}
                                >
                                  {post.pinned ? '📌' : '📍'}
                                </Button>
                              )}
                              {isPostOwner(post) && (
                                <Button onClick={() => setDeletePostTarget(post.id)} className={styles.deletePostBtn} title="Delete">×</Button>
                              )}
                            </div>
                          </div>
                          <p className={styles.postContent}><HashtagText text={post.content} mentionLinks /></p>
                          <TranslateButton text={post.content} />
                          {post.imageUrl && (
                            <div className={styles.postImage}>
                              <IpfsImage src={post.imageUrl} alt="Post attachment" thumbWidth={512} />
                            </div>
                          )}
                          <div className={styles.postFooter}>
                            <Button onClick={() => handleLikePost(post.id, post.likes)} className={styles.likeBtn}>
                              ♥ {post.likes}
                            </Button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </>
              )}

              {activeTab === 'buys' && (
                <div className={styles.buysSection}>
                  {group.isMember && (
                    <div className={styles.buysActions}>
                      <Button onClick={() => setShowBuyModal(true)} className={styles.createBuyBtn}>+ Create Group Buy</Button>
                    </div>
                  )}

                  {selectedBuySupporters && (
                    <div className={styles.supportersModal}>
                      <div className={styles.supportersHeader}>
                        <h3>Supporters</h3>
                        <Button onClick={() => setSelectedBuySupporters(null)} className={styles.closeBtn}>×</Button>
                      </div>
                      {loadingSupporters ? (
                        <p className={styles.loadingSmall}>Loading supporters...</p>
                      ) : selectedBuySupporters.length === 0 ? (
                        <EmptyState icon="🤝" title="No supporters yet" description="Be the first to support this group buy!" />
                      ) : (
                        <div className={styles.supportersList}>
                          {selectedBuySupporters.map(s => (
                            <div key={s.id} className={styles.supporterItem}>
                              <Link href={getUserProfileUrl(s.user)} className={styles.supporterAvatar}>
                                {s.user.image ? <IpfsImage src={s.user.image} alt="" thumbWidth={256} /> : <span>{(s.user.name?.[0] || 'U').toUpperCase()}</span>}
                              </Link>
                              <div className={styles.supporterInfo}>
                                <span>{s.user.name || 'Unknown'}</span>
                                <span className={styles.supporterDate}>{new Date(s.createdAt).toLocaleDateString()}</span>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {selectedBuy && !selectedBuySupporters && (
                    <div className={styles.buyDetail}>
                      <Button onClick={() => setSelectedBuy(null)} className={styles.backBtn}>← Back to buys</Button>
                      <h2>{selectedBuy.title}</h2>
                      {selectedBuy.description && <p className={styles.buyDescription}>{selectedBuy.description}</p>}
                      {selectedBuy.productImage && (
                        <div className={styles.buyProductImage}><IpfsImage src={selectedBuy.productImage} alt="" /></div>
                      )}
                      <div className={styles.buyStats}>
                        <div className={styles.buyStatItem}>
                          <span className={styles.buyStatLabel}>Target</span>
                          <span className={styles.buyStatValue}>${selectedBuy.targetPrice}</span>
                        </div>
                        <div className={styles.buyStatItem}>
                          <span className={styles.buyStatLabel}>Current</span>
                          <span className={styles.buyStatValue}>${selectedBuy.currentPrice}</span>
                        </div>
                        <div className={styles.buyStatItem}>
                          <span className={styles.buyStatLabel}>Supporters</span>
                          <span className={styles.buyStatValue}>{selectedBuy.currentSupporters}/{selectedBuy.minSupporters}</span>
                        </div>
                      </div>
                      <div className={styles.buyProgress}>
                        <div className={styles.buyProgressBar} style={{ width: `${postProgress(selectedBuy)}%` }} />
                      </div>
                      <span className={`${styles.buyStatus} ${styles[selectedBuy.status.toLowerCase()]}`}>{selectedBuy.status}</span>
                      {selectedBuy.productUrl && (
                        <a href={selectedBuy.productUrl} target="_blank" rel="noopener noreferrer" className={styles.productLink}>
                          View Product →
                        </a>
                      )}
                      {selectedBuy.currentSupporters > 0 && (
                        <Button className={styles.viewSupportersBtn} onClick={() => handleViewSupporters(selectedBuy.id)}>
                          View {selectedBuy.currentSupporters} supporter{selectedBuy.currentSupporters > 1 ? 's' : ''}
                        </Button>
                      )}
                      {isBuyOwner(selectedBuy) && selectedBuy.status === 'ACTIVE' && (
                        selectedBuy.currentSupporters >= selectedBuy.minSupporters ? (
                          <Button
                            className={styles.viewSupportersBtn}
                            onClick={() => handleSubmitBuyToSupplier(selectedBuy.id)}
                            disabled={submittingBuyId === selectedBuy.id}
                          >
                            {submittingBuyId === selectedBuy.id ? 'Submitting...' : '📤 Submit supplier request'}
                          </Button>
                        ) : (
                          <p className={styles.buyOrganizer}>
                            Pledges first: {selectedBuy.currentSupporters}/{selectedBuy.minSupporters} supporters — submit to a supplier once the minimum is met. Members can also pledge trade offers after submit.
                          </p>
                        )
                      )}
                      {linkedRequest && (
                        <div className={styles.buyOrganizer} style={{ marginTop: 8 }}>
                          📦 Supplier request:{' '}
                          <Link href={`/requests/${linkedRequest.id}`}>{linkedRequest.title}</Link>
                          {' '}— submit trade offers there (barter-friendly 🤝).
                        </div>
                      )}
                      <p className={styles.buyOrganizer}>
                        Organized by <Link href={getUserProfileUrl(selectedBuy.organizer)}>{selectedBuy.organizer.name || 'Unknown'}</Link>
                      </p>
                    </div>
                  )}

                  {!selectedBuy && !selectedBuySupporters && (
                    <div className={styles.buysGrid}>
                      {group.groupBuys && group.groupBuys.length > 0 ? (
                        group.groupBuys.map(buy => (
                          <div key={buy.id} className={`${styles.buyCard} ${buy.status === 'COMPLETED' ? styles.buyCompleted : ''}`}>
                            <div className={styles.buyCardHeader}>
                              <h3 onClick={() => setSelectedBuy(buy)} className={styles.buyTitle}>{buy.title}</h3>
                              {isBuyOwner(buy) && (
                                <Button onClick={() => setDeleteBuyTarget(buy.id)} className={styles.deleteBuyBtn} title="Delete">×</Button>
                              )}
                            </div>
                            {buy.description && <p className={styles.buyCardDesc}>{buy.description.slice(0, 100)}...</p>}
                            {buy.productImage && (
                              <div className={styles.buyCardImage}><IpfsImage src={buy.productImage} alt="" thumbWidth={512} /></div>
                            )}
                            <div className={styles.buyCardStats}>
                              <span>${buy.currentPrice} / ${buy.targetPrice}</span>
                              <span>{buy.currentSupporters}/{buy.minSupporters} supporters</span>
                            </div>
                            <div className={styles.buyProgress}>
                              <div className={styles.buyProgressBar} style={{ width: `${postProgress(buy)}%` }} />
                            </div>
                            <div className={styles.buyCardActions}>
                              <span className={`${styles.buyStatus} ${styles[buy.status.toLowerCase()]}`}>{buy.status}</span>
                              {buy.status === 'ACTIVE' && group.isMember && (
                                <Button
                                  onClick={() => handleSupportBuy(buy.id)}
                                  disabled={supportingBuyId === buy.id}
                                  className={styles.supportBtn}
                                >
                                  {supportingBuyId === buy.id ? '...' : 'Support'}
                                </Button>
                              )}
                            </div>
                          </div>
                        ))
                      ) : (
                        <EmptyState icon="🛒" title="No group buys yet" description="Create one to pool resources with the group!" />
                      )}
                    </div>
                  )}
                </div>
              )}

              {activeTab === 'requests' && (
                <div className={styles.requestsSection}>
                  <div className={styles.requestsActions}>
                    <Button onClick={() => setShowRequestModal(true)} className={styles.createRequestBtn}>+ Create Request</Button>
                    <Link href={`/requests?groupId=${params.id}`} className={styles.viewAllRequestsBtn}>View All Requests</Link>
                  </div>

                  {group.requests && group.requests.length > 0 ? (
                    <div className={styles.requestsList}>
                      {group.requests.map(req => (
                        <div key={req.id} className={styles.requestCard}>
                          <div className={styles.requestCardHeader}>
                            <Link href={`/requests/${req.id}`} className={styles.requestCardTitle}>{req.title}</Link>
                            <div className={styles.requestCardActions}>
                              <span className={`badge badge-${req.status.toLowerCase()}`}>{req.status}</span>
                              <span className={`badge badge-${req.priority.toLowerCase()}`}>{req.priority}</span>
                              {isReqOwner(req) && (
                                <Button onClick={() => setDeleteReqTarget(req.id)} className={styles.deleteSmallBtn} title="Delete">×</Button>
                              )}
                            </div>
                          </div>
                          {req.description && <p className={styles.requestCardDesc}>{req.description.slice(0, 150)}...</p>}
                          <div className={styles.requestCardMeta}>
                            <span>{REQUEST_CATEGORY_MAP.get(req.category)?.icon || '📋'} {REQUEST_CATEGORY_MAP.get(req.category)?.label || humanizeEnum(req.category)}</span>
                            {req.goalAmount && <span>Goal: ${req.goalAmount}</span>}
                            {req.currentFunding > 0 && <span>Funded: ${req.currentFunding}</span>}
                            <span>💬 {req._count.comments}</span>
                            <span>✓ {req._count.fulfillments}</span>
                            <span className={styles.requestDate}>{new Date(req.createdAt).toLocaleDateString()}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <EmptyState icon="📋" title="No requests yet" description="Create one to ask the group for help!" />
                  )}
                </div>
              )}

              {activeTab === 'marketplace' && (
                <div className={styles.marketplaceSection}>
                  <div className={styles.marketplaceActions}>
                    <Button onClick={() => setShowMarketplaceModal(true)} className={styles.linkProductBtn}>+ Link Marketplace Product</Button>
                  </div>

                  {group.marketplaceProducts && group.marketplaceProducts.length > 0 ? (
                    <div className={styles.marketplaceGrid}>
                      {group.marketplaceProducts.map(product => (
                        <Link key={product.id} href={`/products/${product.id}`} className={styles.marketplaceCard}>
                          <div className={styles.marketplaceImage}>
                            {product.imageUrl ? (
                              <IpfsImage src={product.imageUrl} alt={product.title} thumbWidth={512} />
                            ) : (
                              <div className={styles.marketplacePlaceholder}>📦</div>
                            )}
                          </div>
                          <div className={styles.marketplaceInfo}>
                            <h3>{product.title}</h3>
                            {product.price && <span className={styles.marketplacePrice}>${product.price}</span>}
                            <div className={styles.marketplaceTags}>
                              <span className={`badge badge-${product.type.toLowerCase()}`}>{humanizeEnum(product.type)}</span>
                              {product.condition && <span className={styles.marketplaceCondition}>{humanizeEnum(product.condition)}</span>}
                            </div>
                          </div>
                          <div className={styles.marketplaceActions}>
                            {group.isAdmin && (
                              <Button onClick={(e) => { e.preventDefault(); setUnlinkTarget(product.id); }} className={styles.unlinkBtn}>Unlink</Button>
                            )}
                          </div>
                        </Link>
                      ))}
                    </div>
                  ) : (
                    <EmptyState icon="🛍️" title="No products linked yet" description="Link products relevant to this group!" />
                  )}
                </div>
              )}

              {activeTab === 'activity' && (
                <div className={styles.activitySection}>
                  {loadingActivity ? (
                    <div className={styles.loading}>Loading activity...</div>
                  ) : (
                    <>
                      {activity.projects.length > 0 && (
                        <div className={styles.activityGroup}>
                          <h3>🚀 Projects</h3>
                          <div className={styles.activityGrid}>
                            {activity.projects.map(p => (
                              <Link key={p.id} href={`/projects/${p.id}`} className={styles.activityCard}>
                                <span className={styles.activityTitle}>{p.title}</span>
                                <span className={styles.activityMeta}>{getCategoryIcon(p.category || '')} {getCategoryLabel(p.category || '')} · {getProjectStatusIcon(p.status)} {getProjectStatusLabel(p.status)}</span>
                                <span className={styles.activityAuthor}>by {p.user.name}</span>
                              </Link>
                            ))}
                          </div>
                        </div>
                      )}
                      {activity.requests.length > 0 && (
                        <div className={styles.activityGroup}>
                          <h3>📝 Requests</h3>
                          <div className={styles.activityGrid}>
                            {activity.requests.map(r => (
                              <Link key={r.id} href={`/requests/${r.id}`} className={styles.activityCard}>
                                <span className={styles.activityTitle}>{r.title}</span>
                                <span className={styles.activityMeta}>{REQUEST_CATEGORY_MAP.get(r.category || '')?.icon || '📋'} {REQUEST_CATEGORY_MAP.get(r.category || '')?.label || humanizeEnum(r.category)} · {humanizeEnum(r.status)}</span>
                                <span className={styles.activityAuthor}>by {r.user.name}</span>
                              </Link>
                            ))}
                          </div>
                        </div>
                      )}
                      {activity.products.length > 0 && (
                        <div className={styles.activityGroup}>
                          <h3>🛒 Products</h3>
                          <div className={styles.activityGrid}>
                            {activity.products.map(p => (
                              <Link key={p.id} href={`/products/${p.id}`} className={styles.activityCard}>
                                {p.imageUrl && <IpfsImage src={p.imageUrl} alt="" className={styles.activityImage} thumbWidth={256} />}
                                <span className={styles.activityTitle}>{p.title}</span>
                                <span className={styles.activityMeta}>${p.price} · {p.type}</span>
                                <span className={styles.activityAuthor}>by {p.user.name}</span>
                              </Link>
                            ))}
                          </div>
                        </div>
                      )}
                      {activity.events.length > 0 && (
                        <div className={styles.activityGroup}>
                          <h3>📅 Events</h3>
                          <div className={styles.activityGrid}>
                            {activity.events.map(e => (
                              <Link key={e.id} href={`/events/${e.id}`} className={styles.activityCard}>
                                <span className={styles.activityTitle}>{e.title}</span>
                                <span className={styles.activityMeta}>{e.eventDate ? new Date(e.eventDate).toLocaleDateString() : ''} · {e.location}</span>
                                <span className={styles.activityAuthor}>{e.joinerCount} attending</span>
                              </Link>
                            ))}
                          </div>
                        </div>
                      )}
                      {Object.values(activity).every(arr => arr.length === 0) && (
                        <EmptyState icon="📊" title="No member activity yet" description="Activity will appear here as members participate." />
                      )}
                    </>
                  )}
                </div>
              )}
            </div>

            <div className={styles.sidebar}>
              <div className={styles.membersCard}>
                <h3>Members ({group._count.members})</h3>
                <div className={styles.membersList}>
                  {group.members.map(member => (
                    <Link href={getUserProfileUrl(member.user)} key={member.id} className={styles.memberItem}>
                      {member.user.image ? (
                        <IpfsImage src={member.user.image} alt="" thumbWidth={256} />
                      ) : (
                        <div className={styles.memberPlaceholder}>{(member.user.name?.[0] || 'U').toUpperCase()}</div>
                      )}
                      <div className={styles.memberInfo}>
                        <span>{member.user.name || 'Unknown'}</span>
                        {member.role === 'ADMIN' && <span className={styles.adminBadge}>Admin</span>}
                      </div>
                    </Link>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </>
      )}

      {/* Edit Modal */}
      {showEditModal && (
        <div className="modal-overlay" onClick={() => setShowEditModal(false)}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <h2>Edit Group</h2>
            <form onSubmit={handleSaveGroup}>
              <div className="form-group">
                <label htmlFor="name">Name</label>
                <input type="text" value={editForm.name} onChange={e => setEditForm({ ...editForm, name: e.target.value })} required  id="name"/>
              </div>
              <div className="form-group">
                <label htmlFor="description">Description</label>
                <textarea value={editForm.description} onChange={e => setEditForm({ ...editForm, description: e.target.value })} rows={3}  id="description"/>
              </div>
              <div className="form-group">
                <label>Group Image</label>
                <ImageUploader images={editForm.imageUrl ? [editForm.imageUrl] : []} onChange={urls => setEditForm({ ...editForm, imageUrl: urls[0] || '' })} maxImages={1} />
                <label htmlFor="group-image-url">…or paste an image URL</label>
                <input type="url" value={editForm.imageUrl} onChange={e => setEditForm({ ...editForm, imageUrl: e.target.value })} placeholder="https://..."  id="group-image-url"/>
              </div>
              <div className="form-group">
                <label>Cover Image</label>
                <ImageUploader images={editForm.coverImage ? [editForm.coverImage] : []} onChange={urls => setEditForm({ ...editForm, coverImage: urls[0] || '' })} maxImages={1} />
                <label htmlFor="cover-image-url">…or paste a cover URL</label>
                <input type="url" value={editForm.coverImage} onChange={e => setEditForm({ ...editForm, coverImage: e.target.value })} placeholder="https://..."  id="cover-image-url"/>
              </div>
              <div className="form-group">
                <label className={styles.checkboxLabel}>
                  <input type="checkbox" checked={editForm.isPrivate} onChange={e => setEditForm({ ...editForm, isPrivate: e.target.checked })} />
                  Private Group
                </label>
              </div>
              <div className="form-group">
                <label>Hashtags</label>
                <HashtagInput value={editForm.hashtags} onChange={(tags) => setEditForm({ ...editForm, hashtags: tags })} placeholder="Add hashtags..." />
              </div>
              <div className="form-group">
                <label className={styles.checkboxLabel}>
                  <input type="checkbox" checked={editAcceptsDonations} onChange={e => setEditAcceptsDonations(e.target.checked)} />
                  Accept donations for this group
                </label>
              </div>
              {editAcceptsDonations && (
                <div className="form-group">
                  <label>Donation addresses</label>
                  <DonationAddressPicker
                    savedAddresses={userDonationAddrs}
                    selectedAddresses={editSelectedDonationAddrs}
                    onAddressesChange={setEditSelectedDonationAddrs}
                  />
                </div>
              )}
              <div className={styles.modalActions}>
                <Button type="submit" variant="primary" disabled={saving}>{saving ? 'Saving...' : 'Save'}</Button>
                <Button type="button" variant="ghost" onClick={() => setShowEditModal(false)}>Cancel</Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Create Buy Modal */}
      {showBuyModal && (
        <div className="modal-overlay" onClick={() => setShowBuyModal(false)}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <h2>Create Group Buy</h2>
            <p className={styles.buyModalDesc}>Pool resources with group members to get a better deal on a product or service.</p>
            <form onSubmit={handleCreateBuy}>
              <div className="form-group">
                <label htmlFor="title">Title *</label>
                <input type="text" value={buyForm.title} onChange={e => setBuyForm({ ...buyForm, title: e.target.value })} placeholder="e.g., Bulk Order: Organic Coffee" required  id="title"/>
              </div>
              <div className="form-group">
                <label htmlFor="description-2">Description</label>
                <textarea value={buyForm.description} onChange={e => setBuyForm({ ...buyForm, description: e.target.value })} rows={3} placeholder="What are we buying together?"  id="description-2"/>
              </div>
              <div className="form-row">
                <div className="form-group">
                  <label htmlFor="target-price">Target Price ($) *</label>
                  <input type="number" value={buyForm.targetPrice} onChange={e => setBuyForm({ ...buyForm, targetPrice: e.target.value })} placeholder="100" step="0.01" min="1" required  id="target-price"/>
                </div>
                <div className="form-group">
                  <label htmlFor="min-supporters">Min Supporters *</label>
                  <input type="number" value={buyForm.minSupporters} onChange={e => setBuyForm({ ...buyForm, minSupporters: e.target.value })} placeholder="5" min="2" required  id="min-supporters"/>
                </div>
              </div>
              <div className="form-group">
                <label htmlFor="product-url-external">Product URL (external)</label>
                <input type="url" value={buyForm.productUrl} onChange={e => setBuyForm({ ...buyForm, productUrl: e.target.value })} placeholder="https://..."  id="product-url-external"/>
              </div>
              <div className="form-group">
                <label htmlFor="product-image-url">Product Image URL</label>
                <input type="url" value={buyForm.productImage} onChange={e => setBuyForm({ ...buyForm, productImage: e.target.value })} placeholder="https://..."  id="product-image-url"/>
              </div>
              <div className={styles.modalActions}>
                <Button type="submit" variant="primary" disabled={creatingBuy}>{creatingBuy ? 'Creating...' : 'Create Group Buy'}</Button>
                <Button type="button" variant="ghost" onClick={() => setShowBuyModal(false)}>Cancel</Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Create Request Modal */}
      {showRequestModal && (
        <div className="modal-overlay" onClick={() => setShowRequestModal(false)}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <h2>Create Request</h2>
            <p className={styles.buyModalDesc}>Ask the group for help, funding, or collaboration on a project or need.</p>
            <form onSubmit={handleCreateRequest}>
              <div className="form-group">
                <label htmlFor="title-2">Title *</label>
                <input type="text" value={requestForm.title} onChange={e => setRequestForm({ ...requestForm, title: e.target.value })} placeholder="e.g., Need funding for community garden" required  id="title-2"/>
              </div>
              <div className="form-group">
                <label htmlFor="description-3">Description</label>
                <textarea value={requestForm.description} onChange={e => setRequestForm({ ...requestForm, description: e.target.value })} rows={3} placeholder="Describe what you need..."  id="description-3"/>
              </div>
              <div className="form-row">
                <div className="form-group">
                  <label htmlFor="category">Category</label>
                  <select value={requestForm.category} onChange={e => setRequestForm({ ...requestForm, category: e.target.value })} id="category">
                    <option value="FUNDING">Funding</option>
                    <option value="COLLABORATION">Collaboration</option>
                    <option value="HELP_NEEDED">Help Needed</option>
                    <option value="RESOURCE">Resource</option>
                  </select>
                </div>
                <div className="form-group">
                  <label htmlFor="priority">Priority</label>
                  <select value={requestForm.priority} onChange={e => setRequestForm({ ...requestForm, priority: e.target.value })} id="priority">
                    <option value="LOW">Low</option>
                    <option value="MEDIUM">Medium</option>
                    <option value="HIGH">High</option>
                    <option value="URGENT">Urgent</option>
                  </select>
                </div>
              </div>
              <div className="form-row">
                <div className="form-group">
                  <label htmlFor="budget">Budget ($)</label>
                  <input type="number" value={requestForm.budget} onChange={e => setRequestForm({ ...requestForm, budget: e.target.value })} placeholder="Optional" step="0.01"  id="budget"/>
                </div>
                <div className="form-group">
                  <label htmlFor="goal-amount">Goal Amount ($)</label>
                  <input type="number" value={requestForm.goalAmount} onChange={e => setRequestForm({ ...requestForm, goalAmount: e.target.value })} placeholder="Funding goal" step="0.01"  id="goal-amount"/>
                </div>
              </div>
              <div className="form-group">
                <label className={styles.checkboxLabel}>
                  <input type="checkbox" checked={requestForm.isPublic} onChange={e => setRequestForm({ ...requestForm, isPublic: e.target.checked })} />
                  Make Public (visible outside this group)
                </label>
              </div>
              <div className={styles.modalActions}>
                <Button type="submit" variant="primary" disabled={creatingRequest}>{creatingRequest ? 'Creating...' : 'Create Request'}</Button>
                <Button type="button" variant="ghost" onClick={() => setShowRequestModal(false)}>Cancel</Button>
              </div>
            </form>
          </div>
        </div>
      )}

      <LinkedItemsSection entityType="GROUP" entityId={params.id as string} currentUserId={session?.user?.id} />

      {/* Marketplace Link Modal */}
      {showMarketplaceModal && (
        <div className="modal-overlay" onClick={() => setShowMarketplaceModal(false)}>
          <div className="modal modal-lg" onClick={e => e.stopPropagation()}>
            <h2>Link Marketplace Product</h2>
            <p className={styles.buyModalDesc}>Search for products on the marketplace to link to this group.</p>
            <div className={styles.marketplaceSearchRow}>
              <input
                type="text"
                value={marketplaceSearch}
                onChange={e => setMarketplaceSearch(e.target.value)}
                placeholder="Search products..."
                className={styles.marketplaceSearchInput}
                onKeyDown={e => { if (e.key === 'Enter') searchMarketplace() }}
              />
              <Button onClick={searchMarketplace} className={styles.searchBtn}>Search</Button>
            </div>
            {marketplaceResults.length > 0 && (
              <div className={styles.marketplaceSearchResults}>
                {marketplaceResults.map(product => (
                  <div key={product.id} className={styles.marketplaceSearchResult}>
                    <div className={styles.searchResultInfo}>
                      <h4>{product.title}</h4>
                      {product.price && <span className={styles.searchResultPrice}>${product.price}</span>}
                      <span className={`badge badge-${product.type.toLowerCase()}`}>{product.type}</span>
                    </div>
                    <Button onClick={() => handleLinkProduct(product)} disabled={linkingProduct} className={styles.linkBtn}>
                      {linkingProduct ? '...' : 'Link'}
                    </Button>
                  </div>
                ))}
              </div>
            )}
            <div className={styles.modalActions}>
              <Button type="button" variant="ghost" onClick={() => setShowMarketplaceModal(false)}>Close</Button>
            </div>
          </div>
        </div>
      )}
    </div>
    
      <ConfirmDialog
        isOpen={!!deletePostTarget}
        onClose={() => setDeletePostTarget(null)}
        onConfirm={handleDeletePost}
        title="Delete Post"
        message="Delete this post? This cannot be undone."
        confirmLabel="Delete"
        variant="danger"
      />
      <ConfirmDialog
        isOpen={!!deleteBuyTarget}
        onClose={() => setDeleteBuyTarget(null)}
        onConfirm={handleDeleteBuy}
        title="Delete Group Buy"
        message="Delete this group buy?"
        confirmLabel="Delete"
        variant="danger"
      />
      <ConfirmDialog
        isOpen={!!deleteReqTarget}
        onClose={() => setDeleteReqTarget(null)}
        onConfirm={handleDeleteRequest}
        title="Delete Request"
        message="Delete this request?"
        confirmLabel="Delete"
        variant="danger"
      />
      <ConfirmDialog
        isOpen={!!unlinkTarget}
        onClose={() => setUnlinkTarget(null)}
        onConfirm={handleUnlinkProduct}
        title="Unlink Product"
        message="Unlink this product from the group?"
        confirmLabel="Unlink"
        variant="warning"
      />
      <ConfirmDialog
        isOpen={deleteGroupOpen}
        onClose={() => setDeleteGroupOpen(false)}
        onConfirm={handleDeleteGroup}
        title="Delete Group"
        message="Delete this entire group? This cannot be undone. All posts, memberships, and data will be permanently removed."
        confirmLabel="Delete Group"
        variant="danger"
      />
      {showFreshSheet && group && (
        <NextStepsSheet
          open
          entityType="GROUP"
          entityId={group.id}
          title={group.name || 'Group'}
          image={group.imageUrl || null}
          detailUrl={`/groups/${group.id}`}
          extraAction={{ label: '🚀 Start a project with this group', href: `/projects/new?fromGroup=${group.id}` }}
          onClose={dismissFreshSheet}
          onView={dismissFreshSheet}
        />
      )}
      {qrAddr && (
        <QRCodeModal
          isOpen={true}
          onClose={() => setQrAddr(null)}
          currency={qrAddr.label || qrAddr.currency}
          address={qrAddr.address}
        />
      )}
    </ErrorBoundary>
  )
}

export default function GroupDetailPage() {
  return (
    <Suspense fallback={<Loading size="medium" />}>
      <GroupDetailContent />
    </Suspense>
  )
}
