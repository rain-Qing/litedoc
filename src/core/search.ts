import type { Node as PMNode } from '@tiptap/pm/model'

export interface SearchMatch {
  from: number
  to: number
}

interface Segment {
  textFrom: number
  textTo: number
  docFrom: number
}

interface SearchIndex {
  text: string
  segments: Segment[]
}

/**
 * 把 ProseMirror 文档映射成可搜索的纯文本。
 * 块边界与内联原子节点（图片、涂鸦等）写入不可匹配的占位符，避免跨段/跨节点误匹配。
 */
export function buildSearchIndex(doc: PMNode): SearchIndex {
  let text = ''
  const segments: Segment[] = []

  const pushBoundary = (ch: string) => {
    if (text.length && text[text.length - 1] !== '\n') text += ch
  }

  doc.descendants((node, pos) => {
    if (node.isText) {
      const value = node.text ?? ''
      if (!value) return false
      segments.push({ textFrom: text.length, textTo: text.length + value.length, docFrom: pos })
      text += value
      return false
    }
    if (node.isInline) {
      pushBoundary('\uFFFC')
      return false
    }
    if (node.isBlock) {
      if (text.length && !text.endsWith('\n')) text += '\n'
      return true
    }
    return true
  })

  return { text, segments }
}

function docPosAt(index: SearchIndex, textPos: number, isEnd = false): number {
  const { segments } = index
  for (const seg of segments) {
    const inSeg = isEnd
      ? textPos > seg.textFrom && textPos <= seg.textTo
      : textPos >= seg.textFrom && textPos < seg.textTo
    if (inSeg) return seg.docFrom + (textPos - seg.textFrom)
  }
  // 落在占位符/边界上时退到相邻文本端点
  const last = segments[segments.length - 1]
  if (!last) return 0
  if (isEnd) return textPos <= last.textFrom ? last.docFrom : last.docFrom + (last.textTo - last.textFrom)
  return last.docFrom + Math.max(0, Math.min(last.textTo - last.textFrom, textPos - last.textFrom))
}

/** 在文档中查找全部不重叠匹配（按文档顺序返回，位置可直接用于 ProseMirror 交易） */
export function findMatches(doc: PMNode, query: string, caseSensitive = false): SearchMatch[] {
  if (!query) return []
  const index = buildSearchIndex(doc)
  const haystack = caseSensitive ? index.text : index.text.toLowerCase()
  const needle = caseSensitive ? query : query.toLowerCase()
  if (!needle) return []
  const matches: SearchMatch[] = []
  let cursor = 0
  while (cursor <= haystack.length - needle.length) {
    const at = haystack.indexOf(needle, cursor)
    if (at < 0) break
    const from = docPosAt(index, at, false)
    const to = docPosAt(index, at + needle.length, true)
    if (to > from) matches.push({ from, to })
    cursor = at + Math.max(1, needle.length)
  }
  return matches
}