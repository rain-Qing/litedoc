import { app, BrowserWindow, Tray, Menu, nativeImage, dialog, ipcMain, shell, protocol } from 'electron'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'
import { startStaticServer, mimeOf } from '../shared/staticServer.mjs'
import { PRINT_READY_SCRIPT } from '../src/core/pdfExport'

const APP_ID = 'com.rainqing.litedoc'
const APP_NAME = '轻文档 LiteDoc'
const DEFAULT_PORT = 43117
const PORT_MIN = 1024
const PORT_MAX = 65535

interface Settings {
  port: number
  autoLaunch: boolean
  allowLan: boolean
  closeToTray: boolean
}

interface ServerHandle {
  port: number
  host: string
  url: string
  close: () => Promise<void>
}

interface ServiceStatus {
  running: boolean
  port: number
  configuredPort: number
  url: string | null
  host: string | null
  error: string | null
}

const DEFAULT_SETTINGS: Settings = {
  port: DEFAULT_PORT,
  autoLaunch: false,
  allowLan: false,
  closeToTray: true,
}

let settings: Settings = { ...DEFAULT_SETTINGS }
let mainWindow: BrowserWindow | null = null
let panelWindow: BrowserWindow | null = null
let helpWindow: BrowserWindow | null = null
let tray: Tray | null = null
let server: ServerHandle | null = null
let serviceError: string | null = null
let isQuitting = false
let balloonShown = false
let closingToTray = false
let flushSeq = 0

/** 关闭/退出前请渲染进程把待写草稿冲刷到 IndexedDB；带超时，不阻塞关闭流程太久 */
function flushRendererDraft(win: BrowserWindow | null, timeoutMs = 1200): Promise<void> {
  if (!win || win.isDestroyed() || win.webContents.isDestroyed()) return Promise.resolve()
  return new Promise((resolve) => {
    const id = ++flushSeq
    let done = false
    const finish = () => {
      if (done) return
      done = true
      clearTimeout(timer)
      ipcMain.removeListener('draft:flush-done', onDone)
      resolve()
    }
    const onDone = (_event: unknown, rid: number) => {
      if (rid === id) finish()
    }
    const timer = setTimeout(finish, timeoutMs)
    ipcMain.on('draft:flush-done', onDone)
    try {
      win.webContents.send('app:flush-draft', id)
    } catch {
      finish()
    }
  })
}

/* ---------------- 路径与设置 ---------------- */

function appRoot(): string {
  return app.getAppPath()
}
function distRoot(): string {
  return path.join(appRoot(), 'dist')
}
function assetPath(name: string): string {
  return path.join(appRoot(), 'build', name)
}
function preloadPath(name: string): string {
  return path.join(__dirname, name)
}
function settingsFile(): string {
  return path.join(app.getPath('userData'), 'settings.json')
}

function parsePort(value: unknown): number | null {
  const n = Number(value)
  return Number.isInteger(n) && n >= PORT_MIN && n <= PORT_MAX ? n : null
}

function loadSettings(): void {
  try {
    const raw = JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) as Partial<Settings>
    settings = {
      port: parsePort(raw.port) ?? DEFAULT_PORT,
      autoLaunch: typeof raw.autoLaunch === 'boolean' ? raw.autoLaunch : false,
      allowLan: typeof raw.allowLan === 'boolean' ? raw.allowLan : false,
      closeToTray: typeof raw.closeToTray === 'boolean' ? raw.closeToTray : true,
    }
  } catch {
    settings = { ...DEFAULT_SETTINGS }
  }
}

function saveSettings(): void {
  try {
    fs.mkdirSync(path.dirname(settingsFile()), { recursive: true })
    fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2), 'utf8')
  } catch (err) {
    console.warn('[LiteDoc] 保存设置失败：', err)
  }
}

function applyAutoLaunch(): void {
  if (process.platform !== 'win32') return
  try {
    app.setLoginItemSettings({
      openAtLogin: settings.autoLaunch,
      path: process.execPath,
      args: app.isPackaged ? [] : [appRoot()],
    })
  } catch (err) {
    console.warn('[LiteDoc] 开机自启设置失败：', err)
  }
}

