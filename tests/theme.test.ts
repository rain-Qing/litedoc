import { describe, expect, it } from 'vitest'
import {
  THEME_STORAGE_KEY,
  applyTheme,
  nextTheme,
  normalizeTheme,
  readStoredTheme,
  resolveInitialTheme,
  resolveTheme,
  toggleTheme,
  writeStoredTheme,
  type ThemeStorage,
} from '../src/core/theme'

function memoryStorage(initial: Record<string, string> = {}): ThemeStorage & { data: Record<string, string> } {
  const data: Record<string, string> = { ...initial }
  return {
    data,
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => {
      data[k] = v
    },
  }
}

describe('主题切换', () => {
  it('只接受 light/dark 有效值', () => {
    expect(normalizeTheme('dark')).toBe('dark')
    expect(normalizeTheme('light')).toBe('light')
    expect(normalizeTheme('blue')).toBeNull()
    expect(normalizeTheme(null)).toBeNull()
  })

  it('无保存偏好时跟随系统，有保存偏好时优先保存值', () => {
    expect(resolveTheme(null, true)).toBe('dark')
    expect(resolveTheme(null, false)).toBe('light')
    expect(resolveTheme('light', true)).toBe('light')
    expect(resolveTheme('dark', false)).toBe('dark')
    expect(resolveTheme('garbage', true)).toBe('dark')
  })

  it('读取/写入偏好与初始主题解析', () => {
    const storage = memoryStorage()
    expect(readStoredTheme(storage)).toBeNull()
    writeStoredTheme('dark', storage)
    expect(storage.data[THEME_STORAGE_KEY]).toBe('dark')
    expect(readStoredTheme(storage)).toBe('dark')
    expect(resolveInitialTheme(storage, false)).toBe('dark')
    expect(resolveInitialTheme(memoryStorage(), true)).toBe('dark')
  })

  it('切换主题会持久化并更新根节点 data-theme', () => {
    const storage = memoryStorage()
    const root = document.createElement('html')
    const first = toggleTheme('light', root)
    expect(first).toBe('dark')
    expect(root.dataset.theme).toBe('dark')
    applyTheme('light', root)
    expect(root.dataset.theme).toBe('light')
    expect(nextTheme('dark')).toBe('light')
  })
})