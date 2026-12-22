'use client'

import { signOutAndClear } from '@/lib/signOut'
import Link from 'next/link'
import IpfsImage from '@/components/IpfsImage'
import { useRouter } from 'next/navigation'
import type { Session } from 'next-auth'
import { NAV } from '@/lib/navigation'
import { useTheme, type ThemeAccent } from '@/context/ThemeContext'
import { getUserProfileUrl } from '@/lib/utils'
import { useUserPreferences } from '@/hooks/useUserPreferences'
import styles from './Header.module.css'

interface UserDropdownProps {
  session: Session | null
  open: boolean
  onClose: () => void
  traveling: boolean
}

export default function UserDropdown({ session, open, onClose }: UserDropdownProps) {
  const { accent, setAccent } = useTheme()
  const { isToolVisible } = useUserPreferences()
  const router = useRouter()

  if (!open) return null

  return (
    <div className={styles.userDropdown} id="user-menu-dropdown" role="menu">
      <div className={styles.userInfo}>
        {session?.user?.image ? (
          <div style={{ width: 36, height: 36, position: 'relative', borderRadius: '50%', overflow: 'hidden', flexShrink: 0 }}>
            <IpfsImage src={session.user.image} alt={session?.user?.name || ''} className={styles.userAvatar} thumbWidth={256} />
          </div>
        ) : (
          <span className={styles.userInitial}>{(session?.user?.name || 'U')[0].toUpperCase()}</span>
        )}
        <strong>{session?.user?.name || 'User'}</strong>
      </div>
      <div className={styles.themeAccentPicker}>
        {(['cyan', 'purple', 'green', 'orange', 'pink', 'blue'] as ThemeAccent[]).map(c => (
          <button
            key={c}
            className={`${styles.accentDot} ${accent === c ? styles.accentDotActive : ''}`}
            data-accent={c}
            onClick={() => setAccent(c)}
            aria-label={`${c} accent theme`}
            title={`${c} accent theme`}
          />
        ))}
      </div>
      <div className={styles.userLinks}>
        <div className={styles.userSectionLabel}>Profile</div>
        <Link href={session?.user ? getUserProfileUrl({ id: session.user.id, username: session.user?.username }) : '/auth/login'} className={styles.userLink} role="menuitem" onClick={onClose}>
          <span aria-hidden="true">👤</span> My Profile
        </Link>
        <Link href="/profile/settings" className={styles.userLink} role="menuitem" onClick={onClose}>
          <span aria-hidden="true">⚙️</span> Settings
        </Link>
        <Link href="/onboarding" className={styles.userLink} role="menuitem" onClick={onClose}>🚀 Getting Started</Link>
        <button
          className={styles.userLink}
          role="menuitem"
          onClick={() => {
            localStorage.removeItem('tour_post-onboarding')
            localStorage.removeItem('tour_home-welcome')
            router.push('/dashboard/overview')
          }}
          style={{ background: 'none', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 8, width: '100%', textAlign: 'left', padding: '6px 0', fontSize: '0.85rem', color: 'var(--text-secondary)' }}
        >
          🗺️ Restart Tour
        </button>

        <div className={styles.userDivider} />
        <div className={styles.userSectionLabel}>Dashboard</div>
        {NAV.main.slice(0, 4).filter(item => isToolVisible(item.href)).map(item => (
          <Link key={item.href} href={item.href} className={styles.userLink} role="menuitem" onClick={onClose}>
            <span aria-hidden="true">{item.icon}</span> {item.label}
          </Link>
        ))}
        <Link href="/dashboard/messages" className={styles.userLink} role="menuitem" onClick={onClose}>
          <span aria-hidden="true">💬</span> Messages
        </Link>
        <Link href="/dashboard/saved" className={styles.userLink} role="menuitem" onClick={onClose}>
          <span aria-hidden="true">⭐</span> Saved
        </Link>

        <div className={styles.userDivider} />
        <div className={styles.userSectionLabel}>Content</div>
        <Link href="/orders" className={styles.userLink} role="menuitem" onClick={onClose}>
          <span aria-hidden="true">📦</span> Orders
        </Link>

        <div className={styles.userDivider} />
        <div className={styles.userSectionLabel}>Business</div>
        {NAV.more.filter(m => isToolVisible(m.href) && (m.href === '/courier/setup' || m.href === '/templates')).map(item => (
          <Link key={item.href} href={item.href} className={styles.userLink} role="menuitem" onClick={onClose}>
            <span aria-hidden="true">{item.icon}</span> {item.label}
          </Link>
        ))}

        {session?.user?.role === 'ADMIN' && (
          <>
            <div className={styles.userDivider} />
            <div className={styles.userSectionLabel}>Admin</div>
            {NAV.admin.map(item => (
              <Link key={item.href} href={item.href} className={styles.userLink} role="menuitem" onClick={onClose}>
                <span aria-hidden="true">{item.icon}</span> {item.label}
              </Link>
            ))}
          </>
        )}
      </div>
      <button onClick={() => void signOutAndClear()} className={styles.signOutBtn} role="menuitem">Sign Out</button>
    </div>
  )
}
