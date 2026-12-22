import { apiSuccess, NextResponse } from '@/lib/api-helpers'
import { prisma } from '@/lib/prisma'
import { actorUrl, deliverToInbox, fetchActorDocument, verifyHttpSignature } from '@/lib/federation'
import crypto from 'crypto'

function handleFromDomain(actorUrlStr: string): string {
  try { return new URL(actorUrlStr).hostname } catch { return 'unknown' }
}

function idFromUrl(url: string): string {
  return url.replace(/\/+$/, '').split('/').pop() || url
}

async function resolvePublicKeyPem(actorUrlStr: string): Promise<string | null> {
  const local = await prisma.user.findFirst({
    where: { federatedUrl: actorUrlStr },
    select: { publicKey: true },
  })
  if (local?.publicKey) return local.publicKey

  const identity = await prisma.federatedIdentity.findUnique({
    where: { actorUrl: actorUrlStr },
    select: { publicKeyPem: true },
  })
  if (identity?.publicKeyPem) return identity.publicKeyPem

  const actorDoc = await fetchActorDocument(actorUrlStr)
  if (!actorDoc || actorDoc.id !== actorUrlStr) return null
  const pubKey = (actorDoc.publicKey as Record<string, unknown> | undefined)?.publicKeyPem
  return typeof pubKey === 'string' && pubKey ? pubKey : null
}

interface FollowResult {
  remoteInboxUrl: string | null
  followedUser: { id: string; username: string | null; federatedUrl: string | null; privateKey: string | null }
}

async function handleFollow(actorUrlStr: string, objectId: string): Promise<FollowResult | null> {
  const followedUser = await prisma.user.findFirst({
    where: { federatedUrl: objectId },
    select: { id: true, username: true, federatedUrl: true, privateKey: true },
  })
  if (!followedUser) return null

  // Known local user following (e.g. same-instance delivery) — no remote Accept needed.
  const sender = await prisma.user.findFirst({
    where: { federatedUrl: actorUrlStr },
    select: { id: true, inboxUrl: true },
  })
  if (sender && sender.inboxUrl?.includes(new URL(actorUrlStr).host)) {
    const existing = await prisma.follow.findUnique({
      where: { followerId_followedId: { followerId: sender.id, followedId: followedUser.id } },
    })
    if (!existing) {
      await prisma.follow.create({
        data: {
          followerId: sender.id, followedId: followedUser.id,
          remoteActorUrl: actorUrlStr,
          remoteInboxUrl: sender.inboxUrl,
          status: 'ACCEPTED',
        },
      })
      await prisma.user.update({ where: { id: sender.id }, data: { followingCount: { increment: 1 } } })
      await prisma.user.update({ where: { id: followedUser.id }, data: { followersCount: { increment: 1 } } })
    }
    return { remoteInboxUrl: null, followedUser }
  }

  let identity = await prisma.federatedIdentity.findUnique({ where: { actorUrl: actorUrlStr } })
  let remoteInboxUrl: string | null = identity?.inboxUrl || null
  if (!identity) {
    const actor = await fetchActorDocument(actorUrlStr)
    if (!actor) return null

    const preferredUsername = (actor.preferredUsername as string) || ''
    const domain = handleFromDomain(actorUrlStr)
    const handle = `@${preferredUsername}@${domain}`
    const name = (actor.name as string) || preferredUsername
    const inboxUrl = (actor.inbox as string) || ''
    const sharedInbox = (actor.sharedInbox as string) || null
    const pubKey = (actor.publicKey as Record<string, unknown>)?.publicKeyPem as string || null
    remoteInboxUrl = inboxUrl || null

    const domainSlug = domain.replace(/[^a-z0-9]/g, '-').slice(0, 20)
    const username = `${preferredUsername.toLowerCase()}_${domainSlug}`.replace(/[^a-z0-9_]/g, '')

    const newUser = await prisma.user.upsert({
      where: { federatedUrl: actorUrlStr },
      update: {},
      create: {
        name,
        username,
        federatedUrl: actorUrlStr,
        inboxUrl,
        publicKey: pubKey,
        password: '', // remote users have no password
        email: `${preferredUsername}@${domain}`, // placeholder email
      },
    })

    identity = await prisma.federatedIdentity.create({
      data: {
        userId: newUser.id,
        handle,
        actorUrl: actorUrlStr,
        inboxUrl,
        sharedInboxUrl: sharedInbox,
        publicKeyPem: pubKey,
        remoteInstanceUrl: `https://${domain}`,
        verifiedAt: new Date(),
      },
    })
  }

  const existingFollow = identity.userId ? await prisma.follow.findUnique({
    where: { followerId_followedId: { followerId: identity.userId, followedId: followedUser.id } },
  }) : null
  if (!existingFollow && identity.userId) {
    await prisma.follow.create({
      data: {
        followerId: identity.userId,
        followedId: followedUser.id,
        remoteActorUrl: actorUrlStr,
        remoteInboxUrl,
        status: 'ACCEPTED',
      },
    })
    await prisma.user.update({ where: { id: identity.userId }, data: { followingCount: { increment: 1 } } })
    await prisma.user.update({ where: { id: followedUser.id }, data: { followersCount: { increment: 1 } } })
  }
  return { remoteInboxUrl, followedUser }
}

