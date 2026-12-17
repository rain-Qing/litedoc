import { contextBridge, ipcRenderer, webUtils } from 'electron'

function on(channel: string, cb: (payload: unknown) => void): () => void {
  const handler = (_event: unknown, payload: unknown) => cb(payload)
  ipcRenderer.on(channel, handler)
  return () => ipcRenderer.removeListener(channel, handler)
}

/** 主窗口桥：仅在 Electron 桌面版中存在，网页版为 undefined */
contextBridge.exposeInMainWorld('litedoc', {
  isDesktop: true,
  openDocument: () => ipcRenderer.invoke('doc:open'),
  saveFile: (opts: unknown) => ipcRenderer.invoke('doc:save', opts),
  exportPdf: (opts: unknown) => ipcRenderer.invoke('doc:export-pdf', opts),
  openLink: (url: string) => ipcRenderer.send('link:open', url),
  openServicePanel: () => ipcRenderer.send('panel:open'),
  openSyntaxHelp: (html: string) => ipcRenderer.send('help:syntax', html),
  openExternal: (url: string) => ipcRenderer.send('app:open-external', url),
  getServiceStatus: () => ipcRenderer.invoke('service:status'),
  startService: () => ipcRenderer.invoke('service:start'),
  stopService: () => ipcRenderer.invoke('service:stop'),
  onServiceStatus: (cb: (status: unknown) => void) => on('service-status', cb),
  onFlushDraft: (handler: () => Promise<void> | void) => {
    const listener = async (_event: unknown, id: number) => {
      try {
        await handler()
      } catch {
        /* 草稿冲刷失败不阻塞关闭 */
      } finally {
        ipcRenderer.send('draft:flush-done', id)
      }
    }
    ipcRenderer.on('app:flush-draft', listener)
    return () => ipcRenderer.removeListener('app:flush-draft', listener)
  },
  readRelativeFile: (basePath: string, relPath: string) =>
    ipcRenderer.invoke('doc:read-relative', basePath, relPath),
  /** 取拖入文件的真实本地路径（Electron 新版本不再提供 File.path）；非本地文件返回空字符串 */
  getPathForFile: (file: File) => {
    try {
      return webUtils.getPathForFile(file) || ''
    } catch {
      return ''
    }
  },
})