/* ---------------- 本地服务 ---------------- */

function serviceStatus(): ServiceStatus {
  return {
    running: !!server,
    port: server?.port ?? settings.port,
    configuredPort: settings.port,
    url: server?.url ?? null,
    host: server?.host ?? null,
    error: serviceError,
  }
}

function lanUrls(): string[] {
  if (!server || !settings.allowLan) return []
  const port = server.port
  const out: string[] = []
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list ?? []) {
      if (a.family === 'IPv4' && !a.internal) out.push(`http://${a.address}:${port}/`)
    }
  }
  return out
}

function appState() {
  return {
    status: serviceStatus(),
    settings: { ...settings },
    version: app.getVersion(),
    dataDir: app.getPath('userData'),
    lanUrls: lanUrls(),
  }
}

function broadcastState(): void {
  const state = appState()
  if (panelWindow && !panelWindow.isDestroyed()) panelWindow.webContents.send('app-state', state)
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('service-status', state.status)
  refreshTray()
}

async function startService(): Promise<ServiceStatus> {
  if (server) return serviceStatus()
  serviceError = null
  try {
    const host = settings.allowLan ? '0.0.0.0' : '127.0.0.1'
    server = await startStaticServer({ root: distRoot(), port: settings.port, host, maxTries: 50 })
  } catch (err) {
    serviceError = err instanceof Error ? err.message : String(err)
  }
  broadcastState()
  return serviceStatus()
}

async function stopService(): Promise<ServiceStatus> {
  if (server) {
    const s = server
    server = null
    try {
      await s.close()
    } catch {
      /* 忽略 */
    }
  }
  serviceError = null
  broadcastState()
  return serviceStatus()
}

async function restartService(): Promise<ServiceStatus> {
  await stopService()
  return startService()
}

async function setServicePort(port: unknown): Promise<ServiceStatus> {
  const n = parsePort(port)
  if (n === null) return serviceStatus()
  if (n === settings.port) return serviceStatus()
  settings.port = n
  saveSettings()
  if (server) return restartService()
  broadcastState()
  return serviceStatus()
}

function updateSettings(patch: Partial<Settings>): void {
  const prev = { ...settings }
  if (patch.port !== undefined) {
    const p = parsePort(patch.port)
    if (p !== null) settings.port = p
  }
  if (typeof patch.autoLaunch === 'boolean') settings.autoLaunch = patch.autoLaunch
  if (typeof patch.allowLan === 'boolean') settings.allowLan = patch.allowLan
  if (typeof patch.closeToTray === 'boolean') settings.closeToTray = patch.closeToTray
  saveSettings()
  if (settings.autoLaunch !== prev.autoLaunch) applyAutoLaunch()
  const needRestart = !!server && (settings.allowLan !== prev.allowLan || settings.port !== prev.port)
  if (needRestart) {
    void restartService()
  } else {
    broadcastState()
  }
}

async function quitApp(): Promise<void> {
  if (isQuitting) return
  isQuitting = true
  await flushRendererDraft(mainWindow, 1500)
  await stopService()
  if (tray) {
    tray.destroy()
    tray = null
  }
  app.quit()
}

/* ---------------- 托盘 ---------------- */

function showTrayBalloon(title: string, content: string): void {
  if (!tray) return
  try {
    tray.displayBalloon({ iconType: 'info', title, content })
  } catch {
    /* 部分环境不支持气泡，忽略 */
  }
}

