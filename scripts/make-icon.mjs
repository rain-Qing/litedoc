/**
 * 生成应用/托盘图标（纯 Node 手写 PNG + ICO，无外部依赖）。
 * 产物：build/icon.png（256）、build/icon.ico（16/32/48/256）、build/tray-on.png、build/tray-off.png
 */
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const outDir = path.join(root, 'build')
fs.mkdirSync(outDir, { recursive: true })

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length, 0)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body), 0)
  return Buffer.concat([len, body, crc])
}

function encodePng(size, rgba) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  const raw = Buffer.alloc((size * 4 + 1) * size)
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4)
  }
  const idat = zlib.deflateSync(raw, { level: 9 })
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))])
}

const inRect = (x, y, x0, y0, x1, y1) => x >= x0 && x <= x1 && y >= y0 && y <= y1

function inRoundRect(x, y, x0, y0, x1, y1, r) {
  if (x < x0 || x > x1 || y < y0 || y > y1) return false
  const cx = x < x0 + r ? x0 + r : x > x1 - r ? x1 - r : x
  const cy = y < y0 + r ? y0 + r : y > y1 - r ? y1 - r : y
  if (x === cx || y === cy) return true
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r
}

const lerp = (a, b, t) => a + (b - a) * t

function sample(x, y, palette) {
  // 返回 [r,g,b,a] 0..255，坐标 0..1
  const [c1, c2, accent] = palette
  if (!inRoundRect(x, y, 0.04, 0.04, 0.96, 0.96, 0.22)) return null
  const t = Math.min(1, Math.max(0, (x + y - 0.08) / 1.84))
  let r = lerp(c1[0], c2[0], t)
  let g = lerp(c1[1], c2[1], t)
  let b = lerp(c1[2], c2[2], t)
  // 字母 L
  const inL = inRect(x, y, 0.3, 0.24, 0.42, 0.77) || inRect(x, y, 0.3, 0.65, 0.73, 0.77)
  if (inL) {
    r = 255
    g = 255
    b = 255
  }
  // 右上角高亮条
  if (accent && inRoundRect(x, y, 0.48, 0.3, 0.73, 0.39, 0.045)) {
    r = accent[0]
    g = accent[1]
    b = accent[2]
  }
  return [r, g, b, 255]
}

function render(size, palette) {
  const buf = Buffer.alloc(size * size * 4)
  const SS = size <= 48 ? 4 : 2
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0
      let g = 0
      let b = 0
      let a = 0
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const x = (px + (sx + 0.5) / SS) / size
          const y = (py + (sy + 0.5) / SS) / size
          const c = sample(x, y, palette)
          if (c) {
            r += c[0]
            g += c[1]
            b += c[2]
            a += 255
          }
        }
      }
      const n = SS * SS
      const idx = (py * size + px) * 4
      if (a > 0) {
        const coverage = a / 255
        buf[idx] = Math.round(r / coverage)
        buf[idx + 1] = Math.round(g / coverage)
        buf[idx + 2] = Math.round(b / coverage)
        buf[idx + 3] = Math.round((a / n))
      }
    }
  }
  return encodePng(size, buf)
}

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
  return Buffer.concat([header, dir, ...entries.map((e) => e.png)])
}

const ON = [
  [79, 140, 255],
  [37, 99, 235],
  [255, 176, 32],
]
const OFF = [
  [154, 164, 178],
  [107, 114, 128],
  null,
]

const iconPng = render(256, ON)
fs.writeFileSync(path.join(outDir, 'icon.png'), iconPng)
fs.writeFileSync(path.join(outDir, 'tray-on.png'), render(32, ON))
fs.writeFileSync(path.join(outDir, 'tray-off.png'), render(32, OFF))
const ico = encodeIco([16, 32, 48, 256].map((size) => ({ size, png: render(size, ON) })))
fs.writeFileSync(path.join(outDir, 'icon.ico'), ico)
console.log('icons written to build/')