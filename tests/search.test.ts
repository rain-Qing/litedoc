import { describe, expect, it } from 'vitest'
import { generateJSON, getSchema } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { EditorState } from '@tiptap/pm/state'
import { buildSearchIndex, findMatches } from '../src/core/search'

const extensions = [StarterKit]
const schema = getSchema(extensions)

function makeDoc(html: string) {
  return schema.nodeFromJSON(generateJSON(html, extensions))
}

describe('查找替换', () => {
  it('查找全部匹配并返回正确的文档位置', () => {
    const doc = makeDoc('<p>alpha beta alpha</p>')
    const matches = findMatches(doc, 'alpha')
    expect(matches).toHaveLength(2)
    expect(matches.map((m) => doc.textBetween(m.from, m.to))).toEqual(['alpha', 'alpha'])
  })

  it('默认忽略大小写，可切换为区分大小写', () => {
    const doc = makeDoc('<p>Alpha alpha ALPHA</p>')
    expect(findMatches(doc, 'alpha')).toHaveLength(3)
    expect(findMatches(doc, 'alpha', true)).toHaveLength(1)
    expect(findMatches(doc, 'Alpha', true)).toHaveLength(1)
  })

  it('可以跨行内标记匹配，如加粗片段', () => {
    const doc = makeDoc('<p>foo<strong>bar</strong>baz</p>')
    const matches = findMatches(doc, 'obarb')
    expect(matches).toHaveLength(1)
    expect(doc.textBetween(matches[0].from, matches[0].to)).toBe('obarb')
  })

  it('不会跨段落或跨内联原子节点误匹配', () => {
    expect(findMatches(makeDoc('<p>ab</p><p>cd</p>'), 'bc')).toHaveLength(0)
    expect(findMatches(makeDoc('<p>ab<br>cd</p>'), 'bc')).toHaveLength(0)
  })

  it('空查询返回空结果，索引不包含重复段落分隔', () => {
    const doc = makeDoc('<h1>标题</h1><p>正文</p><p>第二段</p>')
    expect(findMatches(doc, '')).toEqual([])
    const index = buildSearchIndex(doc)
    expect(index.text).not.toContain('\n\n')
  })

  it('匹配位置可用于替换交易且后续位置仍然有效', () => {
    const doc = makeDoc('<p>红色红色红色</p>')
    const matches = findMatches(doc, '红色')
    expect(matches).toHaveLength(3)
    const state = EditorState.create({ doc, schema })
    const tr = state.tr
    for (let i = matches.length - 1; i >= 0; i--) {
      tr.insertText('蓝色', matches[i].from, matches[i].to)
    }
    expect(tr.doc.textContent).toBe('蓝色蓝色蓝色')
  })
})