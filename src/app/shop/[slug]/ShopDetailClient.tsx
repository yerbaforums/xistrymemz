'use client'

import { useState, useEffect } from 'react'
import Link from 'next/link'
import { useSession } from 'next-auth/react'
import LinkedItemsSection from '@/components/LinkedItemsSection'
import styles from './page.module.css'
import { SHOP_CATEGORY_MAP } from '@/lib/shop-categories'
import { useToast } from '@/context/ToastContext'
import { getUserProfileUrl, humanizeEnum } from '@/lib/utils'
import { QRCodeModal } from '@/components/QRCodeModal'
import { DonationActions } from '@/components/DonationActions'
import ImageUploader from '@/components/ImageUploader'
import MentionInput from '@/components/MentionInput'
import TranslateButton from '@/components/TranslateButton'
import BookAppointmentModal from '@/components/BookAppointmentModal'
import { EmptyState } from '@/components/EmptyState'
import ShareBar from '@/components/ShareBar'
import EntityActions from '@/components/EntityActions'
import { CRYPTO_LOGOS } from '@/lib/constants'
import RoleBadge from '@/components/RoleBadge'
import Rating from '@/components/Rating'
import Loading from '@/components/Loading'
import HashtagText from '@/components/HashtagText'
import LinkPreview from '@/components/LinkPreview'
import { SERVICE_CATEGORY_LABELS, SERVICE_CATEGORY_ICONS } from '@/types/service'
import Button from '@/components/ui/Button'
import PinToBoardButton from '@/components/PinToBoardButton'
import Breadcrumbs from '@/components/Breadcrumbs'
import ApprovalBadge from '@/components/ApprovalBadge'
import IpfsImage from '@/components/IpfsImage'
import IpfsCover from '@/components/IpfsCover'


interface UserLink {
  id: string
  type: string
  url: string
  label?: string | null
  icon?: string | null
  sortOrder: number
}

interface DonationAddr {
  id: string
  currency: string
  address: string
  label: string | null
  qrCodeUrl: string | null
  showQR: boolean
}

interface ShopData {
  shopName: string | null
  shopAbout: string | null
  shopImage: string | null
  shopCoverImage: string | null
  shopCoverStyle: string
  shopSlug: string | null
  shopCategory: string | null
  isShopApproved: boolean
  user: {
    id: string
    name: string | null
    username: string | null
    image: string | null
    userClass: string | null
    location: string | null
    website: string | null
    createdAt: string
    role: string
  }
  links: UserLink[]
  donationAddresses: DonationAddr[]
  productCount: number
  serviceCount: number
  rentalCount: number
  ratingCount: number
  avgRating: number
  products: Array<{
    id: string
    title: string
    description: string | null
    price: number | null
    type: string
    category: string | null
    condition: string | null
    location: string | null
    imageUrl: string | null
    published: boolean
    pinned: boolean
    createdAt: string
  }>
  services: Array<{
    id: string
    title: string
    description: string | null
    price: number | null
    category: string
    duration: number | null
    location: string | null
    isRemote: boolean
    imageUrl: string | null
    isActive: boolean
    createdAt: string
    user: { name: string | null; image: string | null }
  }>
  rentals: Array<{
    id: string
    title: string
    description: string | null
    price: number | null
    type: string
    category: string | null
    condition: string | null
    location: string | null
    imageUrl: string | null
    published: boolean
    pinned: boolean
    rentalDaily: number | null
    rentalWeekly: number | null
    rentalMonthly: number | null
    createdAt: string
  }>
  posts: Array<{
    id: string
    content: string
    imageUrl: string | null
    pinned: boolean
    likes: number
    createdAt: string
    user: { id: string; name: string | null; image: string | null }
  }>
}

const CLASS_ICONS: Record<string, string> = {
  Healer: '💚', Revealer: '👁️', Seer: '🔮', Teacher: '📚', Guide: '🧭',
  Warrior: '⚔️', Guardian: '🛡️', Sage: '🦉', Mystic: '✨', Architect: '🏗️',
  Artist: '🎨', Builder: '🔨', Explorer: '🌍', Mentor: '🌟'
}

