import { describe, expect, it } from 'vitest'
import { generateJSON, getSchema } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { DocImage } from '../src/core/extensions/image'
import { Audio } from '../src/core/extensions/audio'
import { Video } from '../src/core/extensions/video'
import { collectMediaUsage, mediaKindOfMime } from '../src/core/mediaUsage'

const extensions = [StarterKit, DocImage, Audio, Video]
const schema = getSchema(extensions)

function makeDoc(html: string) {
  return schema.nodeFromJSON(generateJSON(html, extensions))
}

describe('资源面板工具', () => {
  it('按 mime 识别媒体类型', () => {
    expect(mediaKindOfMime('image/webp')).toBe('image')
    expect(mediaKindOfMime('audio/mpeg')).toBe('audio')
    expect(mediaKindOfMime('video/mp4')).toBe('video')
    expect(mediaKindOfMime('application/pdf')).toBe('other')
  })

  it('统计图片/音频/视频 src 与 poster 的引用次数', () => {
    const doc = makeDoc(
      '<p><img src="blob:img"></p><audio src="blob:aud"></audio><video src="blob:vid" poster="blob:poster"></video>',
    )
    const ids = new Map([
      ['blob:img', 'img1'],
      ['blob:aud', 'aud1'],
      ['blob:vid', 'vid1'],
      ['blob:poster', 'post1'],
    ])
    const usage = collectMediaUsage(doc, (url) => ids.get(url) ?? null)
    expect(usage.get('img1')).toBe(1)
    expect(usage.get('aud1')).toBe(1)
    expect(usage.get('vid1')).toBe(1)
    expect(usage.get('post1')).toBe(1)
    expect(usage.size).toBe(4)
  })

  it('忽略外链与未知 URL', () => {
    const doc = makeDoc('<p><img src="https://example.com/a.png"></p>')
    const usage = collectMediaUsage(doc, () => null)
    expect(usage.size).toBe(0)
  })
})