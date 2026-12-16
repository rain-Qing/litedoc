#!/usr/bin/env node
/**
 * 极简 Web 服务形态：托管 dist/，用浏览器打开使用。
 * 用法：npm run serve [-- --port 43117] [--lan]
 */
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'
import { fileURLToPath } from 'node:url'
import { startStaticServer } from '../shared/staticServer.mjs'

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const distDir = path.join(projectRoot, 'dist')

if (!fs.existsSync(path.join(distDir, 'index.html'))) {
  console.error('未找到 dist/index.html，请先执行 npm run build')
  process.exit(1)
}

const args = process.argv.slice(2)
let port = Number(process.env.PORT ?? 43117)
let lan = args.includes('--lan')
for (let i = 0; i < args.length; i++) {
  if ((args[i] === '--port' || args[i] === '-p') && args[i + 1]) port = Number(args[i + 1])
  if (args[i].startsWith('--port=')) port = Number(args[i].slice('--port='.length))
}
if (!Number.isInteger(port) || port < 0 || port > 65535) {
  console.error(`端口无效：${port}（应为 0–65535 的整数）`)
  process.exit(1)
}

let handle
try {
  handle = await startStaticServer({ root: distDir, port, host: lan ? '0.0.0.0' : '127.0.0.1', maxTries: 50 })
} catch (err) {
  console.error('启动服务失败：', err?.message ?? err)
  process.exit(1)
}

if (port !== 0 && handle.port !== port) {
  console.log(`端口 ${port} 已被占用，已改用 ${handle.port}`)
}
console.log(`轻文档 LiteDoc 已启动：${handle.url}`)
if (lan) {
  for (const addrs of Object.values(os.networkInterfaces())) {
    for (const a of addrs ?? []) {
      if (a.family === 'IPv4' && !a.internal) console.log(`局域网访问：http://${a.address}:${handle.port}/`)
    }
  }
}
console.log('按 Ctrl+C 停止服务')

let closing = false
async function shutdown() {
  if (closing) return
  closing = true
  await handle.close()
  process.exit(0)
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)