function refreshTray(): void {
  if (!tray) return
  const s = serviceStatus()
  const running = s.running
  try {
    tray.setImage(nativeImage.createFromPath(assetPath(running ? 'tray-on.png' : 'tray-off.png')))
  } catch {
    /* 忽略 */
  }
  tray.setToolTip(running ? `${APP_NAME} · 服务运行中 ${s.url ?? ''}` : `${APP_NAME} · 服务已关闭`)

  const menu = Menu.buildFromTemplate([
    { label: '打开轻文档', click: () => showMainWindow() },
    { type: 'separator' },
    { label: running ? `服务：运行中（端口 ${s.port}）` : '服务：已关闭', enabled: false },
    {
      label: '在浏览器打开站点',
      enabled: running && !!s.url,
      click: () => {
        if (s.url) void shell.openExternal(s.url)
      },
    },
    { label: '启动服务', visible: !running, click: () => void startService() },
    { label: '停止服务', visible: running, click: () => void stopService() },
    { label: '重启服务', visible: running, click: () => void restartService() },
    { label: '服务管理…', click: () => openPanel() },
    { type: 'separator' },
    {
      label: '开机自启',
      type: 'checkbox',
      checked: settings.autoLaunch,
      click: (item) => updateSettings({ autoLaunch: item.checked }),
    },
    { type: 'separator' },
    { label: `退出 ${APP_NAME}`, click: () => void quitApp() },
  ])
  tray.setContextMenu(menu)
}

function createTray(): void {
  tray = new Tray(nativeImage.createFromPath(assetPath('tray-off.png')))
  tray.setToolTip(APP_NAME)
  tray.on('click', () => showMainWindow())
  tray.on('double-click', () => showMainWindow())
  refreshTray()
}

/* ---------------- 窗口 ---------------- */

function createMainWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 960,
    minHeight: 600,
    title: APP_NAME,
    icon: assetPath('icon.png'),
    show: false,
    backgroundColor: '#f5f6f8',
    webPreferences: {
      preload: preloadPath('preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  })
  mainWindow.setMenuBarVisibility(false)
  mainWindow.once('ready-to-show', () => {
    mainWindow?.show()
  })
  mainWindow.on('close', (e) => {
    if (isQuitting) return
    e.preventDefault()
    if (settings.closeToTray) {
      if (closingToTray) return
      closingToTray = true
      // 先让渲染进程把防抖中的草稿落盘，再隐藏到托盘
      void flushRendererDraft(mainWindow, 800).finally(() => {
        closingToTray = false
        if (!mainWindow || mainWindow.isDestroyed()) return
        mainWindow.hide()
        if (!balloonShown) {
          balloonShown = true
          showTrayBalloon(APP_NAME, '程序仍在托盘运行，右键托盘图标可退出。')
        }
      })
    } else {
      void quitApp()
    }
  })
  mainWindow.on('closed', () => {
    mainWindow = null
  })
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) openLink(url)
    else if (/^mailto:/i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (url.startsWith('app://')) return
    event.preventDefault()
    if (/^https?:\/\//i.test(url)) openLink(url)
  })
  void mainWindow.loadURL('app://litedoc/index.html')
}

function showMainWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createMainWindow()
    return
  }
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
}

