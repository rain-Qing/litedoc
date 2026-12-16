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

export interface DesktopOpenedDocument {
  path: string
  name: string
  content: string
}

export interface DesktopSavedFile {
  path: string
  name: string
}

export interface DesktopBridge {
  isDesktop: true
  openDocument(): Promise<DesktopOpenedDocument | null>
  saveFile(opts: DesktopSaveOptions): Promise<DesktopSavedFile | null>
  /** 在应用内浏览窗口打开外链 */
  openLink(url: string): void
  openServicePanel(): void
  /** 用系统默认浏览器打开 http(s) 地址 */
  openExternal(url: string): void
  getServiceStatus(): Promise<DesktopServiceStatus>
  onServiceStatus(cb: (status: DesktopServiceStatus) => void): () => void
}

export function getDesktopBridge(): DesktopBridge | null {
  const w = window as unknown as { litedoc?: Partial<DesktopBridge> }
  return w.litedoc && w.litedoc.isDesktop === true ? (w.litedoc as DesktopBridge) : null
}