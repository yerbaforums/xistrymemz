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

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string; id: string }>
}): Promise<Metadata> {
  const { slug, id } = await params
  const content = await prisma.schoolContent.findUnique({
    where: { id },
    select: {
      title: true,
      content: true,
      images: true,
      user: { select: { schoolName: true, schoolSlug: true, name: true } },
    },
  })
  if (!content) return {}
  const schoolName = content.user.schoolName || content.user.name || slug
  const title = `${content.title} — ${schoolName} — XistrYmemZ`
  const description =
    content.content.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160) ||
    `${content.title} from ${schoolName} on XistrYmemZ`
  const image = firstImage(content.images)
  return {
    title,
    description,
    openGraph: { title, description, images: image ? [image] : [] },
    twitter: { card: 'summary_large_image', title, description },
  }
}

export default function SchoolContentLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
