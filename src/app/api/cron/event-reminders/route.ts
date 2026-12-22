import { apiSuccess, NextResponse } from '@/lib/api-helpers'
import { prisma } from '@/lib/prisma'
import { createNotification } from '@/services/notificationService'

const HORIZON_MS = 36 * 60 * 60 * 1000
const DEDUPE_MS = 24 * 60 * 60 * 1000

function authorized(request: Request): boolean {
  const required = process.env.CRON_SECRET
  if (!required) return true
  if (request.headers.get('authorization') === `Bearer ${required}`) return true
  const url = new URL(request.url)
  return url.searchParams.get('secret') === required
}

// GET /api/cron/event-reminders — daily: notify organizers + joiners about
// marketplace events starting within the next 36 hours. Deduped per
// recipient/event/day so re-runs and retries don't spam. createNotification
// honours the EVENT_REMINDER preference and fans out Web Push.
export async function GET(request: Request) {
  if (!authorized(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const now = new Date()
  const horizon = new Date(now.getTime() + HORIZON_MS)
  const events = await prisma.event.findMany({
    where: {
      isCancelled: false,
      eventDate: { gt: now, lte: horizon },
    },
    select: {
      id: true,
      title: true,
      eventDate: true,
      organizerId: true,
      eventJoiners: { select: { userId: true } },
    },
    take: 200,
  })

  let reminded = 0
  for (const event of events) {
    const recipientIds = new Set<string>([
      event.organizerId,
      ...event.eventJoiners.map((j) => j.userId),
    ])
    const soonLabel = event.eventDate && event.eventDate.getTime() - now.getTime() < 12 * 60 * 60 * 1000
      ? 'today'
      : 'within 24 hours'
    for (const userId of recipientIds) {
      const already = await prisma.notification.findFirst({
        where: {
          userId,
          type: 'EVENT_REMINDER',
          relatedId: event.id,
          createdAt: { gt: new Date(now.getTime() - DEDUPE_MS) },
        },
        select: { id: true },
      })
      if (already) continue
      try {
        const created = await createNotification({
          type: 'EVENT_REMINDER',
          userId,
          title: 'Event reminder',
          message: `"${event.title}" starts ${soonLabel}.`,
          link: `/events/${event.id}`,
          entityId: event.id,
        })
        if (created) reminded++
      } catch { /* preference/DB failure for one recipient shouldn't block the rest */ }
    }
  }

  return apiSuccess({ reminded, checked: events.length })
}
