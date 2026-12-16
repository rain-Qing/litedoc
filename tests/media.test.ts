import { describe, expect, it } from 'vitest'
import { mediaKindOf } from '../src/core/media'

describe('mediaKindOf', () => {
  it('按 MIME 识别图片/音频/视频', () => {
    expect(mediaKindOf({ type: 'image/png' })).toBe('image')
    expect(mediaKindOf({ type: 'image/webp' })).toBe('image')
    expect(mediaKindOf({ type: 'audio/mpeg' })).toBe('audio')
    expect(mediaKindOf({ type: 'video/mp4' })).toBe('video')
  })

  it('其他类型返回 null', () => {
    expect(mediaKindOf({ type: 'text/plain' })).toBeNull()
    expect(mediaKindOf({ type: '' })).toBeNull()
  })
})