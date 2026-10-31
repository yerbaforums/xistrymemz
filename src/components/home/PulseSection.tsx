'use client'

import Link from 'next/link'
import Skeleton from '@/components/Skeleton'
import SafeImage from '@/components/SafeImage'
import { useScrollReveal } from '@/hooks/useScrollReveal'
import type { FeaturedShop, FeaturedProduct, PublicRequest, FeaturedEvent, PublicProject, FeaturedBoard, FeaturedBlog, FeaturedPodcast, FeaturedService } from './types'
import { SERVICE_CATEGORY_ICONS, SERVICE_CATEGORY_LABELS, type ServiceCategory } from '@/types/service'
import { useTranslations } from 'next-intl'
import styles from './PulseSection.module.css'

interface Props {
  shops: FeaturedShop[]
  products: FeaturedProduct[]
  requests: PublicRequest[]
  events: FeaturedEvent[]
  projects: PublicProject[]
  boards: FeaturedBoard[]
  blogs: FeaturedBlog[]
  podcasts: FeaturedPodcast[]
  services: FeaturedService[]
  loadingShops: boolean
  loadingProducts: boolean
  loadingRequests: boolean
  loadingEvents: boolean
  loadingPlans: boolean
  loadingBoards: boolean
  loadingBlogs: boolean
  loadingPodcasts: boolean
  loadingServices: boolean
}

function SkeletonList() {
  return (
    <div className={styles.list}>
      {[1, 2, 3].map(i => <Skeleton key={i} width="100%" height="2.5rem" />)}
    </div>
  )
}

