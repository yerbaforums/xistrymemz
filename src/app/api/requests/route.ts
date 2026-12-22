import { apiSuccess, apiError, NextResponse } from '@/lib/api-helpers'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { requestSchema, validateBody } from '@/lib/schemas'
import { extractAndLinkHashtags, linkHashtags } from '@/services/hashtagService'
import { serializeDonationAddresses, donationAddressesToLegacy } from '@/lib/donations'
import type { DonationAddr } from '@/types/product'

export async function GET(request: Request) {
  try {
    const session = await getServerSession(authOptions)
    const { searchParams } = new URL(request.url)
    const publicOnly = searchParams.get('public') === 'true'
    const projectId = searchParams.get('projectId')
    const groupId = searchParams.get('groupId')
    const productId = searchParams.get('productId')
    const schoolContentId = searchParams.get('schoolContentId')
    const eventId = searchParams.get('eventId')
    const category = searchParams.get('category')
    const priority = searchParams.get('priority')
    const status = searchParams.get('status')
    const userId = searchParams.get('userId')
    const q = searchParams.get('q')

    const where: Record<string, unknown> = {}

    if (publicOnly) {
      where.OR = [
        { isPublic: true },
        { project: { published: true } }
      ]
    } else if (session?.user?.id) {
      where.OR = [
        { userId: session.user.id },
        { project: { userId: session.user.id } },
        { project: { editors: { some: { userId: session.user.id } } } },
        { isPublic: true }
      ]
    } else {
      where.OR = [
        { isPublic: true },
        { project: { published: true } }
      ]
    }

    if (projectId) where.projectId = projectId
    if (groupId) where.groupId = groupId
    if (productId) where.productId = productId
    if (schoolContentId) where.schoolContentId = schoolContentId
    if (eventId) where.eventId = eventId
    if (category) where.category = category
    if (priority) where.priority = priority
    if (status) where.status = status
    if (userId) where.userId = userId
    if (q) {
      where.OR = [
        ...(where.OR as Record<string, unknown>[]),
        { title: { contains: q, mode: 'insensitive' } },
        { description: { contains: q, mode: 'insensitive' } }
      ].filter(Boolean)
    }

    const page = Math.max(1, parseInt(searchParams.get('page') || '1'))
    const pageSize = Math.min(100, Math.max(1, parseInt(searchParams.get('pageSize') || '20')))
    const skip = (page - 1) * pageSize

    const [requests, total] = await Promise.all([
      prisma.request.findMany({
        where,
        include: {
          project: { select: { id: true, title: true, imageUrl: true, status: true, published: true } },
          group: { select: { id: true, name: true } },
          product: { select: { id: true, title: true } },
          schoolContent: { select: { id: true, title: true } },
          event: { select: { id: true, title: true } },
          user: {
            select: {
              id: true, name: true, username: true, image: true, shopSlug: true,
              donationAddresses: {
                where: { isPublic: true },
                orderBy: { sortOrder: 'asc' }
              }
            }
          },
          hashtags: {
            include: { hashtag: { select: { tag: true } } }
          },
          _count: {
            select: { comments: true, fulfillments: true, supports: true, contributions: true }
          }
        },
        skip,
        take: pageSize,
        orderBy: { createdAt: 'desc' }
      }),
      prisma.request.count({ where })
    ])

    const items = requests.map(({ hashtags, ...rest }) => ({
      ...rest,
      hashtags: hashtags.map(h => h.hashtag.tag),
    }))
    return NextResponse.json({ items, total, page, pageSize, totalPages: Math.ceil(total / pageSize) })
  } catch (error) {
    console.error('GET /api/requests:', error)
    return apiError("Internal server error", 500)
  }
}

