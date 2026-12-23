import { apiSuccess, apiError, withAuth } from '@/lib/api-helpers'
import { prisma } from '@/lib/prisma'
import { sseManager } from '@/lib/sse'

// POST /api/messages/typing — ephemeral "typing…" signal over SSE.
// No DB write; the receiver's open chat tab shows it for a few seconds.
export const POST = withAuth(async (req, session) => {
  let body: { receiverId?: string }
  try {
    body = (await req.json()) as { receiverId?: string }
  } catch {
    return apiError('Invalid JSON body', 400)
  }
  const { receiverId } = body
  if (!receiverId || receiverId === session.user.id) {
    return apiError('receiverId required', 400)
  }
  const receiver = await prisma.user.findUnique({ where: { id: receiverId }, select: { id: true } })
  if (!receiver) return apiError('Receiver not found', 404)

  sseManager.emit(receiverId, JSON.stringify({ type: 'typing', from: session.user.id }))
  return apiSuccess({ typing: true })
})
