import { describe, expect, it } from 'vitest'
import { PRINT_READY_SCRIPT, pdfFileName } from '../src/core/pdfExport'
import { READING_CSS } from '../src/core/readingStyle'

describe('导出 PDF 辅助', () => {
  it('生成 .pdf 文件名并处理扩展名与非法字符', () => {
    expect(pdfFileName('报告.html')).toBe('报告.pdf')
    expect(pdfFileName('note.md')).toBe('note.pdf')
    expect(pdfFileName('a/b:c?.html', '标题')).toBe('a_b_c_.pdf')
    expect(pdfFileName('', '我的文档')).toBe('我的文档.pdf')
    expect(pdfFileName('', '')).toBe('未命名文档.pdf')
    expect(pdfFileName('草稿.pdf')).toBe('草稿.pdf')
  })

  it('打印等待脚本等待字体与图片加载', () => {
    expect(PRINT_READY_SCRIPT).toContain('document.fonts.ready')
    expect(PRINT_READY_SCRIPT).toContain('document.images')
    expect(PRINT_READY_SCRIPT).toContain('5000')
  })

  it('导出阅读样式包含打印时强制浅色与背景保留规则', () => {
    expect(READING_CSS).toContain('@media print')
    expect(READING_CSS).toContain('print-color-adjust:exact')
    expect(READING_CSS).toContain('.ld-doc{max-width:none;padding:0}')
  })
})