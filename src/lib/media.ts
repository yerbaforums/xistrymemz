'use client'

// Client-side media helpers for uploads. Kept in one place so the upload
// UI (posts, blog, podcast episodes) enforces the same limits and provides
// the same feedback.

export const MAX_VIDEO_DURATION_SEC = Number(process.env.NEXT_PUBLIC_MAX_VIDEO_DURATION_SEC || 15 * 60) // 15 min default
export const MAX_VIDEO_SIZE_MB = 200
export const MAX_AUDIO_SIZE_MB = 150
// Files above this size get best-effort re-encoded in the browser to keep
// storage small and stay under platform request-body limits.
export const VIDEO_COMPRESS_THRESHOLD_MB = 40
export const VIDEO_COMPRESS_BITRATE = 1_200_000 // 1.2 Mbps target
export const AUDIO_COMPRESS_BITRATE = 96_000 // 96 kbps target (plenty for speech)

function maxSecondsFromSize(sizeBytes: number): number {
  // Rough upper bound on duration given target bitrate + overhead (~8%).
  return (sizeBytes * 8) / (VIDEO_COMPRESS_BITRATE * 1.08)
}

/** True when a video should be re-encoded client-side before upload. */
export function shouldCompressVideo(sizeBytes: number): boolean {
  return sizeBytes > VIDEO_COMPRESS_THRESHOLD_MB * 1024 * 1024
}

/** True when the source video is longer than the platform allows. */
export function exceedsMaxDuration(sizeBytes: number): boolean {
  return maxSecondsFromSize(sizeBytes) > MAX_VIDEO_DURATION_SEC
}

export function formatDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return ''
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  const s = Math.floor(sec % 60)
  const mm = String(m).padStart(2, '0')
  const ss = String(s).padStart(2, '0')
  return h > 0 ? `${h}:${mm}:${ss}` : `${m}:${ss}`
}

/** Probe the duration of a media file in the browser. Resolves null on any error. */
export function probeMediaDuration(file: File, kind: 'video' | 'audio'): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file)
    const el = document.createElement(kind)
    el.preload = 'metadata'
    el.muted = true
    const done = (value: number | null) => {
      URL.revokeObjectURL(url)
      resolve(value)
    }
    el.onloadedmetadata = () => done(Number.isFinite(el.duration) ? el.duration : null)
    el.onerror = () => done(null)
    el.onloadeddata = () => { /* metadata is enough */ }
    el.src = url
  })
}

function mimeSupported(candidates: string[]): string | null {
  for (const m of candidates) {
    try {
      if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)) return m
    } catch {
      /* ignore */
    }
  }
  return null
}

/**
 * Best-effort browser re-encode of a video file to a compact webm/mp4 blob
 * using captureStream + MediaRecorder. Resolves the compressed File, or the
 * ORIGINAL file when compression is unsupported/fails (never blocks uploads).
 */