function LinkCard({ link }: { link: UserLink }) {
  const socialType = ['twitter', 'github', 'instagram', 'linkedin', 'youtube', 'tiktok', 'discord', 'telegram'].includes(link.type)
    ? link.type : 'website'
  const iconMap: Record<string, string> = {
    twitter: '/social-logos/twitter.svg', github: '/social-logos/github.svg',
    instagram: '/social-logos/instagram.svg', linkedin: '/social-logos/linkedin.svg',
    youtube: '/social-logos/youtube.svg', tiktok: '/social-logos/tiktok.svg',
    discord: '/social-logos/discord.svg', telegram: '/social-logos/telegram.svg',
    website: '🔗'
  }
  const iconSrc = link.icon || iconMap[socialType]
  return (
    <a href={link.url} target="_blank" rel="noopener noreferrer" className={styles.linkPill}>
      {iconSrc.startsWith('/') ? (
        <img src={iconSrc} alt={link.label || link.type} width={14} height={14} />
      ) : (
        <span>{iconSrc}</span>
      )}
      <span>{link.label || link.type}</span>
    </a>
  )
}

function CompactDonation({ donation }: { donation: DonationAddr }) {
  const [qrOpen, setQrOpen] = useState(false)
  const shortAddr = donation.address.length > 8
    ? donation.address.slice(0, 3) + '...' + donation.address.slice(-3)
    : donation.address

  return (
    <>
      <div className={styles.compactDonationCard} onClick={() => setQrOpen(true)}>
        <img src={`/crypto-logos/${CRYPTO_LOGOS[donation.currency] || 'crypto.svg'}`} alt="" width={14} height={14} />
        <span className={styles.compactDonationLabel}>{donation.label || donation.currency}</span>
        <code className={styles.compactDonationAddr} title={donation.address}>{shortAddr}</code>
      </div>
      {qrOpen && <QRCodeModal isOpen={true} onClose={() => setQrOpen(false)} currency={donation.label || donation.currency} address={donation.address} />}
    </>
  )
}

