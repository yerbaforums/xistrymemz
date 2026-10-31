import type { Metadata } from 'next'

export async function generateMetadata({ params }: { params: Promise<{ tag: string }> }): Promise<Metadata> {
  const { tag } = await params
  const label = decodeURIComponent(tag)
  const title = `#${label} — XistrYmemZ`
  const description = `Posts, products, services, events and more tagged #${label} on XistrYmemZ.`
  return {
    title,
    description,
    openGraph: { title, description },
    twitter: { card: 'summary', title, description },
  }
}

export default function HashtagLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
