import { prisma } from '@/lib/prisma'

/** Canonical form for stored/compared emails. Login must never depend on case. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase()
}

/** Find a user by email regardless of stored casing (legacy mixed-case rows included). */
export async function findUserByEmail(email: string) {
  return prisma.user.findFirst({
    where: { email: { equals: normalizeEmail(email), mode: 'insensitive' } },
  })
}
