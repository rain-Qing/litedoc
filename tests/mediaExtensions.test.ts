import { describe, expect, it } from 'vitest'
import { generateHTML, generateJSON } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { mediaExtensions } from '../src/core/extensions'

const extensions = [StarterKit, ...mediaExtensions]

describe('media node extensions', () => {
  it('图片（行内）、音频、视频可以从 HTML 解析并重新渲染', () => {
    const html = [
      '<h1>t</h1>',
      '<p><img src="blob:litedoc/img1" alt="图" width="480"></p>',
      '<audio controls src="blob:litedoc/a1"></audio>',
      '<video controls poster="blob:litedoc/p1" src="blob:litedoc/v1"></video>',
    ].join('')

    const json = generateJSON(html, extensions)
    const types = json.content.map((n: { type: string }) => n.type)
    expect(types).toEqual(['heading', 'paragraph', 'audio', 'video'])
    const para = json.content[1] as { content?: Array<{ type: string }> }
    expect(para.content?.some((c) => c.type === 'image')).toBe(true)

    const out = generateHTML(json, extensions)
    expect(out).toContain('<img src="blob:litedoc/img1" alt="图" width="480">')
    expect(out).toContain('<audio src="blob:litedoc/a1" controls="" preload="metadata"></audio>')
    expect(out).toContain('poster="blob:litedoc/p1"')
    expect(out).toContain('src="blob:litedoc/v1"')
    expect(out).toContain('playsinline=""')
  })

  it('data: URI 图片也被接受（allowBase64）', () => {
    const json = generateJSON('<p><img src="data:image/png;base64,aGVsbG8="></p>', extensions)
    const para = json.content[0] as { type: string; content?: Array<{ type: string; attrs?: { src?: string } }> }
    expect(para.type).toBe('paragraph')
    expect(para.content?.[0]?.type).toBe('image')
    expect(para.content?.[0]?.attrs?.src).toBe('data:image/png;base64,aGVsbG8=')
  })

  it('video 无 poster 时不输出 poster 属性', () => {
    const json = generateJSON('<video src="blob:litedoc/v2"></video>', extensions)
    const out = generateHTML(json, extensions)
    expect(out).toContain('src="blob:litedoc/v2"')
    expect(out).not.toContain('poster=')
  })
})