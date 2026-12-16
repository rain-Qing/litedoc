/**
 * 编译 Electron 主进程与 preload 到 dist-electron/（CommonJS），并复制面板页面。
 */
import { build } from 'esbuild'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const outdir = path.join(root, 'dist-electron')
fs.mkdirSync(outdir, { recursive: true })

const common = {
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node20',
  external: ['electron'],
  absWorkingDir: root,
  logLevel: 'warning',
}

const entries = [
  ['electron/main.ts', 'main.cjs'],
  ['electron/preload.ts', 'preload.cjs'],
  ['electron/browser-preload.ts', 'browser-preload.cjs'],
  ['electron/panel-preload.ts', 'panel-preload.cjs'],
]

for (const [entry, out] of entries) {
  await build({ ...common, entryPoints: [entry], outfile: path.join('dist-electron', out) })
  console.log(`built ${out}`)
}

fs.copyFileSync(path.join(root, 'electron/panel.html'), path.join(outdir, 'panel.html'))
console.log('copied panel.html')