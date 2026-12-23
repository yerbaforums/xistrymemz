import { NextResponse } from '@/lib/api-helpers'
import { prisma } from '@/lib/prisma'

export async function GET() {
  const [userCount, forumPostCount, postCount] = await Promise.all([
    prisma.user.count(),
    prisma.forumPost.count(),
    prisma.post.count()
  ])
  const postCountTotal = forumPostCount + postCount

  return NextResponse.json({
    version: '2.1',
    software: { name: 'xistrymemz', version: '0.9.0' },
    protocols: { inbound: ['activitypub'], outbound: ['activitypub'] },
    services: { inbound: [], outbound: [] },
    openRegistrations: true,
    usage: {
      users: { total: userCount, activeHalfyear: userCount, activeMonth: userCount },
      localPosts: postCountTotal,
      localComments: 0
    },
    metadata: {
      nodeName: 'XistrYmemZ — The Cosmic Whitepages Cooperative',
      nodeDescription: 'A collaborative planning and community platform'
    }
  })
}