export async function compressVideo(file: File, targetBitrate = VIDEO_COMPRESS_BITRATE): Promise<File> {
  try {
    if (typeof document === 'undefined') return file

    const mime = mimeSupported([
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/mp4;codecs=h264,aac',
    ]) || mimeSupported(['video/webm', 'video/mp4'])
    if (!mime || typeof (document.createElement('video') as HTMLVideoElement & { captureStream?: () => MediaStream }).captureStream === 'undefined') {
      return file
    }

    const url = URL.createObjectURL(file)
    const video = document.createElement('video')
    video.src = url
    video.muted = false
    video.playsInline = true
    video.crossOrigin = 'anonymous'

    const duration = await new Promise<number | null>((resolve) => {
      video.onloadedmetadata = () => resolve(Number.isFinite(video.duration) ? video.duration : null)
      video.onerror = () => resolve(null)
    })
    if (!duration) {
      URL.revokeObjectURL(url)
      return file
    }

    await video.play().then(() => true).catch(() => false).then((played) => {
      if (!played) throw new Error('Autoplay blocked')
    })
    // Seek slightly ahead so a real frame is available for capture, and wait
    // for the seek to land — capturing before this yields black frames.
    video.currentTime = Math.min(video.duration / 2, 1)
    await new Promise<void>((resolve) => {
      const to = setTimeout(resolve, 2000)
      video.onseeked = () => { clearTimeout(to); resolve() }
    })
    if (video.readyState < 2) {
      throw new Error('Video not decodable')
    }

    const stream = (video as HTMLVideoElement & { captureStream?: () => MediaStream }).captureStream?.()
    if (!stream) {
      video.pause()
      URL.revokeObjectURL(url)
      return file
    }

    const options: MediaRecorderOptions = { mimeType: mime, videoBitsPerSecond: targetBitrate }
    const recorder = new MediaRecorder(stream, options)
    const chunks: Blob[] = []
    recorder.ondataavailable = (e) => { if (e.data && e.data.size > 0) chunks.push(e.data) }

    const done = new Promise<Blob>((resolve, reject) => {
      recorder.onstop = () => {
        const blob = new Blob(chunks, { type: mime.split(';')[0] })
        // Sanity floor (~1 KB/s of source duration): a blob smaller than this
        // is almost certainly empty/black frames (e.g. autoplay was blocked),
        // and must never replace the user's original.
        const minBytes = Math.max(10 * 1024, Math.floor(duration) * 1024)
        if (blob.size >= minBytes && blob.size < file.size) resolve(blob)
        else reject(new Error('Compression produced an unusable file'))
      }
      recorder.onerror = () => reject(new Error('Recorder error'))
    })

    recorder.start(1000)
    // Record for the full source duration, then stop.
    await new Promise<void>((resolve) => {
      const started = Date.now()
      const iv = setInterval(() => {
        if (Date.now() - started >= duration * 1000 || recorder.state === 'inactive') {
          clearInterval(iv)
          if (recorder.state !== 'inactive') recorder.stop()
          resolve()
        }
      }, 250)
    })
    const blob = await done

    video.pause()
    URL.revokeObjectURL(url)
    stream.getTracks().forEach((tr) => tr.stop())

    const ext = blob.type.includes('mp4') ? 'mp4' : 'webm'
    return new File([blob], file.name.replace(/\.[^.]+$/, '') + `.${ext}`, { type: blob.type })
  } catch {
    return file
  }
}

