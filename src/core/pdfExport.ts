/** 导出 PDF 辅助：文件名整理与打印等待脚本 */

/** 根据当前文件名/标题生成 .pdf 文件名（去掉合法扩展名并替换非法字符） */
export function pdfFileName(fileName: string, title?: string): string {
  const raw = (fileName || '').trim()
  let base = raw ? raw.replace(/\.(html?|md|markdown|pdf)$/i, '') : ''
  if (!base) base = (title || '').trim() || '未命名文档'
  base = base.replace(/[\\/:*?"<>|]+/g, '_')
  return `${base}.pdf`
}

/**
 * 生成 PDF 前在打印窗口中执行的就绪脚本：等待字体与图片加载完成，最多等待 5 秒。
 * 供 Electron 主进程与测试复用。
 */
export const PRINT_READY_SCRIPT = `(async () => {
  try { if (document.fonts && document.fonts.ready) await document.fonts.ready } catch (e) {}
  const images = Array.from(document.images || [])
  await Promise.all(images.map((img) => {
    if (img.complete) return Promise.resolve()
    return new Promise((resolve) => {
      let done = false
      const finish = () => { if (!done) { done = true; resolve() } }
      img.addEventListener('load', finish, { once: true })
      img.addEventListener('error', finish, { once: true })
      setTimeout(finish, 5000)
    })
  }))
  await new Promise((resolve) => setTimeout(resolve, 150))
  return true
})()`