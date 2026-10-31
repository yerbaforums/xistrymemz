import type { Metadata } from 'next'
import { prisma } from '@/lib/prisma'

function firstImage(raw: string | null): string | undefined {
  if (!raw) return undefined
  try {
    const parsed = JSON.parse(raw)
    if (Array.isArray(parsed) && typeof parsed[0] === 'string') return parsed[0]
  } catch {
    // Not JSON — treat the value as a single URL.
  }
  return raw.startsWith('http') ? raw : undefined
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params
  const post = await prisma.post.findUnique({
    where: { id },
    select: {
      content: true,
      imageUrl: true,
      images: true,
      user: { select: { name: true, username: true } },
    },
  })
  if (!post) return {}
  const author = post.user.name || post.user.username || 'A member'
  const description =
    post.content.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160) ||
    `A post by ${author} on XistrYmemZ`
  const title = `${author} — Post — XistrYmemZ`
  const image = post.imageUrl || firstImage(post.images)
  return {
    title,
    description,
    openGraph: { title, description, images: image ? [image] : [] },
    twitter: { card: 'summary_large_image', title, description },
  }
}

export default function PostDetailLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
