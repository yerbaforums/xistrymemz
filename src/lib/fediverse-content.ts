import { prisma } from '@/lib/prisma'
import { actorUrl, escapeHtml, getBaseUrl } from '@/lib/federation'

export async function buildForumNote(postId: string) {
  const post = await prisma.forumPost.findUnique({
    where: { id: postId },
    include: {
      author: { select: { id: true, username: true, federatedUrl: true } },
      category: { select: { name: true } },
    },
  })
  if (!post) return null
  const baseUrl = getBaseUrl()
  const actor = post.author.federatedUrl || actorUrl(post.author.username || post.author.id)
  const note = {
    '@context': 'https://www.w3.org/ns/activitystreams',
    id: `${baseUrl}/api/fediverse/note/${post.id}`,
    type: 'Note',
    attributedTo: actor,
    url: `${baseUrl}/community/forum/${post.id}`,
    content: `<p>${escapeHtml(post.content)}</p>`,
    title: post.title,
    published: post.createdAt.toISOString(),
    updated: post.updatedAt.toISOString(),
    tag: post.category ? [{ type: 'Hashtag', name: `#${post.category.name}` }] : [],
    to: ['https://www.w3.org/ns/activitystreams#Public'],
    cc: [`${actor}/followers`],
  }
  const activity = {
    '@context': 'https://www.w3.org/ns/activitystreams',
    id: `${baseUrl}/api/fediverse/activity/${post.id}`,
    type: 'Create',
    actor,
    published: post.createdAt.toISOString(),
    object: note,
    to: ['https://www.w3.org/ns/activitystreams#Public'],
    cc: [`${actor}/followers`],
  }
  return { note, activity }
}
