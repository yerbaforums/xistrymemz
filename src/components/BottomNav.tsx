'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { usePathname } from 'next/navigation'
import { useSession } from 'next-auth/react'
import { useQuickCreate } from '@/components/QuickCreateModal'
import { useUserPreferences } from '@/hooks/useUserPreferences'
import styles from './BottomNav.module.css'

interface NavItem {
  href: string | null
  label: string
  icon: string
  isFab?: boolean
  action?: () => void
}

export default function BottomNav() {
  const pathname = usePathname()
  const router = useRouter()
  const { data: session, status } = useSession()
  const quickCreate = useQuickCreate()
  const { isToolVisible } = useUserPreferences()
  const isAuthenticated = status === 'authenticated'
  const [unreadCount, setUnreadCount] = useState(0)

  useEffect(() => {
    if (!isAuthenticated) return
    let cancelled = false
    const load = async () => {
      if (document.visibilityState === 'hidden') return
      try {
        const res = await fetch('/api/notifications/unread')
        if (!res.ok) return
        const json = (await res.json()) as { data?: { unreadCount?: number } }
        if (!cancelled && typeof json.data?.unreadCount === 'number') setUnreadCount(json.data.unreadCount)
      } catch { /* badge is progressive enhancement */ }
    }
    void load()
    const timer = setInterval(load, 60000)
    const onVisibility = () => { if (document.visibilityState === 'visible') void load() }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      cancelled = true
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [isAuthenticated, pathname])

  if (pathname?.startsWith('/auth') || pathname?.startsWith('/navigate')) return null

  const handleCreate = () => {
    if (isAuthenticated) {
      quickCreate.open()
    } else {
      router.push('/auth/login?callbackUrl=' + encodeURIComponent(pathname || '/'))
    }
  }

  // Five slots max: Home, Directory, Create (FAB), Planner, Profile/Sign In.
  // Planner replaces Discover on mobile so bookings/appointments are
  // reachable on phones; Discover stays one tap away via Directory and
  // the sidebar/drawer. Photos lives in the sidebar/drawer under
  // Community — it doesn't need its own slot on a mobile bottom bar,
  // so we avoid the duplicate-tab feel.
  const allItems: NavItem[] = isAuthenticated ? [
    { href: '/', label: 'Home', icon: '🏠' },
    { href: '/directory', label: 'Directory', icon: '📋' },
    { href: null, label: 'Create', icon: '+', isFab: true, action: handleCreate },
    { href: '/dashboard/calendar', label: 'Planner', icon: '📅' },
    { href: session?.user?.username ? `/profile/${session.user.username}` : '/profile', label: 'Profile', icon: '👤' },
  ] : [
    { href: '/', label: 'Home', icon: '🏠' },
    { href: '/directory', label: 'Directory', icon: '📋' },
    { href: null, label: 'Create', icon: '+', isFab: true, action: handleCreate },
    { href: '/discover', label: 'Discover', icon: '🌐' },
    { href: '/auth/login', label: 'Sign In', icon: '🔑' },
  ]
  // Hidden tools disappear from the bottom bar too (except Home + Create).
  const navItems = allItems.filter(item => !item.href || item.href === '/' || isToolVisible(item.href))

  return (
    <nav className={styles.bottomNav} aria-label="Mobile navigation">
      {navItems.map(item => {
        if (item.isFab) {
          return (
            <button
              key={item.label}
              onClick={item.action}
              className={styles.fabBtn}
              aria-label={item.label}
            >
              <span className={styles.fabIcon}>+</span>
            </button>
          )
        }
        const getIsActive = () => {
          if (item.href === '/') return pathname === '/' || pathname === '/dashboard/overview'
          if (item.label === 'Profile') return pathname?.startsWith('/profile') || pathname?.startsWith('/settings')
          if (item.label === 'Members') return pathname?.startsWith('/community') || pathname?.startsWith('/connections')
          if (!item.href) return false
          return pathname === item.href || pathname?.startsWith(item.href + '/')
        }
        const isActive = getIsActive()
        return (
          <Link
            key={item.label}
            href={item.href || '#'}
            className={`${styles.navItem} ${isActive ? styles.active : ''}`}
            aria-label={item.label}
          >
            <span className={styles.navIcon}>{item.icon}</span>
            {item.label === 'Profile' && unreadCount > 0 && (
              <span className={styles.badge} aria-label={`${unreadCount} unread notifications`}>
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            )}
            <span className={styles.navLabel}>{item.label}</span>
          </Link>
        )
      })}
    </nav>
  )
}