/** Best-effort browser audio re-encode (e.g. large WAV/webm sources). */
export async function compressAudio(file: File, targetBitrate = AUDIO_COMPRESS_BITRATE): Promise<File> {
  try {
    if (typeof document === 'undefined' || typeof AudioContext === 'undefined') return file

    const url = URL.createObjectURL(file)
    const audio = document.createElement('audio')
    audio.src = url
    audio.crossOrigin = 'anonymous'

    const decoded = await new Promise<AudioBuffer | null>((resolve) => {
      audio.onloadeddata = async () => {
        try {
          const ctx = new AudioContext()
          const buf = await ctx.decodeAudioData(await file.arrayBuffer())
          ctx.close()
          resolve(buf)
        } catch {
          resolve(null)
        }
      }
      audio.onerror = () => resolve(null)
    })
    if (!decoded) {
      URL.revokeObjectURL(url)
      return file
    }

    const mrMime = mimeSupported(['audio/mp4', 'audio/webm', 'audio/ogg'])
    if (!mrMime) {
      URL.revokeObjectURL(url)
      return file
    }
    // Skip when re-encoding couldn't shrink the file, and bail on huge
    // buffers before wiring the recorder (decode of a long episode can
    // otherwise OOM the tab — decodeAudioData failure is not catchable).
    const pcmBytes = decoded.length * decoded.numberOfChannels * 4
    if (pcmBytes > 500 * 1024 * 1024) {
      URL.revokeObjectURL(url)
      return file
    }
    if ((decoded.duration * targetBitrate) / 8 >= file.size * 0.95) {
      URL.revokeObjectURL(url)
      return file
    }
    const ctx = new AudioContext()
    const dest = ctx.createMediaStreamDestination()
    const source = ctx.createBufferSource()
    source.buffer = decoded
    source.connect(dest)
    // A light high-pass to reduce rumble keeps speech crisp at low bitrates.
    const filter = ctx.createBiquadFilter()
    filter.type = 'highpass'
    filter.frequency.value = 60
    source.connect(filter)
    filter.connect(dest)

    const recorder = new MediaRecorder(dest.stream, { mimeType: mrMime, audioBitsPerSecond: targetBitrate })
    const chunks: Blob[] = []
    recorder.ondataavailable = (e) => { if (e.data && e.data.size > 0) chunks.push(e.data) }
    const done = new Promise<Blob>((resolve, reject) => {
      recorder.onstop = () => {
        const blob = new Blob(chunks, { type: mrMime.split(';')[0] })
        if (blob.size > 0 && blob.size < file.size) resolve(blob)
        else reject(new Error('Compression did not shrink the file'))
      }
      recorder.onerror = () => reject(new Error('Recorder error'))
    })

    source.start()
    recorder.start(1000)
    await new Promise<void>((resolve) => {
      const started = Date.now()
      const iv = setInterval(() => {
        if (Date.now() - started >= decoded.duration * 1000 || recorder.state === 'inactive') {
          clearInterval(iv)
          if (recorder.state !== 'inactive') recorder.stop()
          resolve()
        }
      }, 250)
    })
    const blob = await done

    URL.revokeObjectURL(url)
    dest.stream.getTracks().forEach((tr) => tr.stop())
    source.disconnect()

    const ext = blob.type.includes('mp4') ? 'm4a' : blob.type.includes('ogg') ? 'ogg' : 'webm'
    return new File([blob], file.name.replace(/\.[^.]+$/, '') + `.${ext}`, { type: blob.type })
  } catch {
    return file
  }
}
/** Client-side photo shrink: downscale to fit 1600px, output WebP (JPEG fallback). */
export const IMAGE_SHRINK_MAX_DIM = 1600
export const IMAGE_SHRINK_QUALITY = 0.75
/**
 * Safe ceiling for a single upload request body. Vercel rejects bodies over
 * ~4.5MB before the route runs (often as a non-JSON 413), so anything headed
 * to /api/upload must be compressed under ~4MB first — multipart overhead
 * included. Files that cannot get under this get a specific client message
 * instead of a generic failure.
 */
export const UPLOAD_SAFE_MAX_BYTES = 4 * 1024 * 1024
const UPLOAD_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif'])

export class UploadError extends Error {
  status?: number
  constructor(message: string, status?: number) {
    super(message)
    this.name = 'UploadError'
    this.status = status
  }
}

function formatMB(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`
}

/**
 * Shrink an image for upload and enforce the effective size limit locally,
 * so oversized/unsupported phone photos fail with a specific reason instead
 * of a platform 413. Throws UploadError with a user-ready message.
 */
export async function prepareImageForUpload(
  file: File,
  maxBytes: number = UPLOAD_SAFE_MAX_BYTES,
): Promise<File> {
  const processed = await shrinkImage(file)
  const type = (processed.type || '').toLowerCase()
  if (type.startsWith('image/') && !UPLOAD_IMAGE_TYPES.has(type)) {
    throw new UploadError(
      `"${file.name}" is ${type.replace('image/', '').toUpperCase()}${type === 'image/heic' || type === 'image/heif' ? ' (iPhone format)' : ''}, which can't be uploaded here. Please use JPEG, PNG, WebP, or GIF.`,
      415,
    )
  }
  if (processed.size > maxBytes) {
    throw new UploadError(
      `"${file.name}" is still ${formatMB(processed.size)} after compression (max about ${formatMB(maxBytes)}). Try a smaller or cropped photo.`,
      413,
    )
  }
  return processed
}

export interface UploadedMedia {
  url: string
  mimeType?: string
  size?: number
}

