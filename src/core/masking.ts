/**
 * 图片打码：把框选区域（归一化坐标 0~1）烘焙进像素（马赛克），原图字节被替换。
 */

export interface NormalizedRect {
  x: number
  y: number
  w: number
  h: number
}

export interface PixelRect {
  x: number
  y: number
  w: number
  h: number
}

const MIN_BOX_PX = 3
export const MOSAIC_BLOCK_SIZE = 12

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v))
}

/** 把画布上的起止点（相对图片显示区域的像素）归一化为 0~1 矩形；过小返回 null */
export function normalizeRect(x1: number, y1: number, x2: number, y2: number, boxW: number, boxH: number): NormalizedRect | null {
  if (!(boxW > 0) || !(boxH > 0)) return null
  const left = Math.max(0, Math.min(x1, x2))
  const right = Math.min(boxW, Math.max(x1, x2))
  const top = Math.max(0, Math.min(y1, y2))
  const bottom = Math.min(boxH, Math.max(y1, y2))
  if (right - left < MIN_BOX_PX || bottom - top < MIN_BOX_PX) return null
  return {
    x: clamp01(left / boxW),
    y: clamp01(top / boxH),
    w: clamp01((right - left) / boxW),
    h: clamp01((bottom - top) / boxH),
  }
}

/** 把归一化矩形换算成原图像素矩形（裁剪到图像边界内） */
export function toPixelRects(rects: NormalizedRect[], width: number, height: number): PixelRect[] {
  const out: PixelRect[] = []
  for (const r of rects) {
    const x = Math.max(0, Math.min(width - 1, Math.round(clamp01(r.x) * width)))
    const y = Math.max(0, Math.min(height - 1, Math.round(clamp01(r.y) * height)))
    const w = Math.max(1, Math.min(width - x, Math.round(r.w * width)))
    const h = Math.max(1, Math.min(height - y, Math.round(r.h * height)))
    out.push({ x, y, w, h })
  }
  return out
}

/**
 * 在原图副本上对每个矩形区域做马赛克（缩小再最近邻放大），返回新的 WebP Blob。
 * 不可逆：新资源与旧资源内容哈希不同，导出文件只包含打码后的图片字节。
 */
export async function bakeMosaic(
  source: Blob,
  rects: NormalizedRect[],
  blockSize: number = MOSAIC_BLOCK_SIZE,
): Promise<Blob> {
  const bitmap = await createImageBitmap(source)
  const width = bitmap.width
  const height = bitmap.height
  try {
    if (!width || !height) throw new Error('图片尺寸无效')
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('无法创建画布')
    ctx.drawImage(bitmap, 0, 0, width, height)
    const size = Math.max(2, Math.round(blockSize))
    for (const r of toPixelRects(rects, width, height)) {
      const sw = Math.max(1, Math.round(r.w / size))
      const sh = Math.max(1, Math.round(r.h / size))
      const tmp = document.createElement('canvas')
      tmp.width = sw
      tmp.height = sh
      const tctx = tmp.getContext('2d')
      if (!tctx) continue
      tctx.drawImage(canvas, r.x, r.y, r.w, r.h, 0, 0, sw, sh)
      ctx.imageSmoothingEnabled = false
      ctx.drawImage(tmp, 0, 0, sw, sh, r.x, r.y, r.w, r.h)
    }
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), 'image/webp', 0.9))
    if (!blob) throw new Error('图片导出失败')
    return blob
  } finally {
    if (typeof bitmap.close === 'function') bitmap.close()
  }
}