export default function ShopDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  const { data: session } = useSession()
  const { success, error } = useToast()
  const [shop, setShop] = useState<ShopData | null>(null)
  const [loading, setLoading] = useState(true)
  const [isOwner, setIsOwner] = useState(false)
  const [activeTab, setActiveTab] = useState<'products' | 'services' | 'rentals' | 'posts' | 'reviews' | 'about'>('products')
  const [showEditModal, setShowEditModal] = useState(false)
  const [editForm, setEditForm] = useState({ shopName: '', shopAbout: '', shopImage: '', shopCoverImage: '', shopCoverStyle: 'cover' })
  const [saving, setSaving] = useState(false)
  const [newPost, setNewPost] = useState('')
  const [newPostImages, setNewPostImages] = useState<string[]>([])
  const [showAppointmentModal, setShowAppointmentModal] = useState(false)
  const [, setShowShareModal] = useState(false)
  const [posting, setPosting] = useState(false)
  const [resolvedSlug, setResolvedSlug] = useState<string | null>(null)
  const [qrDonation, setQrDonation] = useState<DonationAddr | null>(null)

  useEffect(() => {
    let cancelled = false
    params.then(p => { if (!cancelled) setResolvedSlug(p.slug) })
    return () => { cancelled = true }
  }, [params])

  useEffect(() => {
    if (!resolvedSlug) return
    const controller = new AbortController()
    fetch(`/api/shop/public/${resolvedSlug}`, { signal: controller.signal })
      .then(res => res.ok ? res.json() : Promise.reject())
      .then(data => {
        setShop(data)
        setIsOwner(session?.user?.id === data.user.id)
        setEditForm({
          shopName: data.shopName || '',
          shopAbout: data.shopAbout || '',
          shopImage: data.shopImage || '',
          shopCoverImage: data.shopCoverImage || '',
          shopCoverStyle: data.shopCoverStyle || 'cover'
        })
      })
      .catch(() => error('Failed to load shop'))
      .finally(() => setLoading(false))
    return () => controller.abort()
  }, [resolvedSlug])

  const handleSaveShop = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try {
      const res = await fetch('/api/shop', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editForm)
      })
      if (res.ok) {
        success('Shop updated!')
        setShowEditModal(false)
        if (resolvedSlug) {
          fetch(`/api/shop/public/${resolvedSlug}`)
            .then(r => r.json())
            .then(data => setShop(data))
        }
      } else {
        const err = await res.json()
        error(err.error || 'Failed to update shop')
      }
    } catch {
      error('Failed to update shop')
    } finally {
      setSaving(false)
    }
  }

  const handleCreatePost = async (e: React.FormEvent) => {
    e.preventDefault()
    if ((!newPost.trim() && newPostImages.length === 0) || !shop) return
    setPosting(true)
    try {
      const res = await fetch('/api/posts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: newPost.trim(), images: newPostImages.length > 0 ? newPostImages : undefined })
      })
      if (res.ok) {
        setNewPost('')
        setNewPostImages([])
        if (resolvedSlug) {
          fetch(`/api/shop/public/${resolvedSlug}`)
            .then(r => r.json())
            .then(data => setShop(data))
        }
        success('Post published!')
      } else {
        const err = await res.json()
        error(err.error || 'Failed to post')
      }
    } catch {
      error('Failed to post')
    } finally {
      setPosting(false)
    }
  }

  const handleLikePost = async (postId: string, currentLikes: number) => {
    try {
      await fetch(`/api/posts/${postId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ likes: currentLikes + 1 })
      })
      if (resolvedSlug) {
        fetch(`/api/shop/public/${resolvedSlug}`)
          .then(r => r.json())
          .then(data => setShop(data))
      }
    } catch { /* ignore */ }
  }

  const handlePin = async (type: string, id: string, currentPinned: boolean) => {
    try {
      const res = await fetch('/api/pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type, id, pinned: !currentPinned })
      })
      if (res.ok && resolvedSlug) {
        fetch(`/api/shop/public/${resolvedSlug}`).then(r => r.json()).then(data => setShop(data))
      }
    } catch { /* ignore */ }
  }

  if (loading) return <Loading size="medium" />
  if (!shop) return <div className={styles.error}>Shop not found</div>

  const userClasses = shop.user.userClass?.split(',').map(c => c.trim()).filter(Boolean) || []

  return (
    <div className={styles.page}>
      <Link href="/shops" className={styles.backLink}>← Back to Shops</Link>
      <Breadcrumbs items={[
        { label: 'Home', href: '/' },
        { label: 'Shops', href: '/shops' },
        { label: shop.shopName || 'Shop' },
      ]} />
      <ShareBar entityType="SHOP" title={shop.shopName || 'Shop'} description={shop.shopAbout} image={shop.shopImage} variant="compact" />

      <div className={styles.shopHeader}>
        <IpfsCover
          src={shop.shopCoverImage}
          className={styles.coverImage}
          style={{ backgroundSize: shop.shopCoverStyle === 'contain' ? 'contain' : shop.shopCoverStyle === 'fill' ? '100% 100%' : shop.shopCoverStyle === 'repeat' ? 'auto' : 'cover', backgroundRepeat: shop.shopCoverStyle === 'repeat' ? 'repeat' : 'no-repeat', backgroundPosition: 'center' }}
        >
          {!shop.shopCoverImage && <div className={styles.coverGradient} />}
        </IpfsCover>
        <div className={styles.headerContent}>
          <div className={styles.avatarSection}>
            <div className={styles.avatar}>
              {shop.shopImage ? (
                <IpfsImage src={shop.shopImage} alt={shop.shopName || 'Shop'} thumbWidth={256} />
              ) : (
                <span>🏪</span>
              )}
            </div>
          </div>
          <div className={styles.shopInfo}>
            <div className={styles.nameRow}>
              <h1>{shop.shopName || 'Untitled Shop'}</h1>
              {(() => { const cat = SHOP_CATEGORY_MAP.get(shop.shopCategory || '') || SHOP_CATEGORY_MAP.get('OTHER'); return cat && shop.shopCategory !== 'OTHER' ? <span className={styles.categoryBadge}>{cat.icon} {cat.label}</span> : null })()}
              <RoleBadge role={shop.user.role} />
              {shop.isShopApproved && <ApprovalBadge />}
            </div>
            {userClasses.length > 0 && (
              <div className={styles.classes}>
                {userClasses.map(cls => (
                  <span key={cls} className={styles.classBadge}>
                    <span className={styles.classIcon}>{CLASS_ICONS[cls] || '👤'}</span>
                    {cls}
                  </span>
                ))}
              </div>
            )}
            <div className={styles.meta}>
              {shop.user.location && (
                <span className={styles.metaItem}>
                  <span>📍</span> {shop.user.location}
                </span>
              )}
              {shop.user.website && (
                <a href={shop.user.website.startsWith('http') ? shop.user.website : `https://${shop.user.website}`} target="_blank" rel="noopener noreferrer" className={styles.metaItem}>
                  <span>🔗</span> {shop.user.website.replace(/^https?:\/\//, '')}
                </a>
              )}
              <span className={styles.metaItem}>
                <span>📅</span> Joined {new Date(shop.user.createdAt).toLocaleDateString()}
              </span>
            </div>
            {(shop.links && shop.links.length > 0) && (
              <div className={styles.compactLinks}>
                {shop.links.slice(0, 6).map(link => (
                  <LinkCard key={link.id} link={link} />
                ))}
                {shop.links.length > 6 && (
                  <span className={styles.compactMore}>+{shop.links.length - 6} more</span>
                )}
              </div>
            )}
            {shop.donationAddresses.length > 0 && (
              <div className={styles.compactDonations}>
                {shop.donationAddresses.slice(0, 2).map(da => (
                  <CompactDonation key={da.id} donation={da} />
                ))}
                {shop.donationAddresses.length > 2 && (
                  <Button className={styles.compactDonationMore} variant="ghost" onClick={() => setActiveTab('about')}>
                    +{shop.donationAddresses.length - 2} more
                  </Button>
                )}
              </div>
            )}
            <div className={styles.stats}>
              <div className={styles.stat}>
                <span className={styles.statValue}>{shop.productCount}</span>
                <span className={styles.statLabel}>Products</span>
              </div>
              <div className={styles.stat}>
                <span className={styles.statValue}>{shop.serviceCount}</span>
                <span className={styles.statLabel}>Services</span>
              </div>
              <div className={styles.stat}>
                <span className={styles.statValue}>{shop.rentalCount}</span>
                <span className={styles.statLabel}>Rentals</span>
              </div>
              <div className={styles.stat}>
                <span className={styles.statValue}>{shop.ratingCount}</span>
                <span className={styles.statLabel}>Reviews</span>
              </div>
              <div className={styles.stat}>
                <span className={styles.statValue}>{shop.avgRating > 0 ? shop.avgRating.toFixed(1) : '—'}</span>
                <span className={styles.statLabel}>Rating</span>
              </div>
            </div>
          </div>
          <div className={styles.actions}>
            <Link href={getUserProfileUrl(shop.user)} className={styles.viewOwnerBtn}>
              View Owner Profile
            </Link>
            <Button variant="secondary" onClick={() => setShowAppointmentModal(true)} className={styles.viewOwnerBtn} style={{ fontSize: '0.78rem' }}>📅 Book</Button>
            {shop.shopSlug && <Button variant="secondary" onClick={() => setShowShareModal(true)} className={styles.viewOwnerBtn}>🔗 Share</Button>}
            {isOwner && (
              <Button variant="ghost" onClick={() => { setShowEditModal(true); setActiveTab('about'); }} className={styles.editBtn}>
                Edit Shop
              </Button>
            )}
          </div>
        </div>
      </div>

      {shop.shopAbout && (
        <div className={styles.aboutPreview}>
          <p>{shop.shopAbout}</p>
          <TranslateButton text={shop.shopAbout} />
        </div>
      )}

      <div className={styles.tabs}>
        <Button variant="ghost" className={`${styles.tab} ${activeTab === 'products' ? styles.active : ''}`} onClick={() => setActiveTab('products')}>
          Products ({shop.products.length})
        </Button>
        <Button variant="ghost" className={`${styles.tab} ${activeTab === 'services' ? styles.active : ''}`} onClick={() => setActiveTab('services')}>
          Services ({shop.services.length})
        </Button>
        <Button variant="ghost" className={`${styles.tab} ${activeTab === 'rentals' ? styles.active : ''}`} onClick={() => setActiveTab('rentals')}>
          Rentals ({shop.rentals.length})
        </Button>
        <Button variant="ghost" className={`${styles.tab} ${activeTab === 'posts' ? styles.active : ''}`} onClick={() => setActiveTab('posts')}>
          Posts ({shop.posts.length})
        </Button>
        <Button variant="ghost" className={`${styles.tab} ${activeTab === 'reviews' ? styles.active : ''}`} onClick={() => setActiveTab('reviews')}>
          Reviews
        </Button>
        <Button variant="ghost" className={`${styles.tab} ${activeTab === 'about' ? styles.active : ''}`} onClick={() => setActiveTab('about')}>
          About
        </Button>
      </div>

      <div className={styles.content}>
        {activeTab === 'products' && (
          <div className={styles.productsGrid}>
            {shop.products.length > 0 ? (
              shop.products.map(product => (
                <div key={product.id} className={styles.productCardWrapper}>
                  <Link href={`/products/${product.id}`} className={styles.productCard}>
                    {product.pinned && <span className={styles.pinnedBadge}>📌</span>}
                    {product.imageUrl ? (
                      <div className={styles.productImage}>
                        <IpfsImage src={product.imageUrl} alt={product.title} thumbWidth={512} />
                      </div>
                    ) : (
                      <div className={styles.productImagePlaceholder}>📦</div>
                    )}
                    <div className={styles.productInfo}>
                      <span className={`badge badge-${product.type.toLowerCase()}`}>{humanizeEnum(product.type)}</span>
                      {product.category && <span className={styles.productCategory}>{product.category}</span>}
                      <h3>{product.title}</h3>
                      {product.price && <p className={styles.price}>${product.price}</p>}
                      {product.condition && <p className={styles.condition}>{humanizeEnum(product.condition)}</p>}
                    </div>
                  </Link>
                  {isOwner && (
                    <Button
                      variant="ghost"
                      onClick={() => handlePin('product', product.id, product.pinned)}
                      className={`${styles.pinBtn} ${product.pinned ? styles.pinBtnActive : ''}`}
                      title={product.pinned ? 'Unpin' : 'Pin to top'}
                    >
                      {product.pinned ? '📌' : '📍'}
                    </Button>
                  )}
                </div>
              ))
            ) : (
              <EmptyState icon="🛒" title="No products listed yet" description="This shop hasn&apos;t listed any products yet." />
            )}
          </div>
        )}

        {activeTab === 'services' && (
          <div className={styles.productsGrid}>
            {shop.services.length > 0 ? (
              shop.services.map(service => (
                <Link key={service.id} href={`/services/${service.id}`} className={styles.productCard}>
                  {service.imageUrl ? (
                    <div className={styles.productImage}>
                      <IpfsImage src={service.imageUrl} alt={service.title} thumbWidth={512} />
                    </div>
                  ) : (
                    <div className={styles.productImagePlaceholder}>🔧</div>
                  )}
                  <div className={styles.productInfo}>
                    <span className="badge badge-service">
                      {SERVICE_CATEGORY_ICONS[service.category as keyof typeof SERVICE_CATEGORY_ICONS] || '🔧'} {SERVICE_CATEGORY_LABELS[service.category as keyof typeof SERVICE_CATEGORY_LABELS] || service.category}
                    </span>
                    <h3>{service.title}</h3>
                    {service.price && <p className={styles.price}>${service.price}</p>}
                    {service.duration && <p className={styles.condition}>{service.duration} min</p>}
                    <p className={styles.condition}>{service.isRemote ? '🌍 Remote' : `📍 ${service.location || 'Local'}`}</p>
                  </div>
                </Link>
              ))
            ) : (
              <EmptyState icon="🔧" title="No services offered yet" description="This shop hasn&apos;t added any services yet." />
            )}
          </div>
        )}

        {activeTab === 'rentals' && (
          <div className={styles.productsGrid}>
            {shop.rentals.length > 0 ? (
              shop.rentals.map(rental => (
                <Link key={rental.id} href={`/products/${rental.id}`} className={styles.productCard}>
                  {rental.imageUrl ? (
                    <div className={styles.productImage}>
                      <IpfsImage src={rental.imageUrl} alt={rental.title} thumbWidth={512} />
                    </div>
                  ) : (
                    <div className={styles.productImagePlaceholder}>🏠</div>
                  )}
                  <div className={styles.productInfo}>
                    <span className="badge badge-rental">Rental</span>
                    {rental.category && <span className={styles.productCategory}>{rental.category}</span>}
                    <h3>{rental.title}</h3>
                    {rental.rentalDaily && <p className={styles.price}>${rental.rentalDaily}/day</p>}
                    {rental.condition && <p className={styles.condition}>{humanizeEnum(rental.condition)}</p>}
                  </div>
                </Link>
              ))
            ) : (
              <EmptyState icon="🏠" title="No rentals available yet" description="Check back later for new rental listings." />
            )}
          </div>
        )}

        {activeTab === 'posts' && (
          <div className={styles.postsSection}>
            {isOwner && (
              <form onSubmit={handleCreatePost} className={styles.createPost}>
                <MentionInput
                  value={newPost}
                  onChange={setNewPost}
                  placeholder="Share an update with your customers..."
                  className={styles.postInput}
                  rows={3}
                />
                <ImageUploader images={newPostImages} onChange={setNewPostImages} maxImages={6} />
                <div className={styles.postActions}>
                  <span className={styles.charCount}>{newPost.length}/2000</span>
                  <Button type="submit" variant="primary" disabled={posting || (!newPost.trim() && newPostImages.length === 0)} className={styles.postBtn}>
                    {posting ? 'Posting...' : 'Post'}
                  </Button>
                </div>
              </form>
            )}
            {shop.posts.length > 0 ? (
              <div className={styles.postsList}>
                {shop.posts.map(post => (
                  <div key={post.id} className={`${styles.postCard} ${post.pinned ? styles.pinnedCard : ''}`}>
                    <div className={styles.postHeader}>
                      <div className={styles.postAuthor}>
                        <div className={styles.postAvatarSmall}>
                          {post.user.image ? <IpfsImage src={post.user.image} alt="" thumbWidth={256} /> : <span>{post.user.name?.[0] || 'U'}</span>}
                        </div>
                        <div>
                          <span className={styles.postAuthorName}>{post.user.name || 'Shop'}</span>
                          <span className={styles.postDate}>{new Date(post.createdAt).toLocaleDateString()}</span>
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                        {isOwner && (
                          <Button
                            variant="ghost"
                            onClick={() => handlePin('post', post.id, post.pinned)}
                            className={`${styles.pinBtn} ${post.pinned ? styles.pinBtnActive : ''}`}
                            title={post.pinned ? 'Unpin' : 'Pin to top'}
                          >
                            {post.pinned ? '📌' : '📍'}
                          </Button>
                        )}
                      </div>
                    </div>
                    <p className={styles.postContent}><HashtagText text={post.content} mentionLinks /></p>
                    <LinkPreview text={post.content} />
                    <TranslateButton text={post.content} />
                    {post.imageUrl && (
                      <div className={styles.postImage}>
                        <IpfsImage src={post.imageUrl} alt="" style={{maxWidth:'100%', borderRadius:'8px', marginTop:'8px'}} thumbWidth={512} />
                      </div>
                    )}
                    <div className={styles.postFooter}>
                      <span className={styles.postLikes}>♥ {post.likes}</span>
                      <Button variant="ghost" onClick={() => handleLikePost(post.id, post.likes)} className={styles.likeBtn}>Like</Button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState icon="💬" title="No posts yet" description="This shop hasn&apos;t made any posts yet." />
            )}
          </div>
        )}

        {activeTab === 'reviews' && (
          <div className={styles.reviewsSection}>
            <Rating userId={shop.user.id} type="SELLER" />
          </div>
        )}

        {activeTab === 'about' && (
          <div className={styles.aboutSection}>
            {isOwner && showEditModal ? (
              <form onSubmit={handleSaveShop} className={styles.editForm}>
                <div className={styles.formGroup}>
                  <label htmlFor="shop-name">Shop Name</label>
                  <input type="text" value={editForm.shopName} onChange={e => setEditForm({ ...editForm, shopName: e.target.value })} required  id="shop-name"/>
                </div>
                <div className={styles.formGroup}>
                  <label htmlFor="about">About</label>
                  <textarea value={editForm.shopAbout} onChange={e => setEditForm({ ...editForm, shopAbout: e.target.value })} rows={4}  id="about"/>
                </div>
                <div className={styles.formGroup}>
                  <label>Shop Logo</label>
                  <ImageUploader images={editForm.shopImage ? [editForm.shopImage] : []} onChange={urls => setEditForm({ ...editForm, shopImage: urls[0] || '' })} maxImages={1} />
                </div>
                <div className={styles.formGroup}>
                  <label>Cover Image</label>
                  <ImageUploader images={editForm.shopCoverImage ? [editForm.shopCoverImage] : []} onChange={urls => setEditForm({ ...editForm, shopCoverImage: urls[0] || '' })} maxImages={1} />
                </div>
                {editForm.shopCoverImage && (
                  <div className={styles.formGroup}>
                    <label>Cover Style</label>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {['cover', 'contain', 'fill', 'repeat'].map(s => (
                        <Button key={s} type="button" variant="ghost" onClick={() => setEditForm(prev => ({ ...prev, shopCoverStyle: s }))} style={{
                          padding: '6px 14px', borderRadius: 6, border: `1px solid ${editForm.shopCoverStyle === s ? 'var(--accent-primary)' : 'var(--border-color)'}`, background: editForm.shopCoverStyle === s ? 'var(--accent-primary)' : 'transparent', color: editForm.shopCoverStyle === s ? '#fff' : 'var(--text-primary)', cursor: 'pointer', fontSize: '0.8rem', textTransform: 'capitalize'
                        }}>
                          {s}
                        </Button>
                      ))}
                    </div>
                  </div>
                )}
                <div className={styles.formActions}>
                  <Button type="submit" variant="primary" disabled={saving}>{saving ? 'Saving...' : 'Save'}</Button>
                  <Button type="button" variant="ghost" onClick={() => setShowEditModal(false)}>Cancel</Button>
                </div>
              </form>
            ) : (
              <>
                {shop.shopAbout && (
                  <div className={styles.aboutBlock}>
                    <h3>About This Shop</h3>
                    <p>{shop.shopAbout}</p>
                  </div>
                )}
                <div className={styles.aboutBlock}>
                  <h3>Owner</h3>
                  <Link href={getUserProfileUrl(shop.user)} className={styles.ownerLink}>
                    {shop.user.name || 'Anonymous'}
                  </Link>
                  {shop.user.location && <p className={styles.ownerMeta}>📍 {shop.user.location}</p>}
                  <p className={styles.ownerMeta}>Member since {new Date(shop.user.createdAt).toLocaleDateString()}</p>
                </div>
                {shop.donationAddresses.length > 0 && (
                  <div className={styles.aboutBlock}>
                    <h3>Support This Shop</h3>
                    <div className={styles.donationsList}>
                      {shop.donationAddresses.map(da => (
                        <div key={da.id} className={styles.donationCardFull}>
                          <div className={styles.donationInfo}>
                            <img src={`/crypto-logos/${CRYPTO_LOGOS[da.currency] || 'crypto.svg'}`} alt="" width={24} height={24} />
                            <div>
                              <div className={styles.donationLabel}>{da.label || da.currency}</div>
                              <code className={styles.donationAddress} title={da.address}>
                                {da.address.length > 20 ? da.address.slice(0, 10) + '...' + da.address.slice(-8) : da.address}
                              </code>
                            </div>
                          </div>
                          <DonationActions address={da.address} size="md" onQrClick={() => setQrDonation(da)} />
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>
      {qrDonation && (
        <QRCodeModal isOpen={true} onClose={() => setQrDonation(null)} currency={qrDonation.label || qrDonation.currency} address={qrDonation.address} />
      )}

      <BookAppointmentModal
        isOpen={showAppointmentModal}
        onClose={() => setShowAppointmentModal(false)}
        sellerId={shop.user.id}
        sellerName={shop.user.name}
      />

      <LinkedItemsSection
        entityType="SHOP"
        entityId={shop.user.id}
        currentUserId={session?.user?.id}
      />

      <EntityActions entityType="SHOP" entityId={shop.shopSlug || ''} title={shop.shopName || 'Shop'} authorId={shop.user.id} variant="bar" />

      {session?.user && (
        <PinToBoardButton
          entityType="SHOP"
          entityId={shop.shopSlug || ''}
          entityTitle={shop.shopName || 'Shop'}
          variant="ghost"
          label="Pin to Board"
        />
      )}
    </div>
  )
}