export async function POST(request: Request) {
  try {
    const rawBody = await request.text()
    let body: Record<string, unknown>
    try {
      body = JSON.parse(rawBody) as Record<string, unknown>
    } catch {
      return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
    }
    const activityId = (body.id as string) || `urn:uuid:${crypto.randomUUID()}`
    const type = body.type as string
    const actor = body.actor as string
    const object = body.object

    // Authenticate the signer before trusting any of it. The signature's
    // keyId owner must be the claimed actor.
    if (!actor) return NextResponse.json({ error: 'Missing actor' }, { status: 400 })
    const verified = await verifyHttpSignature(request, rawBody, resolvePublicKeyPem, actor)
    if (!verified.ok) {
      console.warn(`[fediverse-inbox] rejected ${type} from ${actor}: ${verified.reason}`)
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const existing = await prisma.inboxActivity.findUnique({ where: { activityId } })
    if (existing) return apiSuccess({ status: 'duplicate' })

    const objectId = typeof object === 'string' ? object : (object as Record<string, unknown> | undefined)?.id as string | undefined
    await prisma.inboxActivity.create({
      data: { activityId, type, actor: actor || '', objectId, raw: rawBody },
    })

    switch (type) {
      case 'Follow': {
        if (!objectId) break
        const result = await handleFollow(actor, objectId)
        if (result?.remoteInboxUrl && result.followedUser.privateKey) {
          const followedActor = result.followedUser.federatedUrl
            || (result.followedUser.username ? actorUrl(result.followedUser.username) : null)
          if (followedActor) {
            await deliverToInbox(
              result.remoteInboxUrl,
              {
                '@context': 'https://www.w3.org/ns/activitystreams',
                id: `${followedActor}/accepts/${activityId}`,
                type: 'Accept',
                actor: followedActor,
                object: body,
              },
              result.followedUser.privateKey,
              `${followedActor}#main-key`,
            )
          }
        }
        break
      }

      case 'Like': {
        if (!objectId) break
        const shortId = idFromUrl(objectId)
        const likedPost = await prisma.forumPost.findFirst({ where: { OR: [{ id: objectId }, { federatedUrl: objectId }, { id: shortId }] } })
        if (likedPost) {
          await prisma.forumPost.update({ where: { id: likedPost.id }, data: { likes: { increment: 1 } } })
        } else {
          const liked = await prisma.post.findFirst({ where: { id: shortId } })
          if (liked) await prisma.post.update({ where: { id: liked.id }, data: { likes: { increment: 1 } } })
        }
        break
      }

      case 'Announce':
      case 'Create': {
        if (!objectId) break
        const shortId = idFromUrl(objectId)
        const announcedPost = await prisma.forumPost.findFirst({ where: { OR: [{ id: objectId }, { federatedUrl: objectId }, { id: shortId }] } })
        if (announcedPost) await prisma.forumPost.update({ where: { id: announcedPost.id }, data: { reposts: { increment: 1 } } })
        break
      }

      case 'Undo': {
        const undoType = (body.object as Record<string, unknown> | undefined)?.type as string | undefined
        const undoObject = (body.object as Record<string, unknown> | undefined)?.object as string | undefined
        if (undoType === 'Follow' && undoObject) {
          const unfollowedUser = await prisma.user.findFirst({ where: { federatedUrl: undoObject } })
          const unfollower = await prisma.user.findFirst({ where: { federatedUrl: actor } })
          if (unfollowedUser && unfollower) {
            const deleted = await prisma.follow.deleteMany({
              where: { followerId: unfollower.id, followedId: unfollowedUser.id },
            })
            if (deleted.count > 0) {
              await prisma.user.update({ where: { id: unfollower.id }, data: { followingCount: { decrement: 1 } } })
              await prisma.user.update({ where: { id: unfollowedUser.id }, data: { followersCount: { decrement: 1 } } })
            }
          }
        } else if (undoType === 'Like' && undoObject) {
          const shortId = idFromUrl(undoObject)
          const unlikedPost = await prisma.forumPost.findFirst({ where: { OR: [{ id: undoObject }, { federatedUrl: undoObject }, { id: shortId }] } })
          if (unlikedPost) await prisma.forumPost.update({ where: { id: unlikedPost.id }, data: { likes: { decrement: 1 } } })
          else {
            const unliked = await prisma.post.findFirst({ where: { id: shortId } })
            if (unliked) await prisma.post.update({ where: { id: unliked.id }, data: { likes: { decrement: 1 } } })
          }
        }
        break
      }

      case 'Delete': {
        const identity = await prisma.federatedIdentity.findUnique({ where: { actorUrl: actor } })
        if (identity?.userId) {
          await prisma.follow.deleteMany({ where: { followerId: identity.userId } })
          await prisma.follow.deleteMany({ where: { followedId: identity.userId } })
          await prisma.federatedIdentity.delete({ where: { id: identity.id } })
        }
        break
      }
    }

    return apiSuccess({ status: 'ok' })
  } catch (error) {
    console.error('Inbox error:', error)
    return NextResponse.json({ error: 'Internal error' }, { status: 500 })
  }
}
