// Lowercase stored user emails (login is now case-insensitive, so this is
// cleanup, not a migration requirement). Safe order:
//   1. --dry-run: reports mixed-case rows and any case-insensitive collisions
//      (two accounts differing only by case) — collisions abort the run.
//   2. Real run: updates each mixed-case email to lowercase.
// Usage: node --env-file=.env scripts/backfill-lowercase-emails.mjs [--dry-run]
import { PrismaClient } from '@prisma/client'

const prisma = new PrismaClient()
const dryRun = process.argv.includes('--dry-run')

async function main() {
  const users = await prisma.user.findMany({ select: { id: true, email: true } })
  const byLower = new Map()
  for (const u of users) {
    const key = u.email.trim().toLowerCase()
    const list = byLower.get(key) || []
    list.push(u)
    byLower.set(key, list)
  }
  const collisions = [...byLower.entries()].filter(([, list]) => list.length > 1)
  const mixed = users.filter((u) => u.email !== u.email.trim().toLowerCase())

  console.log(`scanned=${users.length} mixedCase=${mixed.length} collisions=${collisions.length} dryRun=${dryRun}`)
  for (const [key, list] of collisions) {
    console.log(`COLLISION ${key}: ${list.map((u) => `${u.id}=${u.email}`).join(' | ')}`)
  }
  if (collisions.length > 0) {
    console.log('Aborting: resolve collisions manually first (accounts differ only by email case).')
    process.exitCode = 1
    return
  }
  for (const u of mixed) {
    const to = u.email.trim().toLowerCase()
    console.log(`${dryRun ? '[dry-run] ' : ''}${u.id}: ${u.email} -> ${to}`)
    if (!dryRun) await prisma.user.update({ where: { id: u.id }, data: { email: to } })
  }
  console.log(JSON.stringify({ updated: dryRun ? 0 : mixed.length, wouldUpdate: mixed.length, collisions: 0, dryRun }))
}

main()
  .catch((e) => { console.error('FATAL', e); process.exitCode = 1 })
  .finally(() => prisma.$disconnect())
