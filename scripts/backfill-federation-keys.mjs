// Backfill ActivityPub keys for local users created before federation landed
// in registration (missing privateKey/publicKey/federatedUrl). Idempotent:
// only fills missing fields, never overwrites an existing key (that would
// orphan the user's existing federated identity). Remote shadow accounts
// (empty password, federatedUrl on another host) are skipped.
//
// Usage:
//   node --env-file=.env scripts/backfill-federation-keys.mjs --dry-run
//   node --env-file=.env scripts/backfill-federation-keys.mjs
import { PrismaClient } from '@prisma/client'
import { generateKeyPairSync } from 'crypto'

const prisma = new PrismaClient()
const dryRun = process.argv.includes('--dry-run')
const baseUrl = (process.env.NEXTAUTH_URL || 'https://xistrymemz.xyz').replace(/\/+$/, '')

async function main() {
  const users = await prisma.user.findMany({
    where: { OR: [{ privateKey: null }, { publicKey: null }, { federatedUrl: null }] },
    select: { id: true, username: true, password: true, privateKey: true, publicKey: true, federatedUrl: true },
  })

  let updated = 0
  let skippedRemote = 0
  for (const user of users) {
    // Remote shadow accounts have no local password and a federatedUrl we do not own.
    const isRemoteShadow = user.password === '' && !!user.federatedUrl && !user.federatedUrl.startsWith(baseUrl)
    if (isRemoteShadow) { skippedRemote++; continue }

    const handle = user.username || user.id
    const data = {}
    if (!user.privateKey || !user.publicKey) {
      if (dryRun) {
        if (!user.publicKey) data.publicKey = '(generate)'
        if (!user.privateKey) data.privateKey = '(generate)'
      } else {
        const { publicKey, privateKey } = generateKeyPairSync('rsa', {
          modulusLength: 2048,
          publicKeyEncoding: { type: 'spki', format: 'pem' },
          privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
        })
        data.publicKey = publicKey
        if (!user.privateKey) data.privateKey = privateKey
      }
    }
    if (!user.federatedUrl) data.federatedUrl = `${baseUrl}/api/fediverse/actor/${handle}`

    console.log(`${dryRun ? '[dry-run] ' : ''}user ${user.id} (${handle}): ${Object.keys(data).join(', ') || 'no-op'}`)
    if (!dryRun && Object.keys(data).length > 0) {
      await prisma.user.update({ where: { id: user.id }, data })
    }
    if (Object.keys(data).length > 0) updated++
  }
  console.log(JSON.stringify({ scanned: users.length, updated, skippedRemote, dryRun }))
}

main()
  .catch((e) => { console.error('FATAL', e); process.exitCode = 1 })
  .finally(() => prisma.$disconnect())
