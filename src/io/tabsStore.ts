/**
 * 文档标签页元信息的持久化（localStorage）。
 * 只存标签页的摘要信息；正文仍由 IndexedDB 草稿（draftStore）保存。
 */

export interface DocTabMeta {
  id: string
  title: string
  fileName: string
  dirty: boolean
  /** Electron 桌面版：该标签页对应文件的真实路径（用于原地保存） */
  desktopPath: string | null
}

export const TABS_KEY = 'litedoc:tabs'

/** 解析 localStorage 中的标签页状态；无效或为空返回 null */
export function parseTabsState(raw: string | null): { tabs: DocTabMeta[]; activeId: string } | null {
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as { tabs?: unknown; activeId?: unknown }
    if (!parsed || !Array.isArray(parsed.tabs)) return null
    const seen = new Set<string>()
    const tabs: DocTabMeta[] = []
    for (const item of parsed.tabs) {
      if (!item || typeof item !== 'object') continue
      const o = item as Record<string, unknown>
      if (typeof o.id !== 'string' || !o.id || seen.has(o.id)) continue
      seen.add(o.id)
      tabs.push({
        id: o.id,
        title: typeof o.title === 'string' && o.title.trim() ? o.title : '未命名文档',
        fileName: typeof o.fileName === 'string' && o.fileName ? o.fileName : '未命名文档.html',
        dirty: Boolean(o.dirty),
        desktopPath: typeof o.desktopPath === 'string' && o.desktopPath ? o.desktopPath : null,
      })
    }
    if (!tabs.length) return null
    const wanted = typeof parsed.activeId === 'string' ? parsed.activeId : ''
    const activeId = tabs.some((t) => t.id === wanted) ? wanted : tabs[0].id
    return { tabs, activeId }
  } catch {
    return null
  }
}

export function loadTabsState(): { tabs: DocTabMeta[]; activeId: string } | null {
  try {
    return parseTabsState(localStorage.getItem(TABS_KEY))
  } catch {
    return null
  }
}

export function persistTabsState(tabs: DocTabMeta[], activeId: string): void {
  try {
    localStorage.setItem(TABS_KEY, JSON.stringify({ tabs, activeId }))
  } catch {
    /* 存储不可用时静默忽略 */
  }
}