import { describe, expect, it } from 'vitest'
import { generateHTML, generateJSON } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import Highlight from '@tiptap/extension-highlight'
import { Sketch } from '../src/core/extensions/sketch'
import { normalizeRect, toPixelRects } from '../src/core/masking'
import { AssetPool } from '../src/core/assetPool'
import { htmlToMarkdown, markdownToHtml } from '../src/io/markdown'

describe('荧光笔多色', () => {
  const ext = [StarterKit, Highlight.configure({ multicolor: true })]

  it('解析并保留 data-color 与背景色', () => {
    const html =
      '<p><mark data-color="#bfe3ff" style="background-color: #bfe3ff; color: inherit">蓝</mark><mark>黄</mark></p>'
    const json = generateJSON(html, ext)
    const out = generateHTML(json, ext)
    expect(out).toContain('data-color="#bfe3ff"')
    expect(out).toContain('background-color: #bfe3ff')
    expect(out).toContain('<mark>黄</mark>')
  })

  it('markdown 往返保留高亮颜色', async () => {
    const html = await markdownToHtml(
      '<p><mark data-color="#bfe3ff" style="background-color: #bfe3ff; color: inherit">蓝</mark></p>',
    )
    const pool = new AssetPool()
    const back = htmlToMarkdown(html, pool)
    expect(back).toContain('data-color="#bfe3ff"')
    pool.dispose()
  })
})

describe('块级涂鸦节点', () => {
  const ext = [StarterKit, Sketch]

  it('svg.ld-sketch 解析为 sketch 节点并还原路径', () => {
    const html =
      '<svg class="ld-sketch" viewBox="0 0 400 240"><path d="M 10 10 L 50 50" stroke="#e5484d" stroke-width="3"></path></svg>'
    const json = generateJSON(html, ext) as {
      content: Array<{ type: string; attrs?: { viewBox?: string; paths?: string } }>
    }
    const node = json.content[0]
    expect(node.type).toBe('sketch')
    expect(node.attrs?.viewBox).toBe('0 0 400 240')
    const paths = JSON.parse(node.attrs?.paths ?? '[]') as Array<{ d: string; color: string; width: number }>
    expect(paths[0]).toMatchObject({ d: 'M 10 10 L 50 50', color: '#e5484d', width: 3 })
    const out = generateHTML(json, ext)
    expect(out).toContain('class="ld-sketch"')
    expect(out).toMatch(/viewBox="0 0 400 240"/i)
    expect(out).toContain('d="M 10 10 L 50 50"')
  })

  it('markdown 往返原样保留内联 SVG', async () => {
    const svg =
      '<svg class="ld-sketch" viewBox="0 0 400 240"><path d="M 1 1 L 9 9" stroke="#1f2328" stroke-width="3"></path></svg>'
    const html = await markdownToHtml(svg)
    const pool = new AssetPool()
    const back = htmlToMarkdown(html, pool)
    expect(back).toContain('<svg class="ld-sketch"')
    expect(back).toContain('d="M 1 1 L 9 9"')
    pool.dispose()
  })
})

describe('图片打码几何工具', () => {
  it('normalizeRect 处理反向拖动并裁剪到图片内', () => {
    expect(normalizeRect(80, 60, 20, 10, 200, 100)).toEqual({ x: 0.1, y: 0.1, w: 0.3, h: 0.5 })
    expect(normalizeRect(-20, -20, 50, 50, 100, 100)).toEqual({ x: 0, y: 0, w: 0.5, h: 0.5 })
  })

  it('过小或非法区域返回 null', () => {
    expect(normalizeRect(10, 10, 11, 11, 100, 100)).toBeNull()
    expect(normalizeRect(0, 0, 10, 10, 0, 100)).toBeNull()
  })

  it('toPixelRects 换算并限制在边界内', () => {
    expect(toPixelRects([{ x: 0.5, y: 0.5, w: 0.5, h: 0.5 }], 100, 50)).toEqual([
      { x: 50, y: 25, w: 50, h: 25 },
    ])
    const edge = toPixelRects([{ x: 0.99, y: 0.99, w: 0.1, h: 0.1 }], 100, 100)[0]
    expect(edge.x + edge.w).toBeLessThanOrEqual(100)
    expect(edge.y + edge.h).toBeLessThanOrEqual(100)
  })
})