import { describe, expect, it } from 'vitest'
import { generateHTML, generateJSON } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { mediaExtensions } from '../src/core/extensions'

const extensions = [StarterKit, ...mediaExtensions]

describe('media node extensions', () => {
  it('图片、音频、视频可以从 HTML 解析并重新渲染', () => {
    const html = [
      '<h1>t</h1>',
      '<p><img src="blob:litedoc/img1" alt="图" width="480"></p>',
      '<audio controls src="blob:litedoc/a1"></audio>',
      '<video controls poster="blob:litedoc/p1" src="blob:litedoc/v1"></video>',
    ].join('')

    const json = generateJSON(html, extensions)
    const names = json.content.map((n: { type: string }) => n.type)
    expect(names).toContain('image')
    expect(names).toContain('audio')
    expect(names).toContain('video')

    const out = generateHTML(json, extensions)
    expect(out).toContain('<img src="blob:litedoc/img1" alt="图" width="480">')
    expect(out).toContain('<audio src="blob:litedoc/a1" controls="" preload="metadata"></audio>')
    expect(out).toContain('poster="blob:litedoc/p1"')
    expect(out).toContain('src="blob:litedoc/v1"')
    expect(out).toContain('playsinline=""')
  })

  it('data: URI 图片也被接受（allowBase64）', () => {
    const json = generateJSON('<p><img src="data:image/png;base64,aGVsbG8="></p>', extensions)
    const image = json.content.find((n: { type: string }) => n.type === 'image') as
      | { attrs?: { src?: string } }
      | undefined
    expect(image?.attrs?.src).toBe('data:image/png;base64,aGVsbG8=')
  })

  it('video 无 poster 时不输出 poster 属性', () => {
    const json = generateJSON('<video src="blob:litedoc/v2"></video>', extensions)
    const out = generateHTML(json, extensions)
    expect(out).toContain('src="blob:litedoc/v2"')
    expect(out).not.toContain('poster=')
  })
})