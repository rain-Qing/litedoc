import { describe, expect, it } from 'vitest'
import { generateHTML, generateJSON } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { DocImage } from '../src/core/extensions/image'
import { embedExternalImages, hasExternalImage } from '../src/core/pasteImages'

describe('粘贴网页图片', () => {
  it('识别剪贴板 HTML 中的 http(s) 外链图片', () => {
    expect(hasExternalImage('<p><img src="https://example.com/a.png"></p>')).toBe(true)
    expect(hasExternalImage('<p><img src="http://example.com/a.png"></p>')).toBe(true)
    expect(hasExternalImage('<p><img src="/relative.png"></p>')).toBe(false)
    expect(hasExternalImage('<p><img src="data:image/png;base64,AAAA"></p>')).toBe(false)
    expect(hasExternalImage('<p>纯文本</p>')).toBe(false)
  })

  it('成功抓取的图片替换为 blob URL，失败保留外链并打标记', async () => {
    const html =
      '<p>文字<img src="https://example.com/a.png" alt="a"><img src="https://example.com/b.png" alt="b"></p>'
    const result = await embedExternalImages(html, async (url) => (url.endsWith('a.png') ? 'blob:litedoc/a' : null))
    expect(result.totalImages).toBe(2)
    expect(result.embedded).toBe(1)
    expect(result.failed).toBe(1)
    expect(result.html).toContain('src="blob:litedoc/a"')
    expect(result.html).not.toContain('https://example.com/a.png')
    expect(result.html).toContain('https://example.com/b.png')
    expect(result.html).toContain('data-ld-external="1"')
    expect(result.html).toContain('外链图片（未能内嵌）')
  })

  it('非外链图片保持不变', async () => {
    const html = '<p><img src="/local.png"></p>'
    const result = await embedExternalImages(html, async () => 'blob:never')
    expect(result.totalImages).toBe(0)
    expect(result.html).toContain('/local.png')
  })

  it('DocImage 保留外链标记属性', () => {
    const ext = [StarterKit, DocImage]
    const json = generateJSON('<p><img src="https://example.com/a.png" data-ld-external="1"></p>', ext)
    const out = generateHTML(json, ext)
    expect(out).toContain('data-ld-external="1"')
    expect(out).toContain('src="https://example.com/a.png"')
  })
})