export async function POST(request: Request) {
  try {
    const session = await getServerSession(authOptions)

    if (!session?.user?.id) {
      return apiError("Unauthorized", 401)
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return apiError("Invalid JSON body", 400);
    }

    const validation = validateBody(requestSchema, body)

    if (!validation.success) {
      return NextResponse.json({ error: validation.error }, { status: 400 })
    }

    const { title, description, imageUrl, projectId, productId, groupId, schoolContentId, eventId, category, priority, budget, goalAmount, payoutCurrency, currentFunding, location, isPublic, createGroup, acceptsDonations, selectedDonationAddrs, hashtags, customFields, deadline } = validation.data

    if (projectId) {
      const project = await prisma.project.findFirst({
        where: { id: projectId }
      })
      if (!project) {
        return apiError("Project not found", 404)
      }
      const isOwner = project.userId === session.user.id
      const isEditor = await prisma.projectEditor.findFirst({
        where: { projectId, userId: session.user.id }
      })
      const userRole = (session.user as { role?: string }).role
      const isAdmin = userRole === 'ADMIN'
      if (!isOwner && !isEditor && !isAdmin) {
        return apiError("You do not have permission to add requests to this project", 403)
      }
    }

    if (productId && !isPublic) {
      const product = await prisma.product.findFirst({
        where: { id: productId, acceptsRequests: true }
      })
      if (!product) {
        return apiError("Product not found or not available for requests", 404)
      }
    }

    if (groupId) {
      const group = await prisma.group.findFirst({
        where: { id: groupId }
      })
      if (!group) {
        return apiError("Group not found", 404)
      }
    }

    if (schoolContentId) {
      const content = await prisma.schoolContent.findFirst({
        where: { id: schoolContentId }
      })
      if (!content) {
        return apiError("School content not found", 404)
      }
    }

    if (eventId) {
      const event = await prisma.event.findFirst({
        where: { id: eventId }
      })
      if (!event) {
        return apiError("Event not found", 404)
      }
    }

    const selectedAddrList: DonationAddr[] = (acceptsDonations ? selectedDonationAddrs || [] : []).map(a => ({
      id: a.id,
      currency: a.currency,
      address: a.address,
      label: a.label ?? null,
      qrCodeUrl: a.qrCodeUrl ?? null,
      showQR: a.showQR ?? true,
      sortOrder: a.sortOrder ?? 0,
    }))

    const req = await prisma.request.create({
      data: {
        title,
        description,
        imageUrl: imageUrl || null,
        projectId: projectId || null,
        productId: productId || null,
        groupId: groupId || null,
        schoolContentId: schoolContentId || null,
        eventId: eventId || null,
        userId: session.user.id,
        category: category || 'FUNDING',
        priority: priority || 'MEDIUM',
        budget: budget || null,
        goalAmount: goalAmount || null,
        payoutCurrency: payoutCurrency || 'FUSD',
        currentFunding: currentFunding || 0,
        location: location || null,
        isPublic: isPublic || false,
        allowFulfillments: body.allowFulfillments !== undefined ? body.allowFulfillments : true,
        showDonationAddress: body.showDonationAddress !== undefined ? body.showDonationAddress : true,
        acceptsDonations: acceptsDonations ?? false,
        ...donationAddressesToLegacy(selectedAddrList),
        donationAddresses: serializeDonationAddresses(selectedAddrList),
        status: 'PENDING',
        deadline: deadline && !Number.isNaN(new Date(deadline).getTime()) ? new Date(deadline) : null,
        customFields: customFields != null
          ? customFields.filter(f => f && typeof f === 'object' && typeof f.label === 'string' && f.label.trim())
            .map(f => ({
              label: f.label.trim(),
              type: f.type ?? 'text',
              required: !!f.required,
              options: Array.isArray(f.options) ? f.options.filter((o: unknown) => typeof o === 'string') : null,
              defaultValue: typeof f.defaultValue === 'string' ? f.defaultValue : null,
            }))
          : undefined,
      },
      include: {
        user: { select: { id: true, name: true, username: true, email: true, image: true, shopSlug: true } }
      }
    })

    if (Array.isArray(hashtags) && hashtags.length > 0) {
      await linkHashtags('REQUEST', req.id, hashtags)
    } else {
      const text = [title, description || ''].join(' ')
      await extractAndLinkHashtags(text, 'REQUEST', req.id)
    }

    if (createGroup) {
      const groupName = `${title} Discussion`
      const group = await prisma.group.create({
        data: {
          name: groupName,
          description: `Community discussion group for the request: ${title}. ${description || ''}`,
          isLocationBased: !!location,
          location: location || null,
          userId: session.user.id,
          members: {
            create: {
              userId: session.user.id,
              role: 'ADMIN'
            }
          }
        }
      })
      await prisma.request.update({
        where: { id: req.id },
        data: { groupId: group.id }
      })
      return NextResponse.json({ ...req, groupId: group.id, _group: group })
    }

    return apiSuccess(req)
  } catch (error) {
    console.error('POST /api/requests:', error)
    return apiError("Internal server error", 500)
  }
}
