import type { Node as PMNode } from '@tiptap/pm/model'

export interface OutlineEntry {
  level: number
  text: string
  pos: number
}

export interface DocStats {
  chars: number
  selectedChars: number
  paragraphs: number
}

/** 提取文档中的 H1–H3 标题，返回文档位置用于大纲跳转 */
export function extractOutline(doc: PMNode): OutlineEntry[] {
  const entries: OutlineEntry[] = []
  doc.descendants((node, pos) => {
    if (node.type.name === 'heading') {
      const level = Number(node.attrs.level) || 1
      const text = node.textContent.trim()
      if (level >= 1 && level <= 3 && text) entries.push({ level, text, pos })
      return false
    }
    return true
  })
  return entries
}

/** 统计字数、选中字数与段落数（非空文本块，包含标题/段落/代码块等） */
export function computeDocStats(
  doc: PMNode,
  options: { chars?: number; from?: number; to?: number; empty?: boolean } = {},
): DocStats {
  const chars = options.chars ?? doc.textContent.length
  let selectedChars = 0
  if (options.empty === false && typeof options.from === 'number' && typeof options.to === 'number') {
    selectedChars = doc.textBetween(options.from, options.to, '', ' ').length
  }
  let paragraphs = 0
  doc.descendants((node) => {
    if (node.isTextblock) {
      if (node.textContent.trim()) paragraphs++
      return false
    }
    return true
  })
  return { chars, selectedChars, paragraphs }
}