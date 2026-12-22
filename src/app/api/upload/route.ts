import { apiError, NextResponse } from '@/lib/api-helpers'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { writeFile, mkdir } from 'fs/promises'
import { join } from 'path'
import { existsSync } from 'fs'
import { randomUUID } from 'crypto'
import { uploadToIPFS } from '@/lib/ipfs'
import { prisma } from '@/lib/prisma'
import sharp from 'sharp'

const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif']
const ALLOWED_VIDEO_TYPES = ['video/mp4', 'video/webm']
const ALLOWED_AUDIO_TYPES = ['audio/mpeg', 'audio/mp4', 'audio/webm', 'audio/ogg', 'audio/wav']
const ALLOWED_TYPES = [...ALLOWED_IMAGE_TYPES, ...ALLOWED_VIDEO_TYPES, ...ALLOWED_AUDIO_TYPES]

const IMAGE_MAX_SIZE = 20 * 1024 * 1024
const VIDEO_MAX_SIZE = 200 * 1024 * 1024
const AUDIO_MAX_SIZE = 150 * 1024 * 1024
const COMPRESS_QUALITY = 80
const MAX_DIMENSION = 1920
// Free-tier stewardship (Pinata free = 500 files account-wide).
export const MAX_IMAGES_PER_USER = 60

const DANGEROUS_EXTENSIONS = [
  'php', 'phtml', 'php3', 'php4', 'php5', 'phar',
  'exe', 'msi', 'bat', 'cmd', 'sh', 'bash',
  'js', 'mjs', 'jsp', 'jspx',
  'html', 'htm', 'xhtml',
  'svg', 'xml',
  'sql', 'db', 'mdb',
  'cgi', 'pl', 'py', 'rb',
  ' htaccess', 'htpasswd'
]

const MAGIC_BYTES: Record<string, number[]> = {
  'image/jpeg': [0xFF, 0xD8, 0xFF],
  'image/png': [0x89, 0x50, 0x4E, 0x47],
  'image/webp': [0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50],
  'image/gif': [0x47, 0x49, 0x46, 0x38],
  'video/mp4': [0x00, 0x00, 0x00],
  'video/webm': [0x1A, 0x45, 0xDF, 0xA3],
  'audio/mpeg': [0x49, 0x44, 0x33],
  'audio/mp4': [0x00, 0x00, 0x00],
  'audio/ogg': [0x4F, 0x67, 0x67, 0x53],
  'audio/wav': [0x52, 0x49, 0x46, 0x46],
}

const TYPE_EXTENSIONS = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a',
  'audio/ogg': 'ogg',
  'audio/wav': 'wav',
} as const

/** Validation/storage failures carry the HTTP status the client maps to a friendly message. */
class UploadError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.name = 'UploadError'
    this.status = status
  }
}

function isValidMimeType(mimeType: string): mimeType is typeof ALLOWED_TYPES[number] {
  return ALLOWED_TYPES.includes(mimeType as typeof ALLOWED_TYPES[number])
}

function isDangerousExtension(ext: string): boolean {
  return DANGEROUS_EXTENSIONS.includes(ext.toLowerCase())
}

function validateMagicBytes(buffer: Buffer, mimeType: string): boolean {
  // Raw MPEG frames start with an 11-bit sync (0xFF Ex), not an ID3 tag —
  // accept both so tagless MP3s (common from encoders) pass.
  if (mimeType === 'audio/mpeg') {
    if (buffer.length < 2) return false
    const isId3 = buffer[0] === 0x49 && buffer[1] === 0x44 && buffer[2] === 0x33
    const isFrameSync = buffer[0] === 0xFF && (buffer[1] & 0xE0) === 0xE0
    return isId3 || isFrameSync
  }
  const magic = MAGIC_BYTES[mimeType]
  if (!magic) return false
  return magic.every((byte, i) => buffer[i] === byte)
}

function getMaxSize(mimeType: string): number {
  if (ALLOWED_VIDEO_TYPES.includes(mimeType)) return VIDEO_MAX_SIZE
  if (ALLOWED_AUDIO_TYPES.includes(mimeType)) return AUDIO_MAX_SIZE
  return IMAGE_MAX_SIZE
}

async function compressImage(buffer: Buffer, mimeType: string): Promise<Buffer> {
  if (mimeType === 'image/gif') return buffer
  try {
    let img = sharp(buffer).rotate()
    const metadata = await img.metadata()
    if (metadata.width && metadata.width > MAX_DIMENSION) {
      img = img.resize(MAX_DIMENSION, undefined, { fit: 'inside', withoutEnlargement: true })
    }
    if (metadata.height && metadata.height > MAX_DIMENSION) {
      img = img.resize(undefined, MAX_DIMENSION, { fit: 'inside', withoutEnlargement: true })
    }
    if (mimeType === 'image/jpeg') return img.jpeg({ quality: COMPRESS_QUALITY, mozjpeg: true }).toBuffer()
    if (mimeType === 'image/png') return img.png({ quality: COMPRESS_QUALITY, compressionLevel: 9 }).toBuffer()
    if (mimeType === 'image/webp') return img.webp({ quality: COMPRESS_QUALITY }).toBuffer()
    return buffer
  } catch {
    return buffer
  }
}

