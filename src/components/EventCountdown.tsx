'use client'

import { useEffect, useState } from 'react'

interface EventCountdownProps {
  start: string | Date | null | undefined
  end?: string | Date | null
  cancelled?: boolean
  /** detail = per-second tick; card = per-minute text on list cards. */
  variant?: 'detail' | 'card'
}

function toTime(value: string | Date | null | undefined): number | null {
  if (!value) return null
  const t = value instanceof Date ? value.getTime() : new Date(value).getTime()
  return Number.isFinite(t) ? t : null
}

function pad(n: number): string {
  return String(n).padStart(2, '0')
}

function breakdown(ms: number): { d: number; h: number; m: number; s: number } {
  const total = Math.max(0, Math.floor(ms / 1000))
  return {
    d: Math.floor(total / 86400),
    h: Math.floor((total % 86400) / 3600),
    m: Math.floor((total % 3600) / 60),
    s: total % 60,
  }
}

/**
 * Live countdown to an event start. Detail variant ticks every second;
 * card variant ticks per minute (battery-friendly on long lists). Pauses
 * while the tab is hidden. Renders nothing for cancelled/dateless events.
 */
export default function EventCountdown({ start, end, cancelled, variant = 'card' }: EventCountdownProps) {
  const startMs = toTime(start)
  const endMs = toTime(end)
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (startMs === null) return
    const tick = () => {
      if (document.visibilityState !== 'hidden') setNow(Date.now())
    }
    const id = setInterval(tick, variant === 'detail' ? 1000 : 30000)
    const onVisible = () => { if (document.visibilityState === 'visible') setNow(Date.now()) }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [startMs, variant])

  if (cancelled || startMs === null) return null

  const started = now >= startMs
  // No explicit end: assume a 2-hour duration so past events read "Ended"
  // instead of "Live now" forever.
  const effectiveEnd = endMs ?? startMs + 2 * 60 * 60 * 1000
  const ended = now > effectiveEnd
  if (ended) {
    return <span style={{ color: 'var(--text-secondary)', fontSize: '0.82rem' }}>Ended</span>
  }

  if (started) {
    const left = breakdown(effectiveEnd - now)
    const label = left
      ? left.d > 0 ? `Live now · ends in ${left.d}d ${left.h}h` : `Live now · ends in ${left.h}:${pad(left.m)}:${pad(left.s)}`
      : 'Live now'
    return (
      <span
        role="timer"
        aria-live="off"
        aria-label={label}
        style={{ color: '#dc2626', fontWeight: 700, fontSize: variant === 'detail' ? '0.95rem' : '0.82rem' }}
      >
        ● {label}
      </span>
    )
  }

  const left = breakdown(startMs - now)
  const imminent = startMs - now < 60 * 60 * 1000
  const ariaLabel = `Starts in ${left.d} days, ${left.h} hours, ${left.m} minutes`
  const text = variant === 'detail'
    ? `Starts in ${left.d}d ${pad(left.h)}:${pad(left.m)}:${pad(left.s)}`
    : left.d > 0
      ? `in ${left.d}d ${left.h}h`
      : left.h > 0
        ? `in ${left.h}h ${left.m}m`
        : `in ${left.m}m`

  return (
    <span
      role="timer"
      aria-live="off"
      aria-label={ariaLabel}
      style={{
        color: imminent ? '#b45309' : 'var(--accent-primary)',
        fontWeight: 700,
        fontSize: variant === 'detail' ? '0.95rem' : '0.82rem',
        fontVariantNumeric: 'tabular-nums',
      }}
    >
      ⏳ {text}
    </span>
  )
}
