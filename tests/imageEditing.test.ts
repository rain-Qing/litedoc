import { describe, expect, it } from 'vitest'
import { generateHTML, generateJSON } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { DocImage } from '../src/core/extensions/image'
import {
  computeCropPixels,
  computeResizedWidth,
  maxCropSide,
  normalizeCropInsets,
  widthAfterCrop,
} from '../src/core/imageCrop'

describe('图片缩放与裁剪辅助', () => {
  it('拖动宽度限制在最小/最大值内并取整', () => {
    expect(computeResizedWidth(300, 120, 800)).toBe(420)
    expect(computeResizedWidth(300, -290, 800)).toBe(40)
    expect(computeResizedWidth(300, 900, 800)).toBe(800)
    expect(computeResizedWidth(300, 12.6, 800)).toBe(313)
  })

  it('单侧裁剪上限随对侧变化，且保留至少 10% 区域', () => {
    expect(maxCropSide(0)).toBe(49)
    expect(maxCropSide(45)).toBe(45)
    expect(maxCropSide(60)).toBe(41)
    expect(maxCropSide(-5)).toBe(49)
  })

  it('规范化裁剪比例：夹紧范围并保证保留区域', () => {
    expect(normalizeCropInsets({ left: -10, right: 120, top: 20, bottom: 30 })).toEqual({
      left: 0,
      right: 49,
      top: 20,
      bottom: 30,
    })
    expect(normalizeCropInsets({ left: 60, right: 60, top: 40, bottom: 60 })).toEqual({
      left: 49,
      right: 41,
      top: 40,
      bottom: 49,
    })
    expect(normalizeCropInsets({})).toEqual({ left: 0, right: 0, top: 0, bottom: 0 })
  })

  it('计算裁剪像素矩形', () => {
    expect(computeCropPixels(1000, 800, { left: 10, right: 20, top: 25, bottom: 5 })).toEqual({
      sx: 100,
      sy: 200,
      sw: 700,
      sh: 560,
    })
    expect(computeCropPixels(100, 100, {})).toEqual({ sx: 0, sy: 0, sw: 100, sh: 100 })
    const tiny = computeCropPixels(2, 2, { left: 49, right: 49, top: 49, bottom: 49 })
    expect(tiny.sw).toBeGreaterThanOrEqual(1)
    expect(tiny.sh).toBeGreaterThanOrEqual(1)
  })

  it('裁剪后同步显示宽度，未设置宽度时保持自动', () => {
    expect(widthAfterCrop(null, { left: 20, right: 20 })).toBeNull()
    expect(widthAfterCrop(600, { left: 25, right: 25 })).toBe(300)
    expect(widthAfterCrop(600, {})).toBe(600)
    expect(widthAfterCrop(100, { left: 49, right: 41 })).toBe(40)
  })

  it('DocImage 保留 width 属性', () => {
    const ext = [StarterKit, DocImage]
    const json = generateJSON('<p><img src="blob:x" width="320" alt="图"></p>', ext)
    const out = generateHTML(json, ext)
    expect(out).toContain('width="320"')
    expect(out).toContain('src="blob:x"')
  })
})