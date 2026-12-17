import type { Node as PMNode } from '@tiptap/pm/model'

export type MediaKind = 'image' | 'audio' | 'video' | 'other'

export function mediaKindOfMime(mime: string): MediaKind {
  const m = (mime || '').toLowerCase()
  if (m.startsWith('image/')) return 'image'
  if (m.startsWith('audio/')) return 'audio'
  if (m.startsWith('video/')) return 'video'
  return 'other'
}

/** 统计文档内各资源（src / poster）被引用的次数；返回 资源 id → 引用数 */
export function collectMediaUsage(doc: PMNode, idOfUrl: (url: string) => string | null): Map<string, number> {
  const usage = new Map<string, number>()
  doc.descendants((node) => {
    const attrs = node.attrs as Record<string, unknown> | undefined
    if (!attrs) return true
    for (const key of ['src', 'poster']) {
      const value = attrs[key]
      if (typeof value !== 'string' || !value) continue
      const id = idOfUrl(value)
      if (!id) continue
      usage.set(id, (usage.get(id) ?? 0) + 1)
    }
    return true
  })
  return usage
}