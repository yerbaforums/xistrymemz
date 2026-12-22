import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { apiUnauthorized, NextResponse } from '@/lib/api-helpers'

const EXPORT_DATE = () => new Date().toISOString().slice(0, 10)

/** Portable JSON export of the signed-in member's own data (no secrets, no private keys). */
export async function GET() {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) return apiUnauthorized()
  const userId = session.user.id

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true, email: true, username: true, name: true, bio: true, image: true,
      location: true, website: true, earthId: true, userClass: true,
      federatedUrl: true, publicKey: true, reputationScore: true,
      verificationLevel: true, createdAt: true, preferences: true,
      shopName: true, shopAbout: true, shopSlug: true,
      schoolName: true, schoolAbout: true, schoolSlug: true,
      blogName: true, blogAbout: true, blogSlug: true,
    },
  })
  if (!user) return apiUnauthorized()

  const [posts, products, organizedEvents, notifications, savedItems] = await Promise.all([
    prisma.post.findMany({
      where: { userId }, orderBy: { createdAt: 'desc' }, take: 1000,
      select: { id: true, content: true, imageUrl: true, videoUrl: true, context: true, createdAt: true, likes: true },
    }),
    prisma.product.findMany({
      where: { userId }, orderBy: { createdAt: 'desc' }, take: 500,
      select: { id: true, title: true, description: true, price: true, type: true, category: true, imageUrl: true, createdAt: true },
    }),
    prisma.event.findMany({
      where: { organizerId: userId }, orderBy: { createdAt: 'desc' }, take: 500,
      select: { id: true, title: true, description: true, eventDate: true, location: true, createdAt: true },
    }),
    prisma.notification.findMany({
      where: { userId }, orderBy: { createdAt: 'desc' }, take: 200,
      select: { id: true, type: true, title: true, message: true, link: true, read: true, createdAt: true },
    }),
    prisma.savedItem.findMany({
      where: { userId }, orderBy: { createdAt: 'desc' }, take: 500,
      select: { itemType: true, itemId: true, createdAt: true },
    }),
  ])

  const payload = {
    exportedAt: new Date().toISOString(),
    format: 'xistrymemz-export-v1',
    profile: user,
    posts,
    products,
    organizedEvents,
    notifications,
    savedItems,
  }

  return NextResponse.json(payload, {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="xistrymemz-export-${EXPORT_DATE()}.json"`,
    },
  })
}
