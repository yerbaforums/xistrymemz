'use client'

import { useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'
import { useSession } from 'next-auth/react'
import TourOverlay from '@/components/TourOverlay'
import { HOME_WELCOME_TOUR } from '@/data/onboarding-tour'
import styles from './HomeTourWrapper.module.css'

const TOUR_KEY = 'home-welcome'
const STORAGE_KEY = `tour_${TOUR_KEY}`
const DISMISSED_KEY = `${STORAGE_KEY}_dismissed`

export default function HomeTourWrapper() {
  const { data: session } = useSession()
  const pathname = usePathname()
  const [mounted, setMounted] = useState(false)
  const [open, setOpen] = useState(false)
  const [hidden, setHidden] = useState(false)

  useEffect(() => {
    setMounted(true)
    const progress = localStorage.getItem(STORAGE_KEY)
    const dismissed = localStorage.getItem(DISMISSED_KEY)
    if (progress === 'completed' || progress === 'skipped' || dismissed === 'true') {
      setHidden(true)
    }
  }, [])

  if (!mounted) return null
  if (session?.user) return null
  if (pathname !== '/') return null

  if (open) {
    return (
      <TourOverlay
        tourKey={TOUR_KEY}
        steps={HOME_WELCOME_TOUR}
        onClose={() => {
          setOpen(false)
          setHidden(true)
        }}
      />
    )
  }

  if (hidden) return null

  return (
    <button
      type="button"
      className={styles.prompt}
      onClick={() => setOpen(true)}
      aria-label="Take the welcome tour"
    >
      <span aria-hidden="true">✨</span> Take the tour
    </button>
  )
}
