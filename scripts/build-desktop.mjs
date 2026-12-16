/**
 * 打包桌面版（electron-builder），默认走 npmmirror 镜像。
 * 用法：node scripts/build-desktop.mjs [--dir] [--win]
 */
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(import.meta.url)

process.env.ELECTRON_MIRROR ??= 'https://npmmirror.com/mirrors/electron/'
process.env.ELECTRON_BUILDER_BINARIES_MIRROR ??= 'https://npmmirror.com/mirrors/electron-builder-binaries/'

let cli
try {
  cli = require.resolve('electron-builder/cli.js')
} catch {
  cli = require.resolve('electron-builder/out/cli/cli.js')
}

const args = process.argv.slice(2)
const pass = args.length ? args : ['--win']
const res = spawnSync(process.execPath, [cli, ...pass], { cwd: root, stdio: 'inherit', env: process.env })
process.exit(res.status ?? 1)