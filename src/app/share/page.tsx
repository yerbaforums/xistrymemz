'use client'

import { Suspense } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'

/** PWA `share_target` landing: content shared into XistrYmemZ from other apps. */
function ShareContent() {
  const searchParams = useSearchParams()
  const title = searchParams.get('title') || ''
  const text = searchParams.get('text') || ''
  const url = searchParams.get('url') || ''
  const shared = [title, text, url].filter(Boolean).join('\n')

  return (
    <main style={{ maxWidth: '42rem', margin: '0 auto', padding: '2rem 1rem' }}>
      <section style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: 16, padding: '1.5rem' }}>
      <h1>Shared to XistrYmemZ</h1>
      {shared ? (
        <>
          <p style={{ whiteSpace: 'pre-wrap' }}>{shared}</p>
          {url && (
            <p>
              <a href={url} target="_blank" rel="noreferrer noopener">Open shared link</a>
            </p>
          )}
        </>
      ) : (
        <p>Nothing was shared.</p>
      )}
      <div style={{ display: 'flex', gap: '0.75rem', marginTop: '1.25rem', flexWrap: 'wrap' }}>
        <Link href={shared ? `/?share=${encodeURIComponent(shared)}` : '/'}>Continue to XistrYmemZ</Link>
        <Link href="/">Home</Link>
      </div>
      </section>
    </main>
  )
}

export default function SharePage() {
  return (
    <Suspense fallback={<main style={{ padding: '2rem 1rem' }}>Opening shared content…</main>}>
      <ShareContent />
    </Suspense>
  )
}
