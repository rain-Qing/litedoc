/**
 * 图片编辑辅助：尺寸缩放与裁剪（纯计算 + 画布裁剪）。
 */

export interface CropInsets {
  /** 从左侧裁掉的百分比 0–100 */
  left: number
  /** 从右侧裁掉的百分比 0–100 */
  right: number
  /** 从顶部裁掉的百分比 0–100 */
  top: number
  /** 从底部裁掉的百分比 0–100 */
  bottom: number
}

export interface CropPixels {
  sx: number
  sy: number
  sw: number
  sh: number
}

export interface ImageSize {
  width: number
  height: number
}

export const IMAGE_MIN_WIDTH = 40
/** 单侧最大裁剪比例，保证剩余区域不小于 10% */
export const CROP_MAX_SIDE = 49
export const CROP_MAX_SUM = 90

/** 单侧可拖到的最大值：不超过 CROP_MAX_SIDE，且与对侧之和不超过 CROP_MAX_SUM */
export function maxCropSide(opposite: number): number {
  const opp = Number.isFinite(opposite) ? Math.max(0, Math.min(CROP_MAX_SIDE, opposite)) : 0
  return Math.max(0, Math.min(CROP_MAX_SIDE, CROP_MAX_SUM - opp))
}

/** 规范化裁剪比例（百分比），非法值按 0 处理，并保证保留区域至少 10% */
export function normalizeCropInsets(input: Partial<CropInsets>): CropInsets {
  const clamp = (v: unknown): number => {
    const n = typeof v === 'number' && Number.isFinite(v) ? v : 0
    return Math.max(0, Math.min(CROP_MAX_SIDE, n))
  }
  let left = clamp(input.left)
  let right = clamp(input.right)
  let top = clamp(input.top)
  let bottom = clamp(input.bottom)
  if (left + right > CROP_MAX_SUM) right = Math.max(0, CROP_MAX_SUM - left)
  if (top + bottom > CROP_MAX_SUM) bottom = Math.max(0, CROP_MAX_SUM - top)
  return { left, right, top, bottom }
}

/** 计算裁剪后的像素矩形（整数且至少 1 像素） */
export function computeCropPixels(width: number, height: number, insets: Partial<CropInsets>): CropPixels {
  const w = Math.max(1, Math.round(width))
  const h = Math.max(1, Math.round(height))
  const n = normalizeCropInsets(insets)
  const sx = Math.max(0, Math.min(w - 1, Math.round((w * n.left) / 100)))
  const sy = Math.max(0, Math.min(h - 1, Math.round((h * n.top) / 100)))
  const sw = Math.max(1, Math.min(w - sx, Math.round((w * (100 - n.left - n.right)) / 100)))
  const sh = Math.max(1, Math.min(h - sy, Math.round((h * (100 - n.top - n.bottom)) / 100)))
  return { sx, sy, sw, sh }
}

/** 拖拽调整宽度：限制在 [minWidth, maxWidth] 内的整数像素 */
export function computeResizedWidth(
  startWidth: number,
  deltaX: number,
  maxWidth: number,
  minWidth = IMAGE_MIN_WIDTH,
): number {
  const max = Math.max(minWidth, Number.isFinite(maxWidth) ? maxWidth : minWidth)
  const base = Number.isFinite(startWidth) && startWidth > 0 ? startWidth : minWidth
  return Math.round(Math.max(minWidth, Math.min(max, base + (Number.isFinite(deltaX) ? deltaX : 0))))
}

/** 裁剪后若原图设置了显示宽度，按裁剪后的宽度比例同步缩放显示宽度 */
export function widthAfterCrop(oldWidth: number | null | undefined, insets: Partial<CropInsets>): number | null {
  if (!oldWidth || !Number.isFinite(oldWidth) || oldWidth <= 0) return null
  const n = normalizeCropInsets(insets)
  const ratio = (100 - n.left - n.right) / 100
  if (ratio >= 1) return Math.round(oldWidth)
  return Math.max(IMAGE_MIN_WIDTH, Math.round(oldWidth * ratio))
}

/** 将 canvas 导出为 Blob（优先 WebP，失败回退 PNG） */
async function canvasBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  const toBlob = (type: string, quality?: number) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), type, quality))
  const webp = await toBlob('image/webp', 0.85)
  if (webp) return webp
  const png = await toBlob('image/png')
  if (png) return png
  throw new Error('canvas.toBlob 返回空')
}

/**
 * 按比例裁剪图片为新的 Blob（WebP，0.85）。
 * 输出长边不超过 maxEdge（与插入压缩上限一致）；GIF/SVG 裁剪后会变成静态图。
 */
export async function cropImageBlob(source: Blob, insets: Partial<CropInsets>, maxEdge = 2048): Promise<Blob> {
  if (typeof document === 'undefined' || typeof createImageBitmap !== 'function') {
    throw new Error('当前环境不支持图片裁剪')
  }
  const bitmap = await createImageBitmap(source)
  try {
    const { width: w0, height: h0 } = bitmap
    if (!w0 || !h0) throw new Error('图片尺寸无效')
    const { sx, sy, sw, sh } = computeCropPixels(w0, h0, insets)
    const scale = Math.min(1, maxEdge / Math.max(sw, sh))
    const dw = Math.max(1, Math.round(sw * scale))
    const dh = Math.max(1, Math.round(sh * scale))
    const canvas = document.createElement('canvas')
    canvas.width = dw
    canvas.height = dh
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('无法创建画布上下文')
    ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, dw, dh)
    return await canvasBlob(canvas)
  } finally {
    if (typeof bitmap.close === 'function') bitmap.close()
  }
}