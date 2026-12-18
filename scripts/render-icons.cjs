/**
 * 使用 Electron/Chromium 将 build/icon.svg 栅格化为 PNG/ICO。
 * 运行：npm run icon
 *
 * 产物：
 * - build/icon.png：256×256 应用图标
 * - build/icon.ico：Windows 主程序/安装包多尺寸图标
 * - build/tray.ico：Windows 托盘多尺寸图标
 * - public/favicon.ico：浏览器 favicon
 *
 * 注意：每个尺寸都用 Chromium 在目标尺寸下直接矢量栅格化（页面内 canvas 绘制 SVG），
 * 不要从 256px 位图缩放，否则小尺寸帧的圆角会出现发黑毛边，任务栏显示像“多出一块”。
 */
const { app, BrowserWindow } = require('electron')
const fs = require('node:fs')
const path = require('node:path')

const root = path.resolve(__dirname, '..')
const buildDir = path.join(root, 'build')
const publicDir = path.join(root, 'public')
const iconSvg = fs.readFileSync(path.join(buildDir, 'icon.svg'), 'utf8')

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

/** 用页面内 canvas 把 SVG 矢量按目标像素尺寸直接栅格化，返回 { size: pngBuffer } */
async function rasterize(win, sizes) {
  const result = await win.webContents.executeJavaScript(`(async () => {
    const sizes = ${JSON.stringify(sizes)};
    const svg = ${JSON.stringify(iconSvg)};
    const img = new Image();
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    await img.decode();
    const out = {};
    for (const s of sizes) {
      const c = document.createElement('canvas');
      c.width = s;
      c.height = s;
      const ctx = c.getContext('2d');
      ctx.clearRect(0, 0, s, s);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, s, s);
      out[s] = c.toDataURL('image/png').split(',')[1];
    }
    return out;
  })()`)
  const map = new Map()
  for (const s of sizes) map.set(s, Buffer.from(result[s], 'base64'))
  return map
}

function icoFrom(map, sizes) {
  return encodeIco(sizes.map((size) => ({ size, png: map.get(size) })))
}

app.commandLine.appendSwitch('force-device-scale-factor', '1')
app.disableHardwareAcceleration()

app.whenReady().then(async () => {
  try {
    fs.mkdirSync(publicDir, { recursive: true })

    const win = new BrowserWindow({
      width: 256,
      height: 256,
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
    const html = `<!doctype html><html><head><meta charset="utf-8" /></head><body style="margin:0;background:transparent"></body></html>`
    await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html))
    await sleep(200)

    const allSizes = [16, 20, 24, 32, 48, 64, 128, 256]
    const frames = await rasterize(win, allSizes)

    fs.writeFileSync(path.join(buildDir, 'icon.png'), frames.get(256))
    fs.writeFileSync(path.join(buildDir, 'icon.ico'), icoFrom(frames, [16, 24, 32, 48, 64, 128, 256]))
    fs.writeFileSync(path.join(buildDir, 'tray.ico'), icoFrom(frames, [16, 20, 24, 32]))
    fs.writeFileSync(path.join(publicDir, 'favicon.ico'), icoFrom(frames, [16, 32, 48]))

    if (!win.isDestroyed()) win.destroy()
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