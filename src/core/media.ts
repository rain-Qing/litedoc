/** 媒体插入管线：识别类型、图片压缩、视频首帧封面 */

export type MediaKind = 'image' | 'audio' | 'video'

export function mediaKindOf(file: { type: string }): MediaKind | null {
  const t = file.type || ''
  if (t.startsWith('image/')) return 'image'
  if (t.startsWith('audio/')) return 'audio'
  if (t.startsWith('video/')) return 'video'
  return null
}

export const IMAGE_MAX_EDGE = 2048
export const IMAGE_WEBP_QUALITY = 0.85
export const POSTER_MAX_WIDTH = 640
export const VIDEO_POSTER_TIMEOUT = 8000

export interface PreparedImage {
  blob: Blob
  /** 压缩后的宽高；未压缩（GIF/SVG/解码失败）时为 0 */
  width: number
  height: number
}

export interface CanvasLike {
  toBlob(cb: (blob: Blob | null) => void, type?: string, quality?: number): void
}

export function canvasToBlob(canvas: CanvasLike, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), type, quality))
}

/**
 * 图片压缩：长边不超过 IMAGE_MAX_EDGE，转 WebP（质量 0.85）。
 * GIF（动图）、SVG（矢量）保留原字节；压缩结果反而更大或解码失败也保留原图。
 */
export async function prepareImage(file: Blob): Promise<PreparedImage> {
  if (file.type === 'image/gif' || file.type === 'image/svg+xml') {
    return { blob: file, width: 0, height: 0 }
  }
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    return { blob: file, width: 0, height: 0 }
  }
  const w0 = bitmap.width
  const h0 = bitmap.height
  try {
    if (!w0 || !h0) return { blob: file, width: 0, height: 0 }
    const scale = Math.min(1, IMAGE_MAX_EDGE / Math.max(w0, h0))
    const w = Math.max(1, Math.round(w0 * scale))
    const h = Math.max(1, Math.round(h0 * scale))
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    if (!ctx) return { blob: file, width: w0, height: h0 }
    ctx.drawImage(bitmap, 0, 0, w, h)
    const blob = await canvasToBlob(canvas, 'image/webp', IMAGE_WEBP_QUALITY)
    if (!blob || blob.size >= file.size) return { blob: file, width: w0, height: h0 }
    return { blob, width: w, height: h }
  } finally {
    if (typeof bitmap.close === 'function') bitmap.close()
  }
}

function waitForVideoEvent(el: HTMLVideoElement, event: 'loadeddata' | 'seeked', timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup()
      event === 'loadeddata' ? reject(new Error('video load timeout')) : resolve()
    }, timeoutMs)
    const onOk = () => {
      cleanup()
      resolve()
    }
    const onErr = () => {
      cleanup()
      reject(new Error('video load error'))
    }
    const cleanup = () => {
      clearTimeout(timer)
      el.removeEventListener(event, onOk)
      el.removeEventListener('error', onErr)
    }
    el.addEventListener(event, onOk)
    el.addEventListener('error', onErr)
  })
}

/** 截取视频约 0.1s 处的画面作为封面（WebP，失败退回 JPEG）；失败返回 null，不阻塞插入 */
export async function makeVideoPoster(file: Blob, maxWidth = POSTER_MAX_WIDTH): Promise<Blob | null> {
  if (typeof document === 'undefined' || typeof URL.createObjectURL !== 'function') return null
  const url = URL.createObjectURL(file)
  const video = document.createElement('video')
  video.muted = true
  video.playsInline = true
  video.preload = 'auto'
  try {
    video.src = url
    await waitForVideoEvent(video, 'loadeddata', VIDEO_POSTER_TIMEOUT)
    const seekTo = video.duration > 0 ? Math.min(0.1, video.duration / 3) : 0.1
    if (seekTo > 0) {
      const seeked = waitForVideoEvent(video, 'seeked', 1500)
      try {
        video.currentTime = seekTo
      } catch {
        /* 无法 seek 时直接用当前帧 */
      }
      await seeked
    }
    const vw = video.videoWidth
    const vh = video.videoHeight
    if (!vw || !vh) return null
    const scale = Math.min(1, maxWidth / vw)
    const w = Math.max(1, Math.round(vw * scale))
    const h = Math.max(1, Math.round(vh * scale))
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    ctx.drawImage(video, 0, 0, w, h)
    return (await canvasToBlob(canvas, 'image/webp', 0.8)) ?? (await canvasToBlob(canvas, 'image/jpeg', 0.8))
  } catch {
    return null
  } finally {
    URL.revokeObjectURL(url)
    video.removeAttribute('src')
    video.load()
  }
}