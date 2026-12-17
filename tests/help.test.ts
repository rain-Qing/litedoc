import { describe, expect, it } from 'vitest'
import { BASIC_SYNTAX_HINTS, SYNTAX_SECTIONS, buildSyntaxHelpHtml } from '../src/help/syntaxHelp'
import { READING_CSS } from '../src/core/readingStyle'

describe('语法说明', () => {
  it('悬浮提示只保留简短的基础语法条目', () => {
    expect(BASIC_SYNTAX_HINTS.length).toBeGreaterThanOrEqual(5)
    expect(BASIC_SYNTAX_HINTS.length).toBeLessThanOrEqual(8)
    const joined = BASIC_SYNTAX_HINTS.map((h) => `${h.syntax} ${h.desc}`).join('\n')
    expect(joined).toContain('==高亮==')
    expect(joined).toContain('%%波浪线%%')
    expect(joined).toContain('!!闪烁!!')
    expect(joined).toContain('- [ ] 任务')
  })

  it('完整语法窗口为自包含 HTML，包含全部语法分节', () => {
    const html = buildSyntaxHelpHtml()
    expect(html).toContain('<!doctype html>')
    expect(html).toContain('<title>轻文档 LiteDoc · 语法说明</title>')
    expect(html).toContain('<style>')
    expect(html).not.toContain('<script')
    for (const sec of SYNTAX_SECTIONS) {
      expect(html).toContain(sec.title)
    }
    expect(html).toContain('++文字++')
    expect(html).toContain('- [ ] 待办')
    expect(html).toContain('文本打码')
  })

  it('导出阅读样式包含任务列表对齐、完成态与闪烁动画样式', () => {
    expect(READING_CSS).toContain('ul[data-type="taskList"] li>div>p{margin:0}')
    expect(READING_CSS).toContain('li[data-checked="true"]>div>p')
    expect(READING_CSS).toContain('@keyframes ld-blink')
    expect(READING_CSS).toContain('.ld-doc .ld-mask{')
    expect(READING_CSS).toContain('.ld-doc .ld-mask.revealed,')
    expect(READING_CSS).not.toContain('.ld-blink{animation:none')
  })
})