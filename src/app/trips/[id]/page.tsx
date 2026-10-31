import { getServerSession } from 'next-auth'
import type { Metadata } from 'next'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { notFound } from 'next/navigation'
import TripView from './TripView'
import Breadcrumbs from '@/components/Breadcrumbs'

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params
  const trip = await prisma.trip.findFirst({
    where: { id, isPublic: true },
    select: { title: true, description: true, coverImage: true },
  })
  // Private trips are visible only to their owner and collaborators.
  if (!trip) return { robots: { index: false, follow: false } }
  const title = `${trip.title} — Trip — XistrYmemZ`
  const description =
    trip.description?.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160) ||
    `Follow the route for ${trip.title} on XistrYmemZ`
  return {
    title,
    description,
    openGraph: { title, description, images: trip.coverImage ? [trip.coverImage] : [] },
    twitter: { card: 'summary_large_image', title, description },
  }
}

export default async function TripPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const session = await getServerSession(authOptions)

  const trip = await prisma.trip.findFirst({
    where: {
      id,
      OR: [
        { isPublic: true },
        { userId: session?.user?.id },
        { collaborators: { some: { userId: session?.user?.id } } }
      ]
    },
    include: {
      stops: { orderBy: [{ day: 'asc' }, { order: 'asc' }] },
      user: { select: { id: true, name: true, image: true } },
      collaborators: {
        include: { user: { select: { id: true, name: true, image: true } } }
      }
    }
  })

  if (!trip) notFound()

  return (
    <div>
      <Breadcrumbs items={[{ label: 'Home', href: '/' }, { label: 'Trips', href: '/trips' }, { label: trip.title || 'Trip' }]} />
      <TripView trip={JSON.parse(JSON.stringify(trip))} sessionUserId={session?.user?.id} />
    </div>
  )
}