interface UploadResponseBody {
  uploads?: Array<{ url?: string; mimeType?: string; size?: number }>
  url?: string
  error?: string
}

/**
 * POST files to /api/upload and map every failure mode (offline, session,
 * quota, platform 413, validation, storage outage) to one user-ready
 * UploadError message. All upload surfaces should go through here.
 */
export async function uploadMediaFiles(files: File[]): Promise<UploadedMedia[]> {
  if (files.length === 0) throw new UploadError('No file selected.')
  const formData = new FormData()
  for (const file of files) formData.append('file', file, file.name)

  let res: Response
  try {
    res = await fetch('/api/upload', { method: 'POST', body: formData })
  } catch {
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false
    throw new UploadError(
      offline
        ? 'You appear to be offline. Reconnect and try uploading again.'
        : 'Network error while uploading. Check your connection and try again.',
    )
  }

  const data = (await res.json().catch(() => null)) as UploadResponseBody | null
  if (!res.ok) {
    const serverMsg = data?.error
    if (res.status === 401) throw new UploadError('Your session expired. Please sign in again.', 401)
    if (res.status === 413) {
      throw new UploadError(serverMsg || 'That file is too large to upload (max about 4MB). Try a smaller or cropped file.', 413)
    }
    if (res.status === 429) throw new UploadError(serverMsg || 'Upload limit reached. Please wait and try again.', 429)
    if (res.status === 400 || res.status === 415) {
      throw new UploadError(serverMsg || 'That file type is not supported. Please use JPEG, PNG, WebP, GIF, MP4, WebM, or MP3/M4A audio.', res.status)
    }
    if (res.status === 503) throw new UploadError(serverMsg || 'Image storage is temporarily unavailable. Please try again later.', 503)
    throw new UploadError(serverMsg || 'Upload service is temporarily unavailable. Please try again later.', res.status)
  }

  const uploads = (data?.uploads ?? [])
    .filter((u) => typeof u?.url === 'string' && u.url.length > 0)
    .map((u) => ({ url: u.url as string, mimeType: u.mimeType, size: u.size }))
  if (uploads.length > 0) return uploads
  if (data?.url) return [{ url: data.url }]
  throw new UploadError('The upload returned no file. Please try again.', res.status)
}

export async function shrinkImage(
  file: File,
  maxDim = IMAGE_SHRINK_MAX_DIM,
  quality = IMAGE_SHRINK_QUALITY,
): Promise<File> {
  try {
    if (typeof document === 'undefined' || typeof createImageBitmap === 'undefined') return file
    // Keep GIFs intact (resizing would kill animation); server compresses them.
    if (file.type === 'image/gif') return file
    if (!file.type.startsWith('image/')) return file

    const bitmap = await createImageBitmap(file)
    const { width, height } = bitmap
    if (!width || !height) {
      bitmap.close()
      return file
    }
    const scale = Math.min(1, maxDim / Math.max(width, height))
    // Already small enough and already efficient — skip re-encode. Files over
    // the safe upload ceiling still get re-encoded (dimensions unchanged but
    // quality-75 output) so a high-bitrate JPEG can get under the limit.
    if (scale >= 1 && file.size <= UPLOAD_SAFE_MAX_BYTES && (file.type === 'image/webp' || file.type === 'image/jpeg')) {
      bitmap.close()
      return file
    }

    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(width * scale))
    canvas.height = Math.max(1, Math.round(height * scale))
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      bitmap.close()
      return file
    }
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()

    const webpOk = canvas.toDataURL('image/webp').startsWith('data:image/webp')
    const outType = webpOk ? 'image/webp' : 'image/jpeg'
    const blob: Blob | null = await new Promise((resolve) =>
      canvas.toBlob(resolve, outType, quality),
    )
    if (!blob || blob.size >= file.size) return file
    const ext = outType === 'image/webp' ? 'webp' : 'jpg'
    return new File([blob], file.name.replace(/\.[^.]+$/, '') + `.${ext}`, { type: outType })
  } catch {
    return file
  }
}
