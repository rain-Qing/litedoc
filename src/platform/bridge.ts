/**
 * 平台能力桥：
 * - 网页版 / 极简 Web 服务版：window.litedoc 不存在，走浏览器原生文件读写。
 * - Electron 桌面版：preload 注入 window.litedoc，文件对话框、外链、服务状态走主进程。
 */
export interface DesktopServiceStatus {
  running: boolean
  port: number
  configuredPort: number
  url: string | null
  host: string | null
  error: string | null
}

export interface DesktopSaveOptions {
  suggestedName: string
  content: string
  /** 已知的当前文件路径（原地保存）；forceDialog 或为空时弹保存框 */
  path?: string | null
  forceDialog?: boolean
  kind?: 'html' | 'md'
}

export interface DesktopPdfOptions {
  suggestedName: string
  html: string
}

export interface DesktopOpenedDocument {
  path: string
  name: string
  content: string
}

export interface DesktopSavedFile {
  path: string
  name: string
}

export interface DesktopRelativeFile {
  name: string
  mime: string
  base64: string
}

export interface DesktopBridge {
  isDesktop: true
  openDocument(): Promise<DesktopOpenedDocument | null>
  saveFile(opts: DesktopSaveOptions): Promise<DesktopSavedFile | null>
  /** 导出 PDF（主进程弹保存框并用隐藏窗口 printToPDF）；取消返回 null */
  exportPdf(opts: DesktopPdfOptions): Promise<DesktopSavedFile | null>
  /** 在应用内浏览窗口打开外链 */
  openLink(url: string): void
  openServicePanel(): void
  /** 在独立窗口打开语法说明（传入完整 HTML） */
  openSyntaxHelp(html: string): void
  /** 用系统默认浏览器打开 http(s) 地址 */
  openExternal(url: string): void
  getServiceStatus(): Promise<DesktopServiceStatus>
  onServiceStatus(cb: (status: DesktopServiceStatus) => void): () => void
  /** 主进程请求冲刷草稿（关闭到托盘 / 退出前）；返回取消监听函数 */
  onFlushDraft(handler: () => Promise<void> | void): () => void
  /** 读取 Markdown 同目录相对路径资源（用于解析相对路径图片）；找不到或越界返回 null */
  readRelativeFile(basePath: string, relPath: string): Promise<DesktopRelativeFile | null>
  /** 取拖入文件的真实本地路径（用于原地保存 / 解析相对路径）；非本地文件返回空字符串 */
  getPathForFile(file: File): string
}

export function getDesktopBridge(): DesktopBridge | null {
  const w = window as unknown as { litedoc?: Partial<DesktopBridge> }
  return w.litedoc && w.litedoc.isDesktop === true ? (w.litedoc as DesktopBridge) : null
}