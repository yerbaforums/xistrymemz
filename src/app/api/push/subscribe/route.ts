import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { apiSuccess, apiError, apiUnauthorized } from '@/lib/api-helpers'
import { getVapidPublicKey, isPushConfigured } from '@/lib/push'
import { z } from 'zod'

const subscribeSchema = z.object({
  endpoint: z.string().url(),
  keys: z.object({
    p256dh: z.string().min(1),
    auth: z.string().min(1),
  }),
  userAgent: z.string().max(500).optional(),
})

export async function GET() {
  return apiSuccess({
    configured: isPushConfigured(),
    publicKey: getVapidPublicKey(),
  })
}

export async function POST(request: Request) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) return apiUnauthorized()

  let body: unknown
  try { body = await request.json() } catch { return apiError('Invalid JSON', 400) }
  const parsed = subscribeSchema.safeParse(body)
  if (!parsed.success) return apiError('Invalid subscription', 400)

  const { endpoint, keys } = parsed.data
  if (!endpoint.startsWith('https://')) return apiError('Endpoint must be https', 400)

  const userAgent = parsed.data.userAgent || request.headers.get('user-agent') || null
  const sub = await prisma.pushSubscription.upsert({
    where: { endpoint },
    create: { userId: session.user.id, endpoint, p256dh: keys.p256dh, auth: keys.auth, userAgent },
    update: { userId: session.user.id, p256dh: keys.p256dh, auth: keys.auth, userAgent },
  })
  return apiSuccess({ subscribed: true, id: sub.id }, 201)
}

export async function DELETE(request: Request) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) return apiUnauthorized()

  let body: unknown
  try { body = await request.json() } catch { return apiError('Invalid JSON', 400) }
  const endpoint = (body as { endpoint?: string })?.endpoint
  if (!endpoint) return apiError('endpoint required', 400)

  await prisma.pushSubscription.deleteMany({
    where: { endpoint, userId: session.user.id },
  })
  return apiSuccess({ unsubscribed: true })
}
