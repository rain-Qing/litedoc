/**
 * 使用 Electron/Chromium 将 build/icon.svg 栅格化为 PNG/ICO。
 * 运行：npm run icon
 *
 * 产物：
 * - build/icon.png：256×256 应用图标
 * - build/icon.ico：Windows 主程序/安装包多尺寸图标（256 为 PNG，其余为 32 位 BMP 帧）
 * - build/tray.ico：Windows 托盘多尺寸图标
 * - public/favicon.ico：浏览器 favicon
 *
 * 注意：
 * 1. 每个尺寸都用 Chromium 在目标像素尺寸下直接矢量栅格化，不能从 256px 位图缩放。
 * 2. 小尺寸帧必须编码为 32 位 BMP（BITMAPINFOHEADER + BGRA + AND 掩码），不要用 PNG 压缩帧：
 *    Windows 任务栏对 PNG 压缩的 ICO 小帧 alpha 处理不一致，圆角边缘会被画成发黑/缺口。
 * 3. 全透明像素的 RGB 用图标底色回填，避免某些过滤算法按非预乘 alpha 采样时把透明黑混进边缘。
 */
const { app, BrowserWindow } = require('electron')
const fs = require('node:fs')
const path = require('node:path')

const root = path.resolve(__dirname, '..')
const buildDir = path.join(root, 'build')
const publicDir = path.join(root, 'public')
const iconSvg = fs.readFileSync(path.join(buildDir, 'icon.svg'), 'utf8')
/** 透明像素回填色：图标底色（雾蓝） */
const BLEED = [120, 148, 176]

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** 32 位 BMP（DIB）帧：BITMAPINFOHEADER + 自底向上 BGRA + 1bpp AND 掩码 */
function encodeDib(size, rgba) {
  const maskRowSize = Math.ceil(size / 32) * 4
  const xorSize = size * size * 4
  const andSize = maskRowSize * size
  const header = Buffer.alloc(40)
  header.writeUInt32LE(40, 0)
  header.writeInt32LE(size, 4)
  header.writeInt32LE(size * 2, 8) // XOR + AND 合计高度
  header.writeUInt16LE(1, 12)
  header.writeUInt16LE(32, 14)
  header.writeUInt32LE(0, 16) // BI_RGB
  header.writeUInt32LE(xorSize + andSize, 20)

  const xor = Buffer.alloc(xorSize)
  const and = Buffer.alloc(andSize)
  for (let y = 0; y < size; y++) {
    const srcY = size - 1 - y
    for (let x = 0; x < size; x++) {
      const si = (srcY * size + x) * 4
      const di = (y * size + x) * 4
      const a = rgba[si + 3]
      let r = rgba[si]
      let g = rgba[si + 1]
      let b = rgba[si + 2]
      if (a === 0) {
        r = BLEED[0]
        g = BLEED[1]
        b = BLEED[2]
        and[y * maskRowSize + (x >> 3)] |= 0x80 >> (x & 7)
      }
      xor[di] = b
      xor[di + 1] = g
      xor[di + 2] = r
      xor[di + 3] = a
    }
  }
  return Buffer.concat([header, xor, and])
}

function encodeIco(entries) {
  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(entries.length, 4)

  const dir = Buffer.alloc(16 * entries.length)
  let offset = 6 + dir.length

  entries.forEach(({ size, data }, i) => {
    const o = i * 16
    dir[o] = size >= 256 ? 0 : size
    dir[o + 1] = size >= 256 ? 0 : size
    dir[o + 2] = 0
    dir[o + 3] = 0
    dir.writeUInt16LE(1, o + 4)
    dir.writeUInt16LE(32, o + 6)
    dir.writeUInt32LE(data.length, o + 8)
    dir.writeUInt32LE(offset, o + 12)
    offset += data.length
  })

  return Buffer.concat([header, dir, ...entries.map((entry) => entry.data)])
}

/** 用页面内 canvas 把 SVG 矢量按目标像素尺寸直接栅格化，返回各尺寸 RGBA 原始字节与 256px PNG */
async function rasterize(win, sizes) {
  const result = await win.webContents.executeJavaScript(`(async () => {
    const sizes = ${JSON.stringify(sizes)};
    const svg = ${JSON.stringify(iconSvg)};
    const img = new Image();
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    await img.decode();
    const raw = {};
    let png256 = '';
    for (const s of sizes) {
      const c = document.createElement('canvas');
      c.width = s;
      c.height = s;
      const ctx = c.getContext('2d');
      ctx.clearRect(0, 0, s, s);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, s, s);
      const bytes = ctx.getImageData(0, 0, s, s).data;
      let bin = '';
      const chunk = 0x8000;
      for (let i = 0; i < bytes.length; i += chunk) {
        bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
      }
      raw[s] = btoa(bin);
      if (s === 256) png256 = c.toDataURL('image/png').split(',')[1];
    }
    return { raw, png256 };
  })()`)
  const rawMap = new Map()
  for (const s of sizes) rawMap.set(s, Buffer.from(result.raw[s], 'base64'))
  return { rawMap, png256: Buffer.from(result.png256, 'base64') }
}

function icoFrom(frames, sizes) {
  return encodeIco(
    sizes.map((size) => ({
      size,
      // 256 用 PNG 压缩；其余小尺寸用 BMP 帧，保证 Windows 任务栏圆角渲染正确
      data: size >= 256 ? frames.png256 : encodeDib(size, frames.rawMap.get(size)),
    })),
  )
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

    fs.writeFileSync(path.join(buildDir, 'icon.png'), frames.png256)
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