function openPanel(): void {
  if (panelWindow && !panelWindow.isDestroyed()) {
    panelWindow.show()
    panelWindow.focus()
    return
  }
  panelWindow = new BrowserWindow({
    width: 520,
    height: 680,
    minWidth: 460,
    minHeight: 560,
    title: '轻文档 · 服务管理',
    icon: assetPath('icon.png'),
    backgroundColor: '#f4f6fa',
    autoHideMenuBar: true,
    webPreferences: {
      preload: preloadPath('panel-preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  })
  panelWindow.setMenuBarVisibility(false)
  panelWindow.on('closed', () => {
    panelWindow = null
  })
  void panelWindow.loadFile(path.join(__dirname, 'panel.html'))
}

/** 语法说明窗口：内容由渲染进程生成 HTML 后经 IPC 传入，独立窗口展示 */
function openSyntaxHelp(html: string): void {
  if (helpWindow && !helpWindow.isDestroyed()) {
    helpWindow.show()
    helpWindow.focus()
    return
  }
  helpWindow = new BrowserWindow({
    width: 860,
    height: 840,
    minWidth: 480,
    minHeight: 420,
    title: '轻文档 · 语法说明',
    icon: assetPath('icon.png'),
    backgroundColor: '#f5f6f8',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })
  helpWindow.setMenuBarVisibility(false)
  helpWindow.once('ready-to-show', () => helpWindow?.show())
  helpWindow.on('closed', () => {
    helpWindow = null
  })
  void helpWindow.loadURL('data:text/html;charset=UTF-8,' + encodeURIComponent(html))
}

/** 应用内浏览窗口：加载外链，页面顶部由 browser-preload 注入“用默认浏览器打开”工具条 */
function openLink(rawUrl: string): void {
  let u: URL
  try {
    u = new URL(rawUrl)
  } catch {
    return
  }
  if (u.protocol === 'mailto:') {
    void shell.openExternal(u.href)
    return
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return

  const win = new BrowserWindow({
    width: 1100,
    height: 820,
    title: u.hostname,
    icon: assetPath('icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: preloadPath('browser-preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      partition: 'persist:litedoc-browse',
    },
  })
  win.setMenuBarVisibility(false)
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void win.loadURL(url)
    else if (/^mailto:/i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (event, url) => {
    try {
      const p = new URL(url).protocol
      if (p !== 'http:' && p !== 'https:') event.preventDefault()
    } catch {
      event.preventDefault()
    }
  })
  const sendUrl = (_e: unknown, url: string) => {
    if (!win.isDestroyed()) win.webContents.send('browser-bar:url', url)
  }
  win.webContents.on('did-navigate', sendUrl)
  win.webContents.on('did-navigate-in-page', sendUrl)
  void win.loadURL(u.href)
}

/* ---------------- 协议与 IPC ---------------- */

function registerAppProtocol(): void {
  const root = path.resolve(distRoot())
  protocol.handle('app', async (request) => {
    let rel = '/'
    try {
      rel = decodeURIComponent(new URL(request.url).pathname)
    } catch {
      return new Response('Bad Request', { status: 400 })
    }
    if (rel === '/' || rel === '') rel = '/index.html'
    const file = path.resolve(root, '.' + rel)
    if (file !== root && !file.startsWith(root + path.sep)) {
      return new Response('Forbidden', { status: 403 })
    }
    try {
      const data = await fs.promises.readFile(file)
      return new Response(new Uint8Array(data), {
        headers: { 'content-type': mimeOf(file), 'cache-control': 'no-cache' },
      })
    } catch {
      return new Response('Not Found', { status: 404 })
    }
  })
}

function registerIpc(): void {
  ipcMain.handle('doc:open', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    const options = {
      title: '打开文档',
      properties: ['openFile' as const],
      filters: [
        { name: 'HTML / Markdown 文档', extensions: ['html', 'htm', 'md', 'markdown'] },
        { name: '所有文件', extensions: ['*'] },
      ],
    }
    const res = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    if (res.canceled || !res.filePaths[0]) return null
    const p = res.filePaths[0]
    try {
      const content = await fs.promises.readFile(p, 'utf8')
      return { path: p, name: path.basename(p), content }
    } catch (err) {
      console.error('[LiteDoc] 读取文件失败：', err)
      return null
    }
  })

  ipcMain.handle(
    'doc:save',
    async (
      event,
      opts: { suggestedName: string; content: string; path?: string | null; forceDialog?: boolean; kind?: 'html' | 'md' },
    ) => {
      const win = BrowserWindow.fromWebContents(event.sender)
      let target = !opts.forceDialog && opts.path ? opts.path : null
      if (!target) {
        const isMd = opts.kind === 'md'
        const options = {
          title: isMd ? '导出 Markdown' : '保存文档',
          defaultPath: opts.forceDialog && opts.path ? opts.path : opts.suggestedName,
          filters: isMd
            ? [{ name: 'Markdown', extensions: ['md'] }]
            : [{ name: 'HTML 文档', extensions: ['html', 'htm'] }],
        }
        const res = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options)
        if (res.canceled || !res.filePath) return null
        target = res.filePath
      }
      try {
        await fs.promises.writeFile(target, opts.content, 'utf8')
        return { path: target, name: path.basename(target) }
      } catch (err) {
        console.error('[LiteDoc] 写入文件失败：', err)
        return null
      }
    },
  )

  ipcMain.handle('doc:export-pdf', async (event, opts: unknown) => {
    const payload = opts as { suggestedName?: unknown; html?: unknown } | null
    if (!payload || typeof payload.html !== 'string' || !payload.html) return null
    const win = BrowserWindow.fromWebContents(event.sender)
    const rawName = typeof payload.suggestedName === 'string' && payload.suggestedName.trim()
      ? payload.suggestedName.trim()
      : '未命名文档.pdf'
    const ensureExt = (p: string) => (/\.pdf$/i.test(p) ? p : `${p}.pdf`)
    const saveOptions = {
      title: '导出 PDF',
      defaultPath: ensureExt(rawName),
      filters: [{ name: 'PDF 文档', extensions: ['pdf'] }],
    }
    const res = win ? await dialog.showSaveDialog(win, saveOptions) : await dialog.showSaveDialog(saveOptions)
    if (res.canceled || !res.filePath) return null
    const target = ensureExt(res.filePath)
    const tmpHtml = path.join(
      app.getPath('temp'),
      `litedoc-pdf-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.html`,
    )
    let pdfWin: BrowserWindow | null = null
    try {
      await fs.promises.writeFile(tmpHtml, payload.html, 'utf8')
      pdfWin = new BrowserWindow({
        show: false,
        webPreferences: {
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
        },
      })
      pdfWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
      await pdfWin.loadFile(tmpHtml)
      await pdfWin.webContents.executeJavaScript(PRINT_READY_SCRIPT).catch(() => {})
      const pdf = await pdfWin.webContents.printToPDF({
        printBackground: true,
        pageSize: 'A4',
        margins: { top: 0.55, bottom: 0.55, left: 0.5, right: 0.5 },
        preferCSSPageSize: false,
      })
      await fs.promises.writeFile(target, pdf)
      return { path: target, name: path.basename(target) }
    } catch (err) {
      console.error('[LiteDoc] 导出 PDF 失败：', err)
      return null
    } finally {
      if (pdfWin && !pdfWin.isDestroyed()) pdfWin.destroy()
      fs.promises.unlink(tmpHtml).catch(() => {})
    }
  })

  ipcMain.handle('doc:read-relative', async (_event, basePath: unknown, relPath: unknown) => {
    if (typeof basePath !== 'string' || typeof relPath !== 'string') return null
    const baseDir = path.resolve(path.dirname(basePath))
    let rel = (relPath.split(/[?#]/)[0] ?? '').replace(/\\/g, '/')
    try {
      rel = decodeURIComponent(rel)
    } catch {
      /* 保留原样 */
    }
    rel = rel.replace(/^\.?\//, '')
    if (!rel || path.isAbsolute(rel) || /^[a-zA-Z]:/.test(rel)) return null
    const target = path.resolve(baseDir, rel)
    if (target !== baseDir && !target.startsWith(baseDir + path.sep)) return null
    try {
      const st = await fs.promises.stat(target)
      if (!st.isFile() || st.size > 80 * 1024 * 1024) return null
      const data = await fs.promises.readFile(target)
      return { name: path.basename(target), mime: mimeOf(target), base64: data.toString('base64') }
    } catch {
      return null
    }
  })

  ipcMain.on('link:open', (_event, url: string) => {
    if (typeof url === 'string') openLink(url)
  })
  ipcMain.handle('service:status', () => serviceStatus())
  ipcMain.handle('service:start', () => startService())
  ipcMain.handle('service:stop', () => stopService())
  ipcMain.handle('service:restart', () => restartService())
  ipcMain.handle('service:set-port', (_event, port: unknown) => setServicePort(port))
  ipcMain.on('panel:open', () => openPanel())
  ipcMain.on('help:syntax', (_event, html: unknown) => {
    if (typeof html === 'string' && html) openSyntaxHelp(html)
  })
  ipcMain.handle('panel:get-state', () => appState())
  ipcMain.handle('settings:set', (_event, patch: Partial<Settings>) => {
    if (patch && typeof patch === 'object') updateSettings(patch)
    return appState()
  })
  ipcMain.handle('app:open-external', (_event, url: string) => {
    if (typeof url === 'string' && /^https?:\/\//i.test(url)) void shell.openExternal(url)
  })
  ipcMain.handle('app:open-data-dir', () => shell.openPath(app.getPath('userData')))
  ipcMain.handle('app:show-main', () => showMainWindow())
  ipcMain.handle('app:quit', () => quitApp())

  ipcMain.on('browser-bar:action', (event, action: string, url: string) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (action === 'external' && typeof url === 'string' && /^https?:\/\//i.test(url)) {
      void shell.openExternal(url)
    } else if (action === 'close') {
      win?.close()
    }
  })
}

/* ---------------- 生命周期 ---------------- */

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true, codeCache: true },
  },
])

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  // 已有实例在运行：立即退出，由已运行实例负责提示
  app.quit()
} else {
  app.on('second-instance', () => {
    showMainWindow()
    if (mainWindow && !mainWindow.isDestroyed()) {
      void dialog.showMessageBox(mainWindow, {
        type: 'info',
        title: APP_NAME,
        message: '轻文档已在运行',
        detail: '已为你切换到已打开的窗口，无需重复启动。',
        buttons: ['知道了'],
      })
    } else {
      showTrayBalloon(APP_NAME, '轻文档已在运行，已为你切换到已打开的窗口。')
    }
  })

  app.whenReady().then(() => {
    app.setAppUserModelId(APP_ID)
    loadSettings()
    registerAppProtocol()
    registerIpc()
    applyAutoLaunch()
    createTray()
    createMainWindow()
    if (process.env.LITEDOC_SMOKE) runSmokeTest()
  })

  // 关闭所有窗口不退出：常驻托盘
  app.on('window-all-closed', () => {
    /* 保持在托盘运行 */
  })
  app.on('before-quit', () => {
    isQuitting = true
  })
  app.on('will-quit', () => {
    if (server) {
      const s = server
      server = null
      void s.close().catch(() => {})
    }
  })
}

/** 自动化冒烟自检：LITEDOC_SMOKE=1 启动，验证渲染环境后输出 JSON 并退出 */
function runSmokeTest(): void {
  const win = mainWindow
  if (!win) return
  win.webContents.once('did-finish-load', async () => {
    try {
      const result = await win.webContents.executeJavaScript(`(async () => {
        const out = {}
        out.origin = location.origin
        out.title = document.title
        out.hasApp = !!document.querySelector('#app')?.children.length
        try {
          localStorage.setItem('smoke', '1')
          out.localStorage = localStorage.getItem('smoke') === '1'
        } catch (e) { out.localStorage = 'ERR ' + e }
        try {
          await new Promise((resolve, reject) => {
            const req = indexedDB.open('smoke-db', 1)
            req.onupgradeneeded = () => req.result.createObjectStore('s')
            req.onerror = () => reject(req.error)
            req.onsuccess = () => { req.result.close(); resolve(null) }
          })
          out.indexedDB = true
        } catch (e) { out.indexedDB = 'ERR ' + e }
        try {
          const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('x'))
          out.cryptoSubtle = buf.byteLength === 32
        } catch (e) { out.cryptoSubtle = 'ERR ' + e }
        out.bridge = typeof window.litedoc === 'object' && window.litedoc?.isDesktop === true
        return out
      })()`)
      const status = await startService()
      const stopped = await stopService()
      const line = '[SMOKE] ' + JSON.stringify({ renderer: result, service: status, stopped: stopped.running })
      console.log(line)
      const outFile = process.env.LITEDOC_SMOKE_OUT
      if (outFile) fs.writeFileSync(outFile, line, 'utf8')
    } catch (err) {
      console.log('[SMOKE-ERR] ' + String(err))
      const outFile = process.env.LITEDOC_SMOKE_OUT
      if (outFile) fs.writeFileSync(outFile, '[SMOKE-ERR] ' + String(err), 'utf8')
    }
    isQuitting = true
    app.exit(0)
  })
  // 强制显示窗口失败也不阻塞：加载完就测
}