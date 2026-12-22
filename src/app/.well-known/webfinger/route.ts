import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { actorUrl, getBaseUrl } from '@/lib/federation'

// WebFinger discovery: GET /.well-known/webfinger?resource=acct:user@domain
// Mastodon and peers resolve @user@domain through this to the actor document.
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const resource = searchParams.get('resource') || ''
  const match = resource.match(/^acct:([^@]+)@(.+)$/i)
  if (!match) {
    return NextResponse.json({ error: 'Bad resource' }, { status: 400 })
  }
  const [, rawUsername, domain] = match
  const baseUrl = getBaseUrl()
  let expectedHost = ''
  try { expectedHost = new URL(baseUrl).host } catch { expectedHost = '' }
  if (expectedHost && domain.toLowerCase() !== expectedHost.toLowerCase()) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  const username = rawUsername.toLowerCase()
  const user = await prisma.user.findFirst({
    where: { OR: [{ username }, { id: username }] },
    select: { id: true, username: true, federatedUrl: true },
  })
  if (!user) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  const canonical = user.username || user.id
  const href = user.federatedUrl || actorUrl(canonical)
  return NextResponse.json(
    {
      subject: resource,
      aliases: [href],
      links: [
        {
          rel: 'self',
          type: 'application/activity+json',
          href,
        },
        {
          rel: 'http://webfinger.net/rel/profile-page',
          type: 'text/html',
          href: `${getBaseUrl()}/profile/${canonical}`,
        },
      ],
    },
    {
      headers: {
        'Content-Type': 'application/jrd+json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
      },
    },
  )
}
