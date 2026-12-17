/**
 * 界面主题：默认跟随系统 prefers-color-scheme，用户手动切换后持久化到 localStorage。
 * 纯函数部分便于单测；DOM/存储操作集中在少量入口。
 */

export type ThemeMode = 'light' | 'dark'

export const THEME_STORAGE_KEY = 'litedoc-theme'

export interface ThemeStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export function normalizeTheme(value: string | null | undefined): ThemeMode | null {
  return value === 'light' || value === 'dark' ? value : null
}

/** 已保存的偏好优先；无有效偏好时跟随系统。 */
export function resolveTheme(stored: string | null | undefined, prefersDark: boolean): ThemeMode {
  return normalizeTheme(stored) ?? (prefersDark ? 'dark' : 'light')
}

export function nextTheme(current: ThemeMode): ThemeMode {
  return current === 'dark' ? 'light' : 'dark'
}

export function readStoredTheme(storage?: ThemeStorage): ThemeMode | null {
  try {
    const store = storage ?? globalThis.localStorage
    if (!store) return null
    return normalizeTheme(store.getItem(THEME_STORAGE_KEY))
  } catch {
    return null
  }
}

export function writeStoredTheme(theme: ThemeMode, storage?: ThemeStorage): void {
  try {
    const store = storage ?? globalThis.localStorage
    store?.setItem(THEME_STORAGE_KEY, theme)
  } catch {
    /* 隐私模式等场景忽略 */
  }
}

export function systemPrefersDark(): boolean {
  try {
    return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-color-scheme: dark)').matches
  } catch {
    return false
  }
}

export function resolveInitialTheme(storage?: ThemeStorage, prefersDark = systemPrefersDark()): ThemeMode {
  return resolveTheme(readStoredTheme(storage), prefersDark)
}

export function applyTheme(theme: ThemeMode, root: HTMLElement = document.documentElement): void {
  root.dataset.theme = theme
}

/** 切换主题并持久化、立即应用。 */
export function toggleTheme(current: ThemeMode, root: HTMLElement = document.documentElement): ThemeMode {
  const next = nextTheme(current)
  writeStoredTheme(next)
  applyTheme(next, root)
  return next
}