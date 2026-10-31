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
  params: Promise<{ slug: string; pinId: string }>
}): Promise<Metadata> {
  const { pinId } = await params
  const pin = await prisma.bulletinPin.findUnique({
    where: { id: pinId },
    select: {
      title: true,
      content: true,
      images: true,
      entityTitle: true,
      board: { select: { name: true, slug: true } },
    },
  })
  if (!pin) return {}
  const label = pin.title || pin.entityTitle || pin.board.name || 'Pin'
  const title = `${label} — ${pin.board.name} — XistrYmemZ`
  const description =
    pin.content?.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160) ||
    `A pin on the ${pin.board.name} board at XistrYmemZ`
  const image = firstImage(pin.images)
  return {
    title,
    description,
    openGraph: { title, description, images: image ? [image] : [] },
    twitter: { card: 'summary_large_image', title, description },
  }
}

export default function BoardPinLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
