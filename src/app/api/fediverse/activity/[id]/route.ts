import { apiError, NextResponse } from '@/lib/api-helpers'
import { buildForumNote } from '@/lib/fediverse-content'

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const built = await buildForumNote(id)
  if (!built) return apiError('Not found', 404)
  return NextResponse.json(built.activity, {
    headers: { 'Content-Type': 'application/activity+json; charset=utf-8' },
  })
}
