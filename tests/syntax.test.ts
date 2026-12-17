import { describe, expect, it } from 'vitest'
import { generateHTML, generateJSON } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import Highlight from '@tiptap/extension-highlight'
import { Blink, SyntaxUnderline, Wave } from '../src/core/extensions/syntax'

const extensions = [StarterKit.configure({ underline: false }), Highlight, SyntaxUnderline, Wave, Blink]

describe('自定义扩展语法编辑器节点', () => {
  it('span.ld-wave / span.ld-blink / u / mark / s 解析为对应 mark', () => {
    const html =
      '<p><span class="ld-wave">波</span><span class="ld-blink">闪</span><u>下</u><mark>高</mark><s>删</s></p>'
    const json = generateJSON(html, extensions) as {
      content: Array<{ content?: Array<{ marks?: Array<{ type: string }> }> }>
    }
    const marks = (json.content[0].content ?? []).flatMap((n) => (n.marks ?? []).map((m) => m.type))
    expect(marks).toEqual(['wave', 'blink', 'underline', 'highlight', 'strike'])
  })

  it('渲染回带 class 的 span 与语义标签', () => {
    const html =
      '<p><span class="ld-wave">波</span><span class="ld-blink">闪</span><u>下</u><mark>高</mark><s>删</s></p>'
    const json = generateJSON(html, extensions)
    const out = generateHTML(json, extensions)
    expect(out).toContain('<span class="ld-wave">波</span>')
    expect(out).toContain('<span class="ld-blink">闪</span>')
    expect(out).toContain('<u>下</u>')
    expect(out).toContain('<mark>高</mark>')
    expect(out).toContain('<s>删</s>')
  })

  it('闪烁支持颜色属性，解析与渲染保留 data-color 与内联颜色', () => {
    const html =
      '<p><span class="ld-blink" data-color="#2563eb" style="color: #2563eb">闪</span><span class="ld-blink">红</span></p>'
    const json = generateJSON(html, extensions)
    const out = generateHTML(json, extensions)
    expect(out).toContain('data-color="#2563eb"')
    expect(out).toContain('color: #2563eb')
    expect(out).toContain('<span class="ld-blink">红</span>')
  })
})