/**
 * 使用 Electron/Chromium 将 build/icon.svg 栅格化为 PNG/ICO。
 * 运行：npm run icon
 *
 * 产物：
 * - build/icon.png：256×256 应用图标
 * - build/icon.ico：Windows 主程序/安装包多尺寸图标
 * - build/tray.ico：Windows 托盘多尺寸图标
 * - public/favicon.ico：浏览器 favicon
 */
const { app, BrowserWindow, nativeImage } = require('electron')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const root = path.resolve(__dirname, '..')
const buildDir = path.join(root, 'build')
const publicDir = path.join(root, 'public')
const iconSvg = fs.readFileSync(path.join(buildDir, 'icon.svg'), 'utf8')
const htmlFile = path.join(os.tmpdir(), 'litedoc-icon-render.html')

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function encodeIco(entries) {
  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(entries.length, 4)

  const dir = Buffer.alloc(16 * entries.length)
  let offset = 6 + dir.length

  entries.forEach(({ size, png }, i) => {
    const o = i * 16
    dir[o] = size >= 256 ? 0 : size
    dir[o + 1] = size >= 256 ? 0 : size
    dir[o + 2] = 0
    dir[o + 3] = 0
    dir.writeUInt16LE(1, o + 4)
    dir.writeUInt16LE(32, o + 6)
    dir.writeUInt32LE(png.length, o + 8)
    dir.writeUInt32LE(offset, o + 12)
    offset += png.length
  })

  return Buffer.concat([header, dir, ...entries.map((entry) => entry.png)])
}

async function renderPng(size) {
  const win = new BrowserWindow({
    width: size,
    height: size,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    webPreferences: {
      offscreen: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  })

  let painted = null
  win.webContents.on('paint', (_event, _dirty, image) => {
    if (!painted || painted.isEmpty()) painted = image
  })

  const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  html, body {
    margin: 0;
    padding: 0;
    width: ${size}px;
    height: ${size}px;
    overflow: hidden;
    background: transparent;
  }
  svg { display: block; width: ${size}px; height: ${size}px; }
</style>
</head>
<body>${iconSvg}</body>
</html>`

  try {
    fs.writeFileSync(htmlFile, html, 'utf8')
    await win.loadFile(htmlFile)
    await sleep(250)

    let image = null
    try {
      image = await win.webContents.capturePage()
    } catch {
      image = null
    }
    if ((!image || image.isEmpty()) && painted) image = painted
    if (!image || image.isEmpty()) throw new Error(`render ${size}px failed`)

    const actual = image.getSize()
    if (actual.width !== size || actual.height !== size) {
      image = image.resize({ width: size, height: size, quality: 'best' })
    }
    return image.toPNG()
  } finally {
    if (!win.isDestroyed()) win.destroy()
  }
}

function pngAt(source, size) {
  return source.resize({ width: size, height: size, quality: 'best' }).toPNG()
}

function renderIco(source, sizes) {
  return encodeIco(sizes.map((size) => ({ size, png: pngAt(source, size) })))
}

app.commandLine.appendSwitch('force-device-scale-factor', '1')
app.disableHardwareAcceleration()

app.whenReady().then(async () => {
  try {
    fs.mkdirSync(publicDir, { recursive: true })

    const icon256 = await renderPng(256)
    fs.writeFileSync(path.join(buildDir, 'icon.png'), icon256)

    const source = nativeImage.createFromBuffer(icon256)
    const appIco = renderIco(source, [16, 24, 32, 48, 64, 128, 256])
    fs.writeFileSync(path.join(buildDir, 'icon.ico'), appIco)

    const trayIco = renderIco(source, [16, 20, 24, 32])
    fs.writeFileSync(path.join(buildDir, 'tray.ico'), trayIco)

    const faviconIco = renderIco(source, [16, 32, 48])
    fs.writeFileSync(path.join(publicDir, 'favicon.ico'), faviconIco)

    console.log('icons written: build/icon.png, build/icon.ico, build/tray.ico, public/favicon.ico')
    app.exit(0)
  } catch (error) {
    console.error(error)
    app.exit(1)
  }
})

setTimeout(() => {
  console.error('icon render timeout')
  app.exit(1)
}, 30000)
