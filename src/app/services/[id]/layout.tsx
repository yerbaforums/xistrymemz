import type { Metadata } from 'next'
import { prisma } from '@/lib/prisma'

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params
  const service = await prisma.serviceOffering.findUnique({
    where: { id },
    select: { title: true, description: true, imageUrl: true, category: true },
  })
  if (!service) return {}
  const title = `${service.title} — Services — XistrYmemZ`
  const description =
    service.description?.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160) ||
    `${service.category.replace(/_/g, ' ').toLowerCase()} service on XistrYmemZ`
  return {
    title,
    description,
    openGraph: { title, description, images: service.imageUrl ? [service.imageUrl] : [] },
    twitter: { card: 'summary_large_image', title, description },
  }
}

export default function ServiceDetailLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
