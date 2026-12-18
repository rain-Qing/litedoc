import { describe, expect, it, beforeEach } from 'vitest'
import { TABS_KEY, loadTabsState, parseTabsState, persistTabsState, type DocTabMeta } from '../src/io/tabsStore'

describe('tabsStore', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('解析有效标签页状态', () => {
    const raw = JSON.stringify({
      tabs: [
        { id: 'draft-1', title: '文档一', fileName: 'a.html', dirty: true, desktopPath: 'C:/a.html' },
        { id: 'draft-2', title: '文档二', fileName: 'b.html', dirty: false, desktopPath: null },
      ],
      activeId: 'draft-2',
    })
    const parsed = parseTabsState(raw)
    expect(parsed?.tabs).toHaveLength(2)
    expect(parsed?.tabs[0]).toEqual({
      id: 'draft-1',
      title: '文档一',
      fileName: 'a.html',
      dirty: true,
      desktopPath: 'C:/a.html',
    })
    expect(parsed?.activeId).toBe('draft-2')
  })

  it('空值或损坏内容返回 null', () => {
    expect(parseTabsState(null)).toBeNull()
    expect(parseTabsState('')).toBeNull()
    expect(parseTabsState('not json')).toBeNull()
    expect(parseTabsState(JSON.stringify({ tabs: [] }))).toBeNull()
  })

  it('规范化默认字段并跳过无效项', () => {
    const raw = JSON.stringify({
      tabs: [
        { id: 'ok' },
        { id: '' },
        { title: '无 id' },
        { id: 'ok', title: '重复 id' },
        { id: 'x', title: '   ', fileName: '', dirty: 1, desktopPath: '' },
      ],
      activeId: 'missing',
    })
    const parsed = parseTabsState(raw)
    expect(parsed?.tabs.map((t) => t.id)).toEqual(['ok', 'x'])
    expect(parsed?.tabs[0].title).toBe('未命名文档')
    expect(parsed?.tabs[0].fileName).toBe('未命名文档.html')
    expect(parsed?.tabs[1].dirty).toBe(true)
    expect(parsed?.tabs[1].desktopPath).toBeNull()
    // activeId 指向不存在的标签时回退到第一个
    expect(parsed?.activeId).toBe('ok')
  })

  it('写入后可以读回', () => {
    const tabs: DocTabMeta[] = [
      { id: 'a', title: 'A', fileName: 'A.html', dirty: false, desktopPath: null },
    ]
    persistTabsState(tabs, 'a')
    expect(JSON.parse(localStorage.getItem(TABS_KEY)!)).toEqual({ tabs, activeId: 'a' })
    expect(loadTabsState()).toEqual({ tabs, activeId: 'a' })
  })
})