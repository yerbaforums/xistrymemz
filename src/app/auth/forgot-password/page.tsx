'use client'

import { useState } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import styles from '../login/page.module.css'
import Breadcrumbs from '@/components/Breadcrumbs'

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const [success, setSuccess] = useState(false)
  const [loading, setLoading] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setLoading(true)

    try {
      const res = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email })
      })

      const data = await res.json()

      if (!res.ok) {
        if (res.status === 429) {
          const retryAfter = parseInt(res.headers.get('Retry-After') || '60', 10)
          setError(`Too many attempts — please wait ${retryAfter}s and try again.`)
        } else {
          setError(data.error || 'An error occurred')
        }
        setLoading(false)
        return
      }

      setSuccess(true)
    } catch {
      setError('An error occurred. Please try again.')
      setLoading(false)
    }
  }

  if (success) {
    return (
      <div className={styles.authPage}>
        <Breadcrumbs items={[{ label: 'Home', href: '/' }, { label: 'Forgot Password' }]} />
        <div className={styles.authContainer}>
          <div className={styles.logo}>
            <Image src="/logo.png" alt="XistrYmemZ" width={40} height={40} style={{marginRight: '10px'}} />
            XistrYmemZ
          </div>

          <div style={{textAlign: 'center', padding: '40px 0'}}>
            <div style={{fontSize: '48px', marginBottom: '16px'}}>📧</div>
            <h1 className={styles.title}>Check Your Email</h1>
            <p className={styles.subtitle}>
              If an account exists with that email, we&apos;ve sent password reset instructions.
            </p>
            <Link href="/auth/login" className={styles.submitBtn} style={{display: 'inline-block', textDecoration: 'none', marginTop: '20px'}}>
              Back to Login
            </Link>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className={styles.authPage}>
      <Breadcrumbs items={[{ label: 'Home', href: '/' }, { label: 'Forgot Password' }]} />
      <div className={styles.authContainer}>
        <div className={styles.logo}>
          <Image src="/logo.png" alt="XistrYmemZ" width={40} height={40} style={{marginRight: '10px'}} />
          XistrYmemZ
        </div>

        <h1 className={styles.title}>Reset Password</h1>
        <p className={styles.subtitle}>Enter your email to receive reset instructions</p>

        <form onSubmit={handleSubmit} className={styles.form}>
          {error && <div className={styles.error} role="alert">⚠️ {error}</div>}
          
          <div className={styles.formGroup}>
            <label htmlFor="email">Email</label>
            <input
              id="email"
              type="email"
              autoCapitalize="none"
              autoCorrect="off"
              autoComplete="email"
              inputMode="email"
              spellCheck={false}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              required
            />
          </div>

          <button type="submit" className={styles.submitBtn} disabled={loading}>
            {loading ? 'Sending...' : 'Send Reset Link'}
          </button>
        </form>

        <p className={styles.switchAuth}>
          Remember your password?{' '}
          <Link href="/auth/login">Sign in</Link>
        </p>
      </div>
    </div>
  )
}
