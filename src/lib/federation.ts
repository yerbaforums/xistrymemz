import { generateKeyPairSync, createHash, createSign, createVerify } from 'crypto'

export function generateActorKeys() {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
  })
  return { publicKey, privateKey }
}

export function getBaseUrl() {
  return process.env.NEXTAUTH_URL || 'https://xistrymemz.xyz'
}

export function actorUrl(username: string) {
  return `${getBaseUrl()}/api/fediverse/actor/${username}`
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export interface HttpSignatureParams {
  keyId: string
  algorithm: string
  headers: string[]
  signature: string
}

export function parseHttpSignature(header: string | null): HttpSignatureParams | null {
  if (!header) return null
  const params: Record<string, string> = {}
  for (const part of header.split(',')) {
    const eq = part.indexOf('=')
    if (eq === -1) continue
    const key = part.slice(0, eq).trim()
    const value = part.slice(eq + 1).trim().replace(/^"|"$/g, '')
    params[key] = value
  }
  if (!params.keyId || !params.signature || !params.headers) return null
  return {
    keyId: params.keyId,
    algorithm: params.algorithm || 'rsa-sha256',
    headers: params.headers.split(/\s+/).filter(Boolean).map((h) => h.toLowerCase()),
    signature: params.signature,
  }
}

export async function fetchActorDocument(url: string): Promise<Record<string, unknown> | null> {
  try {
    const res = await fetch(url, {
      headers: { Accept: 'application/activity+json' },
      signal: AbortSignal.timeout(10000),
    })
    if (!res.ok) return null
    return (await res.json()) as Record<string, unknown>
  } catch {
    return null
  }
}

/**
 * Verify an inbound ActivityPub HTTP signature (draft-cavage style, as sent
 * by Mastodon). `resolvePublicKeyPem` maps an actor URL to its PEM public key
 * (local DB, cached FederatedIdentity, or a fresh actor fetch in the caller).
 * Returns the verified signer actor URL on success.
 */
export async function verifyHttpSignature(
  request: Request,
  rawBody: string,
  resolvePublicKeyPem: (actorUrl: string) => Promise<string | null>,
  expectedActor?: string,
): Promise<{ ok: true; keyId: string; actorUrl: string } | { ok: false; reason: string }> {
  const sig = parseHttpSignature(request.headers.get('signature'))
  if (!sig) return { ok: false, reason: 'missing-signature' }
  if (!['rsa-sha256', 'hs2019'].includes(sig.algorithm)) {
    return { ok: false, reason: `unsupported-algorithm:${sig.algorithm}` }
  }
  const keyIdActor = sig.keyId.split('#')[0]
  if (!keyIdActor) return { ok: false, reason: 'bad-keyid' }
  if (expectedActor && keyIdActor !== expectedActor) {
    return { ok: false, reason: 'signer-actor-mismatch' }
  }

  const url = new URL(request.url)
  const lines: string[] = []
  for (const headerName of sig.headers) {
    if (headerName === '(request-target)') {
      lines.push(`(request-target): ${request.method.toLowerCase()} ${url.pathname}${url.search}`)
    } else if (headerName === 'host') {
      lines.push(`host: ${request.headers.get('host') || url.host}`)
    } else if (headerName === 'date') {
      const date = request.headers.get('date')
      if (!date) return { ok: false, reason: 'missing-date' }
      const skewMs = Math.abs(Date.now() - Date.parse(date))
      if (Number.isNaN(skewMs) || skewMs > 5 * 60 * 1000) return { ok: false, reason: 'stale-date' }
      lines.push(`date: ${date}`)
    } else if (headerName === 'digest') {
      const digest = request.headers.get('digest')
      if (!digest) return { ok: false, reason: 'missing-digest' }
      const expected = `SHA-256=${createHash('sha256').update(rawBody).digest('base64')}`
      if (digest !== expected) return { ok: false, reason: 'digest-mismatch' }
      lines.push(`digest: ${digest}`)
    } else {
      const value = request.headers.get(headerName)
      if (value === null) return { ok: false, reason: `missing-header:${headerName}` }
      lines.push(`${headerName}: ${value}`)
    }
  }

  const publicKeyPem = await resolvePublicKeyPem(keyIdActor)
  if (!publicKeyPem) return { ok: false, reason: 'unknown-signer' }

  try {
    const verifier = createVerify('rsa-sha256')
    verifier.update(lines.join('\n'))
    if (!verifier.verify(publicKeyPem, sig.signature, 'base64')) {
      return { ok: false, reason: 'bad-signature' }
    }
  } catch {
    return { ok: false, reason: 'verify-error' }
  }
  return { ok: true, keyId: sig.keyId, actorUrl: keyIdActor }
}

export async function deliverToInbox(
  inboxUrl: string,
  activity: Record<string, unknown>,
  privateKeyPem: string,
  keyId: string
): Promise<boolean> {
  const body = JSON.stringify(activity)
  const digest = createHash('sha256').update(body).digest('base64')
  const date = new Date().toUTCString()
  const url = new URL(inboxUrl)
  const signTarget = `(request-target): post ${url.pathname}`
  const signString = `${signTarget}\nhost: ${url.host}\ndate: ${date}\ndigest: SHA-256=${digest}`
  const signer = createSign('rsa-sha256')
  signer.update(signString)
  const signature = signer.sign(privateKeyPem, 'base64')

  const sigHeader = `keyId="${keyId}",algorithm="rsa-sha256",headers="(request-target) host date digest",signature="${signature}"`

  try {
    const res = await fetch(inboxUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/activity+json',
        'Date': date,
        'Digest': `SHA-256=${digest}`,
        'Signature': sigHeader,
        'User-Agent': 'XistrYmemZ/0.7.0 (Fediverse)'
      },
      body
    })
    return res.ok
  } catch {
    return false
  }
}
