import { contextBridge, ipcRenderer } from 'electron'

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
  openLink: (url: string) => ipcRenderer.send('link:open', url),
  openServicePanel: () => ipcRenderer.send('panel:open'),
  openExternal: (url: string) => ipcRenderer.send('app:open-external', url),
  getServiceStatus: () => ipcRenderer.invoke('service:status'),
  startService: () => ipcRenderer.invoke('service:start'),
  stopService: () => ipcRenderer.invoke('service:stop'),
  onServiceStatus: (cb: (status: unknown) => void) => on('service-status', cb),
})