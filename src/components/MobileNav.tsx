'use client'

import { useState } from 'react'
import { signOutAndClear } from '@/lib/signOut'
import type { Session } from 'next-auth'
import Link from 'next/link'
import Image from 'next/image'
import { useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { NAV } from '@/lib/navigation'
import { useTheme, type ThemeAccent } from '@/context/ThemeContext'
import { getUserProfileUrl } from '@/lib/utils'
import { useQuickCreate } from '@/components/QuickCreateModal'
import LanguageRequestModal from './LanguageRequestModal'
import styles from './Header.module.css'

const BROWSE_PRIMARY = [
  { href: '/discover', icon: '🌐', label: 'Discover' },
  { href: '/products', icon: '🛒', label: 'Products' },
  { href: '/services', icon: '🔧', label: 'Services' },
  { href: '/requests', icon: '📝', label: 'Requests' },
  { href: '/rentals', icon: '🏠', label: 'Rentals' },
  { href: '/events', icon: '📅', label: 'Events' },
  { href: '/community/groups', icon: '👥', label: 'Groups' },
]

const STUDIO_PRIMARY = [
  { href: '/dashboard/overview', icon: '📊', label: 'Overview' },
  { href: '/dashboard/deals', icon: '🤝', label: 'My Deals' },
  { href: '/dashboard/appointments', icon: '🗓️', label: 'Appointments' },
  { href: '/dashboard/projects', icon: '🚀', label: 'My Projects' },
  { href: '/dashboard/messages', icon: '💬', label: 'Messages' },
  { href: '/orders', icon: '📦', label: 'Orders' },
  { href: '/profile/settings', icon: '⚙️', label: 'Settings' },
]

const BROWSE_PRIMARY_HREFS = new Set(BROWSE_PRIMARY.map(i => i.href))
const STUDIO_PRIMARY_HREFS = new Set(STUDIO_PRIMARY.map(i => i.href))
const ALL_BROWSE = [...NAV.explore, ...NAV.community]
const BROWSE_EXTRA = ALL_BROWSE.filter(i => !BROWSE_PRIMARY_HREFS.has(i.href))
const STUDIO_EXTRA = NAV.dashboard.filter(i => !STUDIO_PRIMARY_HREFS.has(i.href))

const LOCALES = [
  { code: 'en', label: 'EN' },
  { code: 'es', label: 'ES' },
  { code: 'fr', label: 'FR' },
  { code: 'pt', label: 'PT' },
  { code: 'it', label: 'IT' },
  { code: 'ru', label: 'RU' },
  { code: 'de', label: 'DE' },
  { code: 'hi', label: 'HI' },
  { code: 'ja', label: 'JA' },
  { code: 'zh', label: '中文' },
  { code: 'ar', label: 'العربية' },
  { code: 'ko', label: 'KO' },
  { code: 'nl', label: 'NL' },
  { code: 'pl', label: 'PL' },
  { code: 'sv', label: 'SV' },
  { code: 'tr', label: 'TR' },
]

interface MobileNavProps {
  open: boolean
  onClose: () => void
  isAdmin: boolean
  isAuthenticated: boolean
  session: Session | null
  messagesUnread?: number
}

export default function MobileNav({ open, onClose, isAdmin, isAuthenticated, session, messagesUnread }: MobileNavProps) {
  const currentLocale = useLocale()
  const t = useTranslations('header')
  const router = useRouter()
  const { mode, accent, setAccent, toggleMode } = useTheme()
  const quickCreate = useQuickCreate()
  const [langReqOpen, setLangReqOpen] = useState(false)
  const [browseExpanded, setBrowseExpanded] = useState(false)
  const [studioExpanded, setStudioExpanded] = useState(false)

  return (
    <div className={`${styles.mobileNav} ${open ? styles.mobileNavOpen : ''}`} id="mobile-nav-drawer" role="dialog" aria-modal="true" aria-label="Navigation menu">
      <div className={styles.mobileNavHeader}>
        <Image src="/logo.png" alt="XistrYmemZ" width={28} height={28} />
        <span>XistrYmemZ</span>
        <button className={styles.mobileClose} onClick={onClose} aria-label="Close menu">✕</button>
      </div>

      <div className={styles.mobileSearchWrap}>
        <form
          onSubmit={e => {
            e.preventDefault()
            const q = (e.currentTarget.elements[0] as HTMLInputElement).value
            if (q.trim().length >= 2) {
              onClose()
              router.push(`/search?q=${encodeURIComponent(q.trim())}`)
            }
          }}
        >
          <input
            type="search"
            placeholder="Search the site..."
            className={styles.mobileSearchInput}
            aria-label="Search the site"
          />
        </form>
      </div>

      {/* Browse section — all users */}
      <div className={styles.mobileSection}>
        <div className={styles.mobileSectionTitle}>Browse</div>
        {BROWSE_PRIMARY.map(item => (
          <Link key={item.href} href={item.href} className={styles.mobileLink} onClick={onClose}>
            <span aria-hidden="true">{item.icon}</span> {item.label}
          </Link>
        ))}
        {!isAuthenticated && (
          <>
            <Link href="/about" className={styles.mobileLink} onClick={onClose}>
              <span aria-hidden="true">📄</span> About
            </Link>
            <Link href="/help" className={styles.mobileLink} onClick={onClose}>
              <span aria-hidden="true">❓</span> Help
            </Link>
          </>
        )}
        <button className={styles.mobileExpandBtn} onClick={() => setBrowseExpanded(prev => !prev)} aria-expanded={browseExpanded}>
          <span>All tools</span>
          <span className={`${styles.mobileExpandChevron} ${browseExpanded ? styles.mobileExpandChevronOpen : ''}`}>▾</span>
        </button>
        {browseExpanded && (
          <div className={styles.mobileExpandBody}>
            {BROWSE_EXTRA.map(item => (
              <Link key={item.href} href={item.href} className={styles.mobileLink} onClick={onClose}>
                <span aria-hidden="true">{item.icon}</span> {item.label}
              </Link>
            ))}
          </div>
        )}
      </div>

      {/* Studio section — auth only */}
      {isAuthenticated ? (
        <div className={styles.mobileSection}>
          <div className={styles.mobileSectionTitle}>Studio</div>
          <button onClick={() => { onClose(); quickCreate.open() }} className={styles.mobileLink} style={{ width: '100%', textAlign: 'left', display: 'flex', alignItems: 'center', gap: 10, background: 'var(--accent-primary)', color: 'var(--bg-primary)', border: 'none', cursor: 'pointer', fontSize: '0.9rem', padding: '10px 14px', borderRadius: 'var(--radius-md)', fontWeight: 600 }}>
            ✨ Quick Create
          </button>
          {STUDIO_PRIMARY.map(item => (
            <Link key={item.href} href={item.href} className={styles.mobileLink} onClick={onClose}>
              <span aria-hidden="true">{item.icon}</span> {item.label}
              {item.label === 'Messages' && messagesUnread && messagesUnread > 0 && (
                <span style={{ marginLeft: 8, background: 'var(--accent-primary)', color: 'var(--bg-primary)', fontSize: '0.65rem', padding: '1px 6px', borderRadius: 10, fontWeight: 600 }}>
                  {messagesUnread > 99 ? '99+' : messagesUnread}
                </span>
              )}
            </Link>
          ))}
          <button className={styles.mobileExpandBtn} onClick={() => setStudioExpanded(prev => !prev)} aria-expanded={studioExpanded}>
            <span>All tools</span>
            <span className={`${styles.mobileExpandChevron} ${studioExpanded ? styles.mobileExpandChevronOpen : ''}`}>▾</span>
          </button>
          {studioExpanded && (
            <div className={styles.mobileExpandBody}>
              {STUDIO_EXTRA.map(item => (
                <Link key={item.href} href={item.href} className={styles.mobileLink} onClick={onClose}>
                  <span aria-hidden="true">{item.icon}</span> {item.label}
                </Link>
              ))}
              <Link href={session?.user ? getUserProfileUrl({ id: session.user.id, username: session.user?.username }) : '/auth/login'} className={styles.mobileLink} onClick={onClose}>
                <span aria-hidden="true">👤</span> Profile
              </Link>
              <Link href="/onboarding" className={styles.mobileLink} onClick={onClose}>🚀 Getting Started</Link>
              <Link href="/" className={styles.mobileLink} onClick={onClose}>
                <span aria-hidden="true">🌐</span> Browse
              </Link>
            </div>
          )}
        </div>
      ) : null}

      {/* Admin section */}
      {isAdmin && (
        <div className={styles.mobileSection}>
          <div className={`${styles.mobileSectionTitle} ${styles.adminSection}`}>Admin</div>
          {NAV.admin.map(item => (
            <Link key={item.href} href={item.href} className={`${styles.mobileLink} ${styles.adminLink}`} onClick={onClose}>
              {item.icon} {item.label}
            </Link>
          ))}
        </div>
      )}

      {/* Language */}
      <div className={styles.mobileSection}>
        <div className={styles.mobileSectionTitle}>Language</div>
        <select
          aria-label="Language"
          value={currentLocale}
          onChange={e => { const code = e.target.value; onClose(); router.push(code === 'en' ? '/' : `/${code}`) }}
          style={{ width: '100%', minHeight: 44, borderRadius: 10, border: '1px solid var(--border-color)', background: 'var(--bg-secondary)', color: 'var(--text-primary)', padding: '0 10px', fontSize: '0.9rem' }}
        >
          {LOCALES.map(l => (
            <option key={l.code} value={l.code}>{l.label}</option>
          ))}
        </select>
        <button
          className={styles.mobileLangRequest}
          onClick={() => { onClose(); setLangReqOpen(true) }}
        >
          🌐 Request Language
        </button>
      </div>

      {/* Theme */}
      <div className={styles.mobileSection}>
        <div className={styles.mobileSectionTitle}>Theme</div>
        <div className={styles.mobileThemeRow}>
          <button className={styles.mobileThemeToggle} onClick={toggleMode}>
            {mode === 'dark' ? <><span aria-hidden="true">☀️</span> Light Mode</> : <><span aria-hidden="true">🌙</span> Dark Mode</>}
          </button>
        </div>
        <div className={styles.mobileAccentRow}>
          {(['cyan', 'purple', 'green', 'orange', 'pink', 'blue'] as ThemeAccent[]).map(c => (
            <button
              key={c}
              className={`${styles.mobileAccentDot} ${accent === c ? styles.mobileAccentDotActive : ''}`}
              data-accent={c}
              onClick={() => { setAccent(c); onClose() }}
              aria-label={`${c} accent`}
            />
          ))}
        </div>
      </div>

      {/* Auth footer */}
      {isAuthenticated ? (
        <div className={styles.mobileSection}>
          <button className={styles.mobileSignOut} onClick={() => { onClose(); void signOutAndClear() }}>
            Sign Out
          </button>
        </div>
      ) : (
        <div className={styles.mobileSection}>
          <div className={styles.mobileAuthButtons}>
            <Link href="/auth/login" className={styles.mobileLoginBtn} onClick={onClose}>{t('login')}</Link>
            <Link href="/auth/register" className={styles.mobileSignupBtn} onClick={onClose}>{t('signUp')}</Link>
          </div>
        </div>
      )}
      <LanguageRequestModal open={langReqOpen} onClose={() => setLangReqOpen(false)} />
    </div>
  )
}
