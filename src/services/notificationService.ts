import { prisma } from '@/lib/prisma'
import { shouldNotify, shouldPush, shouldEmail, getUserPreferences } from '@/services/preferenceService'
import { sendPushToUser } from '@/lib/push'
import { sendNotificationEmail } from '@/lib/email'
import { sseManager } from '@/lib/sse'

type NotificationType = 'CONNECTION_REQUEST' | 'CONNECTION_ACCEPTED' | 'NEW_MESSAGE'
  | 'PROJECT_UPDATE' | 'EVENT_REMINDER' | 'REQUEST_FULFILLED' | 'NEW_FOLLOWER'
  | 'MENTION' | 'LIKE' | 'COMMENT' | 'SYSTEM'
  | 'TICKET_PAID'
  | 'APPOINTMENT_REQUEST' | 'APPOINTMENT_CONFIRMED' | 'APPOINTMENT_DECLINED'
  | 'APPOINTMENT_RESCHEDULED' | 'APPOINTMENT_PAID' | 'APPOINTMENT_COMPLETED'
  | 'OFFER_RECEIVED' | 'OFFER_ACCEPTED' | 'OFFER_REJECTED' | 'OFFER_WITHDRAWN'
  | 'OFFER_COUNTERED'
  | 'OFFER_COMPLETED' | 'ORDER_UPDATE' | 'ORDER_CREATED' | 'REQUEST_UPDATE'
  | 'SPONSORSHIP_REMINDER' | 'SPONSORSHIP_RECEIVED'
  | 'BLOG_PUBLISHED' | 'SCHOOL_PUBLISHED'

export async function createNotification(params: {
  type: NotificationType
  userId: string
  title?: string
  actorId?: string
  entityId?: string
  entityType?: string
  message: string
  link?: string
}) {
  const enabled = await shouldNotify(params.userId, params.type)
  if (!enabled) return null

  const prefs = await getUserPreferences(params.userId)
  const hidePreview = prefs.privacy?.hidePushPreview === true
  const inAppEnabled = prefs.delivery?.in_app !== false

  const deliverPush = () => {
    void (async () => {
      if (!(await shouldPush(params.userId))) return
      await sendPushToUser(params.userId, hidePreview
        ? {
            title: 'XistrYmemZ',
            body: 'You have a new notification.',
            url: params.link || '/notifications',
            tag: params.type,
          }
        : {
            title: params.title ?? params.type,
            body: params.message,
            url: params.link || '/notifications',
            tag: params.type,
          })
    })().catch(() => {})
  }

  const maybeEmail = () => {
    if (params.type !== 'ORDER_CREATED' && params.type !== 'ORDER_UPDATE') return
    void (async () => {
      if (!(await shouldEmail(params.userId, params.type))) return
      const user = await prisma.user.findUnique({ where: { id: params.userId }, select: { email: true } })
      if (user?.email) {
        await sendNotificationEmail(user.email, {
          title: params.title ?? params.type,
          message: params.message,
          link: params.link,
        })
      }
    })().catch(() => {})
  }

  if (!inAppEnabled) {
    // In-App delivery off: no DB row (nothing to list/mark read), but push,
    // SSE refresh signals, and order emails still flow per their own toggles.
    try {
      sseManager.emit(params.userId, JSON.stringify({ type: params.type === 'NEW_MESSAGE' ? 'message' : 'notification' }))
    } catch { /* SSE is progressive enhancement */ }
    deliverPush()
    maybeEmail()
    return null
  }

  const notification = await prisma.notification.create({
    data: {
      type: params.type,
      userId: params.userId,
      title: params.title ?? params.type,
      message: params.message,
      link: params.link || null,
      relatedId: params.entityId ?? params.actorId ?? null,
    },
  })

  // Instant in-app delivery to open tabs (Header badge, messages view).
  try {
    sseManager.emit(params.userId, JSON.stringify({
      type: params.type === 'NEW_MESSAGE' ? 'message' : 'notification',
      notification: {
        id: notification.id,
        type: notification.type,
        title: notification.title,
        message: notification.message,
        link: notification.link,
        relatedId: notification.relatedId,
      },
    }))
  } catch { /* SSE is progressive enhancement */ }

  // Best-effort Web Push + order email fan-out — never block/fail creation.
  deliverPush()
  maybeEmail()

  return notification
}

export async function findNotifications(userId: string, query: { page?: number; limit?: number; unreadOnly?: boolean }) {
  const { page = 1, limit = 20, unreadOnly } = query
  const skip = (page - 1) * limit

  const where: Record<string, unknown> = { userId }
  if (unreadOnly) where.read = false

  const [notifications, total, unreadCount] = await Promise.all([
    prisma.notification.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip,
      take: limit,
    }),
    prisma.notification.count({ where: { userId } }),
    prisma.notification.count({ where: { userId, read: false } }),
  ])

  return { notifications, total, unreadCount, page, pageSize: limit, totalPages: Math.ceil(total / limit) }
}

export async function markAsRead(notificationId: string, userId: string) {
  return prisma.notification.updateMany({
    where: { id: notificationId, userId },
    data: { read: true },
  })
}

export async function markAllAsRead(userId: string) {
  return prisma.notification.updateMany({
    where: { userId, read: false },
    data: { read: true },
  })
}

export async function deleteNotification(id: string, userId: string) {
  await prisma.notification.deleteMany({ where: { id, userId } })
  return { deleted: true }
}
