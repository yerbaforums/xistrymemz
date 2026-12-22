import { apiError, NextResponse } from '@/lib/api-helpers'
import { prisma } from '@/lib/prisma'
import { getBaseUrl } from '@/lib/federation'

export async function GET(
  request: Request,
  { params }: { params: Promise<{ username: string }> }
) {
  const { username: param } = await params
  // Registration sets federatedUrl from username, falling back to the user id
  // for username-less accounts — accept either so both resolve.
  const user = await prisma.user.findFirst({
    where: { OR: [{ username: param }, { id: param }] },
  })
  if (!user) {
    return apiError("Not found", 404)
  }
  const username = user.username || user.id

  const baseUrl = getBaseUrl()
  const actorUrl = user.federatedUrl || `${baseUrl}/api/fediverse/actor/${username}`

  const actor: Record<string, unknown> = {
    '@context': [
      'https://www.w3.org/ns/activitystreams',
      'https://w3id.org/security/v1',
      { manuallyApprovesFollowers: 'as:manuallyApprovesFollowers' }
    ],
    id: actorUrl,
    type: 'Person',
    preferredUsername: username,
    name: user.name || username,
    summary: user.bio || '',
    url: `${baseUrl}/profile/${username}`,
    inbox: `${baseUrl}/api/fediverse/inbox`,
    outbox: `${baseUrl}/api/fediverse/outbox/${user.id}`,
    followers: `${actorUrl}/followers`,
    following: `${actorUrl}/following`,
    manuallyApprovesFollowers: false,
    published: user.createdAt.toISOString()
  }

  if (user.publicKey) {
    actor.publicKey = {
      id: `${actorUrl}#main-key`,
      owner: actorUrl,
      publicKeyPem: user.publicKey,
    }
  }
  if (user.coverImage) {
    actor.image = { type: 'Image', url: user.coverImage }
  }

  if (user.image) {
    actor.icon = { type: 'Image', url: user.image }
  }

  return NextResponse.json(actor, {
    headers: { 'Content-Type': 'application/activity+json; charset=utf-8' }
  })
}
