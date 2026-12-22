import { apiSuccess, apiError } from '@/lib/api-helpers'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id: projectId } = await params
  const updates = await prisma.projectUpdate.findMany({
    where: { projectId },
    orderBy: { createdAt: 'desc' },
    include: {
      user: { select: { id: true, name: true, image: true } },
      _count: { select: { likesRelation: true, comments: true } }
    }
  })
  return apiSuccess(updates)
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) return apiError("Unauthorized", 401)

  const { id: projectId } = await params
  const body = await request.json()
  const { content, imageUrl, images } = body

  const parsedImages: string[] = Array.isArray(images)
    ? images.filter((entry: unknown) => typeof entry === 'string' && entry.trim())
    : (() => { try { const p = JSON.parse(String(images ?? '')); return Array.isArray(p) ? p.filter((e: unknown) => typeof e === 'string' && e.trim()) : [] } catch { return [] } })()
  if (!content?.trim() && !imageUrl && parsedImages.length === 0) return apiError("Add text or a photo to post an update.", 400)

  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: { userId: true }
  })
  if (!project) return apiError("Project not found", 404)

  const isOwner = project.userId === session.user.id
  const isEditor = await prisma.projectEditor.findFirst({
    where: { projectId, userId: session.user.id }
  })
  const userRole = (session.user as { role?: string }).role
  const isAdmin = userRole === 'ADMIN'

  if (!isOwner && !isEditor && !isAdmin) {
    return apiError("Forbidden", 403)
  }

  const update = await prisma.projectUpdate.create({
    data: {
      content: typeof content === 'string' ? content.trim() : '',
      imageUrl: imageUrl || parsedImages[0] || null,
      images: parsedImages.length > 0 ? JSON.stringify(parsedImages) : (typeof images === 'string' ? images : null),
      userId: session.user.id,
      projectId
    },
    include: {
      user: { select: { id: true, name: true, image: true } },
      _count: { select: { likesRelation: true, comments: true } }
    }
  })

  return apiSuccess(update)
}
