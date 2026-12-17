import { describe, expect, it } from 'vitest'
import { generateHTML, generateJSON } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import Highlight from '@tiptap/extension-highlight'
import { Sketch } from '../src/core/extensions/sketch'
import { TextMask } from '../src/core/extensions/syntax'
import { AssetPool } from '../src/core/assetPool'
import { exportDocument } from '../src/core/documentFile'
import { ENHANCE_SCRIPT } from '../src/core/enhanceScript'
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

describe('文本打码', () => {
  const ext = [StarterKit, TextMask]

  it('span.ld-mask 解析为 textMask mark 并原样渲染', () => {
    const html = '<p>公开<span class="ld-mask">机密内容</span>尾部</p>'
    const json = generateJSON(html, ext)
    const out = generateHTML(json, ext)
    expect(out).toContain('<span class="ld-mask">机密内容</span>')
  })

  it('导出时清除打码展开态并附带点击查看脚本', () => {
    const pool = new AssetPool()
    const out = exportDocument({
      title: '测试',
      bodyHtml: '<p><span class="ld-mask" data-revealed="true">机密</span></p>',
      pool,
    })
    expect(out).toContain('<p><span class="ld-mask">机密</span></p>')
    expect(out).toContain('.ld-doc .ld-mask')
    expect(ENHANCE_SCRIPT).toContain('.ld-doc span.ld-mask')
    pool.dispose()
  })

  it('markdown 往返保留文本打码标记', async () => {
    const html = await markdownToHtml('<p>公开<span class="ld-mask">机密内容</span>尾部</p>')
    const pool = new AssetPool()
    const back = htmlToMarkdown(html, pool)
    expect(back).toContain('<span class="ld-mask">机密内容</span>')
    const html2 = await markdownToHtml(back)
    expect(html2).toContain('<span class="ld-mask">机密内容</span>')
    pool.dispose()
  })
})