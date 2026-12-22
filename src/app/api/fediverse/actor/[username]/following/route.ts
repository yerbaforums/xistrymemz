import { apiError, NextResponse } from '@/lib/api-helpers'
import { prisma } from '@/lib/prisma'
import { actorUrl } from '@/lib/federation'

export async function GET(request: Request, { params }: { params: Promise<{ username: string }> }) {
  const { username: param } = await params
  const user = await prisma.user.findFirst({
    where: { OR: [{ username: param }, { id: param }] },
    select: { id: true, username: true, federatedUrl: true },
  })
  if (!user) return apiError('Not found', 404)

  const { searchParams } = new URL(request.url)
  const page = Math.max(1, parseInt(searchParams.get('page') || '1'))
  const limit = 20

  const [total, rows] = await Promise.all([
    prisma.follow.count({ where: { followerId: user.id, status: 'ACCEPTED' } }),
    prisma.follow.findMany({
      where: { followerId: user.id, status: 'ACCEPTED' },
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
      select: {
        remoteActorUrl: true,
        followed: { select: { id: true, username: true, federatedUrl: true } },
      },
    }),
  ])

  const actor = user.federatedUrl || actorUrl(user.username || user.id)
  const collectionUrl = `${actor}/following`
  const totalPages = Math.max(1, Math.ceil(total / limit))

  const collection: Record<string, unknown> = {
    '@context': 'https://www.w3.org/ns/activitystreams',
    id: collectionUrl,
    type: 'OrderedCollection',
    totalItems: total,
    first: `${collectionUrl}?page=1`,
    last: `${collectionUrl}?page=${totalPages}`,
  }
  if (page <= totalPages) {
    collection.partOf = collectionUrl
    collection.orderedItems = rows
      .map((r) => r.remoteActorUrl || r.followed?.federatedUrl || (r.followed ? actorUrl(r.followed.username || r.followed.id) : null))
      .filter((v): v is string => Boolean(v))
  }
  return NextResponse.json(collection, {
    headers: { 'Content-Type': 'application/activity+json; charset=utf-8' },
  })
}
