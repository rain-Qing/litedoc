import { describe, expect, it } from 'vitest'
import { generateJSON, getSchema } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { computeDocStats, extractOutline } from '../src/core/editorMeta'

const extensions = [StarterKit]
const schema = getSchema(extensions)

function makeDoc(html: string) {
  return schema.nodeFromJSON(generateJSON(html, extensions))
}

describe('大纲提取', () => {
  it('按顺序提取 H1–H3 标题及文档位置，忽略更高层级与空标题', () => {
    const doc = makeDoc(
      '<h1>标题一</h1><p>正文</p><h2>二级标题</h2><h3>三级标题</h3><h4>四级忽略</h4><h2></h2>',
    )
    const entries = extractOutline(doc)
    expect(entries.map((e) => [e.level, e.text])).toEqual([
      [1, '标题一'],
      [2, '二级标题'],
      [3, '三级标题'],
    ])
    expect(entries.map((e) => e.pos)).toEqual([...entries.map((e) => e.pos)].sort((a, b) => a - b))
    for (const entry of entries) {
      expect(doc.nodeAt(entry.pos)?.type.name).toBe('heading')
    }
  })

  it('无标题文档返回空大纲', () => {
    expect(extractOutline(makeDoc('<p>只有正文</p>'))).toEqual([])
  })
})

describe('字数统计', () => {
  it('统计字数、选中字数与非空段落数', () => {
    const doc = makeDoc('<h1>标题</h1><p>hello world</p><p></p><ul><li><p>列表项</p></li></ul>')
    const all = computeDocStats(doc, { chars: 999 })
    expect(all.chars).toBe(999)
    expect(all.selectedChars).toBe(0)
    expect(all.paragraphs).toBe(3)

    const partial = computeDocStats(doc, { from: 1, to: 3, empty: false })
    expect(partial.selectedChars).toBe(2)
  })
})