export async function POST(request: Request) {
  const session = await getServerSession(authOptions)
  
  if (!session?.user?.id) {
    return apiError("Unauthorized", 401)
  }

  try {
    const formData = await request.formData()
    const files = formData.getAll('file') as File[]
    const file = formData.get('file') as File | null

    if (!file && files.length === 0) {
      return apiError("No file provided", 400)
    }

    const toUpload = files.length > 0 ? files : (file ? [file] : [])

    // Per-user image quota: images are the only uploads enabled by default.
    const incomingImages = toUpload.filter((f) => (f.type || '').toLowerCase().startsWith('image/')).length
    if (incomingImages > 0) {
      const used = await prisma.file.count({
        where: { userId: session.user.id, mimeType: { startsWith: 'image/' } },
      })
      if (used + incomingImages > MAX_IMAGES_PER_USER) {
        return apiError(`Image upload limit reached (${MAX_IMAGES_PER_USER} per user on the free tier)`, 429)
      }
    }

    const uploads = await Promise.all(toUpload.map(async (f) => {
      const mimeType = f.type.toLowerCase()
      const ext = f.name.split('.').pop()?.toLowerCase() || ''

      if (!isValidMimeType(mimeType)) {
        throw new UploadError(
          `Unsupported file type${mimeType ? `: ${mimeType}` : ''}. Please use JPEG, PNG, WebP, GIF, MP4, WebM, or MP3/M4A audio.`,
          415,
        )
      }

      if (isDangerousExtension(ext)) {
        throw new UploadError('That file type is not allowed.', 400)
      }

      const bytes = await f.arrayBuffer()
      const buffer = Buffer.from(bytes)
      const fileSize = buffer.length
      const maxSize = getMaxSize(mimeType)

      if (fileSize > maxSize) {
        throw new UploadError(`That file is too large (max ${maxSize / (1024 * 1024)}MB).`, 413)
      }

      if (!validateMagicBytes(buffer, mimeType)) {
        throw new UploadError('That file looks corrupted or is not a real media file.', 400)
      }

      const compressed = await compressImage(buffer, mimeType)

      const safeFilename = `${randomUUID()}.${TYPE_EXTENSIONS[mimeType as keyof typeof TYPE_EXTENSIONS]}`

      // Upload to IPFS synchronously (critical for Vercel — no persistent FS)
      let url: string
      try {
        const ipfs = await uploadToIPFS(compressed, safeFilename)
        url = ipfs.gatewayUrl
        await prisma.file.create({
          data: {
            cid: ipfs.cid,
            fileName: safeFilename,
            mimeType,
            size: fileSize,
            gatewayUrl: ipfs.gatewayUrl,
            userId: session.user.id,
            modelName: 'Upload',
            modelId: safeFilename
          }
        }).catch(() => {})
      } catch (ipfsErr) {
        console.warn('IPFS upload failed, trying fallbacks:', ipfsErr instanceof Error ? ipfsErr.message : ipfsErr)
        if (mimeType.startsWith('image/') && compressed.length <= 1500000) {
          // Resilient fallback when pinning is unavailable (missing/invalid
          // Pinata credentials, no local node): the already-compressed image
          // travels as a data URI in the stored URL field. IpfsImage passes
          // non-IPFS URLs through untouched, so every render path works.
          // Only reachable while IPFS is broken; normal path resumes when
          // credentials are configured.
          url = `data:${mimeType};base64,${compressed.toString('base64')}`
        } else if (!process.env.VERCEL) {
          // Local dev fallback: writable filesystem.
          const uploadDir = join(process.cwd(), 'public', 'uploads', session.user.id)
          if (!existsSync(uploadDir)) {
            await mkdir(uploadDir, { recursive: true })
          }
          const filepath = join(uploadDir, safeFilename)
          await writeFile(filepath, compressed)
          url = `/uploads/${session.user.id}/${safeFilename}`
        } else {
          throw new UploadError('Image storage is temporarily unavailable. Please try again later.', 503)
        }
      }

      return { url, mimeType, size: fileSize }
    }))

    return NextResponse.json({ uploads, url: uploads[0].url })
  } catch (error) {
    console.error('Upload error:', error)
    if (error instanceof UploadError) {
      return NextResponse.json({ error: error.message }, { status: error.status })
    }
    return NextResponse.json({ error: 'Upload failed. Please try again.' }, { status: 500 })
  }
}