export default function PulseSection({ shops, products, requests, events, projects, boards, blogs, podcasts, services, loadingShops, loadingProducts, loadingRequests, loadingEvents, loadingPlans, loadingBoards, loadingBlogs, loadingPodcasts, loadingServices }: Props) {
  const { ref, visible } = useScrollReveal()
  const t = useTranslations('home')

  const cards = [
    {
      key: 'shops',
      icon: '🏪',
      title: t('latestShops'),
      href: '/shops',
      viewAll: t('viewAllShops'),
      loading: loadingShops,
      has: shops.length > 0,
      body: loadingShops ? <SkeletonList /> : shops.length > 0 ? (
        <div className={styles.list}>
          {shops.map(shop => (
            <Link key={shop.id} href={`/shop/${shop.shopSlug}`} className={styles.item}>
              <span className={styles.itemIcon}>
                {shop.shopImage ? <SafeImage src={shop.shopImage} alt="" fallback="🏪" /> : '🏪'}
              </span>
              <span className={styles.itemTitle}>{shop.shopName}</span>
              {shop._count && <span className={styles.itemMeta}>{shop._count.products}</span>}
            </Link>
          ))}
        </div>
      ) : <p className={styles.empty}>{t('noShopsYet')}</p>,
    },
    {
      key: 'products',
      icon: '🛒',
      title: t('featuredProducts'),
      href: '/products',
      viewAll: t('viewAllProducts'),
      loading: loadingProducts,
      has: products.length > 0,
      body: loadingProducts ? <SkeletonList /> : products.length > 0 ? (
        <div className={styles.list}>
          {products.slice(0, 4).map(product => (
            <Link key={product.id} href={`/products/${product.id}`} className={styles.item}>
              <span className={styles.itemIcon}>
                {product.imageUrl ? <SafeImage src={product.imageUrl} alt="" fallback="🛒" /> : '🛒'}
              </span>
              <div className={styles.itemCol}>
                <span className={styles.itemTitle}>{product.title}</span>
                <span className={styles.itemMeta}>{t('byLabel')} {product.user.name || 'Unknown'}</span>
                {product.ownerTraveling && (
                  <span className={styles.travelChip} title={product.effectiveLocation ? `Traveling — currently near ${product.effectiveLocation}` : 'Traveling with owner'}>
                    ✈️ Traveling{product.effectiveLocation ? ` · ${product.effectiveLocation}` : ''}
                  </span>
                )}
              </div>
              {product.price && <span className={styles.itemPrice}>${product.price}</span>}
            </Link>
          ))}
        </div>
      ) : <p className={styles.empty}>{t('noProductsYet')}</p>,
    },
    {
      key: 'requests',
      icon: '📝',
      title: t('communityRequests'),
      href: '/requests',
      viewAll: t('viewAllRequests'),
      loading: loadingRequests,
      has: requests.length > 0,
      body: loadingRequests ? <SkeletonList /> : requests.length > 0 ? (
        <div className={styles.list}>
          {requests.map(req => (
            <Link key={req.id} href={`/requests/${req.id}`} className={styles.item}>
              <span className={styles.itemIcon}>📝</span>
              <div className={styles.itemCol}>
                <span className={styles.itemTitle}>{req.title}</span>
                <span className={styles.itemMeta}>{t('byLabel')} {req.user?.name || 'Unknown'}</span>
              </div>
              {req.goalAmount && (
                <span className={styles.itemPrice}>
                  {req.currentFunding || 0}/{req.goalAmount} {req.payoutCurrency || 'FUSD'}
                </span>
              )}
            </Link>
          ))}
        </div>
      ) : <p className={styles.empty}>{t('noRequestsYet')}</p>,
    },
    {
      key: 'events',
      icon: '📅',
      title: t('upcomingEvents'),
      href: '/events',
      viewAll: t('exploreEvents'),
      loading: loadingEvents,
      has: events.length > 0,
      body: loadingEvents ? <SkeletonList /> : events.length > 0 ? (
        <div className={styles.list}>
          {events.slice(0, 4).map(ev => (
            <Link key={ev.id} href={`/events/${ev.id}`} className={styles.item}>
              <span className={styles.itemIcon}>📅</span>
              <div className={styles.itemCol}>
                <span className={styles.itemTitle}>{ev.title}</span>
                <span className={styles.itemMeta}>{ev.location || ev.eventCategory || t('eventLabel')}</span>
              </div>
              {ev.eventDate && (
                <span className={styles.itemPrice}>{new Date(ev.eventDate).toLocaleDateString()}</span>
              )}
            </Link>
          ))}
        </div>
      ) : <p className={styles.empty}>{t('noEventsYet')}</p>,
    },
    {
      key: 'projects',
      icon: '🚀',
      title: t('activeProjects'),
      href: '/projects',
      viewAll: t('exploreProjects'),
      loading: loadingPlans,
      has: projects.length > 0,
      body: loadingPlans ? <SkeletonList /> : projects.length > 0 ? (
        <div className={styles.list}>
          {projects.slice(0, 4).map(project => (
            <Link key={project.id} href={`/projects?id=${project.id}`} className={styles.item}>
              <span className={styles.itemIcon}>🚀</span>
              <div className={styles.itemCol}>
                <span className={styles.itemTitle}>{project.title}</span>
                <span className={styles.itemMeta}>{t('byLabel')} {project.user?.name || 'Unknown'}</span>
              </div>
            </Link>
          ))}
        </div>
      ) : <p className={styles.empty}>{t('noProjectsYet')}</p>,
    },
    {
      key: 'boards',
      icon: '📌',
      title: t('communityBoards'),
      href: '/boards',
      viewAll: t('exploreBoards'),
      loading: loadingBoards,
      has: boards.length > 0,
      body: loadingBoards ? <SkeletonList /> : boards.length > 0 ? (
        <div className={styles.list}>
          {boards.slice(0, 4).map(board => (
            <Link key={board.id} href={`/boards/${board.slug}`} className={styles.item}>
              <span className={styles.itemIcon}>📌</span>
              <div className={styles.itemCol}>
                <span className={styles.itemTitle}>{board.name}</span>
                <span className={styles.itemMeta}>{board.location || '📍 ' + board.pinCount + ' pins'}</span>
              </div>
              <span className={styles.itemPrice}>{board.pinCount}</span>
            </Link>
          ))}
        </div>
      ) : <p className={styles.empty}>{t('noBoardsYet')}</p>,
    },
    {
      key: 'blogs',
      icon: '✍️',
      title: t('latestBlogs'),
      href: '/blogs',
      viewAll: t('viewAllBlogs'),
      loading: loadingBlogs,
      has: blogs.length > 0,
      body: loadingBlogs ? <SkeletonList /> : blogs.length > 0 ? (
        <div className={styles.list}>
          {blogs.slice(0, 4).map(blog => (
            <Link key={blog.id} href={`/blog/${blog.blogSlug}`} className={styles.item}>
              <span className={styles.itemIcon}>
                {blog.blogImage ? <SafeImage src={blog.blogImage} alt="" fallback="✍️" /> : '✍️'}
              </span>
              <div className={styles.itemCol}>
                <span className={styles.itemTitle}>{blog.blogName || blog.name || 'Untitled'}</span>
                <span className={styles.itemMeta}>{blog.blogTagline || `${t('byLabel')} ${blog.name || 'Unknown'}`}</span>
              </div>
              {blog._count && <span className={styles.itemPrice}>{blog._count.blogPosts}</span>}
            </Link>
          ))}
        </div>
      ) : <p className={styles.empty}>{t('noBlogsYet')}</p>,
    },
    {
      key: 'podcasts',
      icon: '🎙️',
      title: t('latestPodcasts'),
      href: '/podcasts',
      viewAll: t('viewAllPodcasts'),
      loading: loadingPodcasts,
      has: podcasts.length > 0,
      body: loadingPodcasts ? <SkeletonList /> : podcasts.length > 0 ? (
        <div className={styles.list}>
          {podcasts.slice(0, 4).map(podcast => (
            <Link key={podcast.id} href={`/podcast/${podcast.podcastSlug}`} className={styles.item}>
              <span className={styles.itemIcon}>
                {podcast.podcastImage ? <SafeImage src={podcast.podcastImage} alt="" fallback="🎙️" /> : '🎙️'}
              </span>
              <div className={styles.itemCol}>
                <span className={styles.itemTitle}>{podcast.podcastName || podcast.name || 'Untitled'}</span>
                <span className={styles.itemMeta}>{podcast.isLive ? `🔴 LIVE · ${t('byLabel')} ${podcast.name || 'Unknown'}` : `${t('byLabel')} ${podcast.name || 'Unknown'}`}</span>
              </div>
              {podcast._count && <span className={styles.itemPrice}>{podcast._count.podcastEpisodes}</span>}
            </Link>
          ))}
        </div>
      ) : <p className={styles.empty}>{t('noPodcastsYet')}</p>,
    },
    {
      key: 'services',
      icon: '🔧',
      title: t('latestServices'),
      href: '/services',
      viewAll: t('viewAllServices'),
      loading: loadingServices,
      has: services.length > 0,
      body: loadingServices ? <SkeletonList /> : services.length > 0 ? (
        <div className={styles.list}>
          {services.slice(0, 4).map(service => (
            <Link key={service.id} href={`/services/${service.id}`} className={styles.item}>
              <span className={styles.itemIcon}>{SERVICE_CATEGORY_ICONS[service.category as ServiceCategory] || '🔧'}</span>
              <div className={styles.itemCol}>
                <span className={styles.itemTitle}>{service.title}</span>
                <span className={styles.itemMeta}>
                  {service.category
                    ? SERVICE_CATEGORY_LABELS[service.category as ServiceCategory] || service.category
                    : `${t('byLabel')} ${service.user?.name || 'Unknown'}`}
                </span>
                {service.ownerTraveling && (
                  <span className={styles.travelChip} title={service.effectiveLocation ? `Traveling — currently near ${service.effectiveLocation}` : 'Traveling with owner'}>
                    ✈️ Traveling{service.effectiveLocation ? ` · ${service.effectiveLocation}` : ''}
                  </span>
                )}
              </div>
              {service.price != null && <span className={styles.itemPrice}>${service.price}</span>}
            </Link>
          ))}
        </div>
      ) : <p className={styles.empty}>{t('noServicesYet')}</p>,
    },
  ]

  const anyLoading = cards.some(card => card.loading)
  const hasAny = cards.some(card => card.has)

  // Sparse-data guard: an empty Pulse is a wall of empty cards and dead space.
  // Once loading finishes with nothing to show, collapse the whole section.
  if (!anyLoading && !hasAny) return null

  const visibleCards = cards.filter(card => card.loading || card.has)

  return (
    <section ref={ref} className={`${styles.section} ${visible ? styles.visible : ''}`}>
      <h2 className={styles.sectionTitle}>{t('pulseTitle')}</h2>
      <p className={styles.sectionSubtitle}>{t('pulseSubtitle')}</p>
      <div className={styles.grid}>
        {visibleCards.map(card => (
          <div key={card.key} className={styles.card}>
            <div className={styles.header}>
              <span className={styles.icon}>{card.icon}</span>
              <h3>{card.title}</h3>
            </div>
            {card.body}
            <Link href={card.href} className={styles.viewAll}>{card.viewAll} →</Link>
          </div>
        ))}
      </div>
    </section>
  )
}
