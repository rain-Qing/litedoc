import { contextBridge, ipcRenderer } from 'electron'

function on(channel: string, cb: (payload: unknown) => void): () => void {
  const handler = (_event: unknown, payload: unknown) => cb(payload)
  ipcRenderer.on(channel, handler)
  return () => ipcRenderer.removeListener(channel, handler)
}

/** 服务管理面板桥 */
contextBridge.exposeInMainWorld('litedocPanel', {
  getState: () => ipcRenderer.invoke('panel:get-state'),
  startService: () => ipcRenderer.invoke('service:start'),
  stopService: () => ipcRenderer.invoke('service:stop'),
  restartService: () => ipcRenderer.invoke('service:restart'),
  setPort: (port: number) => ipcRenderer.invoke('service:set-port', port),
  setSettings: (patch: unknown) => ipcRenderer.invoke('settings:set', patch),
  openInBrowser: (url: string) => ipcRenderer.invoke('app:open-external', url),
  openDataDir: () => ipcRenderer.invoke('app:open-data-dir'),
  openMainWindow: () => ipcRenderer.invoke('app:show-main'),
  quitApp: () => ipcRenderer.invoke('app:quit'),
  onState: (cb: (state: unknown) => void) => on('app-state', cb),
})