// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import net from 'node:net'
import { startStaticServer } from '../shared/staticServer.mjs'

let tmpDir = ''
let handle: Awaited<ReturnType<typeof startStaticServer>> | null = null

beforeAll(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'litedoc-serve-'))
  fs.writeFileSync(path.join(tmpDir, 'index.html'), '<!doctype html><title>lite</title>')
  fs.mkdirSync(path.join(tmpDir, 'assets'))
  fs.writeFileSync(path.join(tmpDir, 'assets', 'app.js'), 'console.log(1)')
})

afterAll(async () => {
  if (handle) await handle.close()
  fs.rmSync(tmpDir, { recursive: true, force: true })
})

function occupyPort(port: number): Promise<net.Server> {
  return new Promise((resolve, reject) => {
    const s = net.createServer()
    s.once('error', reject)
    s.listen(port, '127.0.0.1', () => resolve(s))
  })
}

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = net.createServer()
    s.once('error', reject)
    s.listen(0, '127.0.0.1', () => {
      const addr = s.address()
      const port = typeof addr === 'object' && addr ? addr.port : 0
      s.close(() => resolve(port))
    })
  })
}

describe('shared/staticServer', () => {
  it('托管 index.html 与静态资源并返回正确 MIME', async () => {
    handle = await startStaticServer({ root: tmpDir, port: 0 })
    expect(handle.port).toBeGreaterThan(0)

    const index = await fetch(handle.url)
    expect(index.status).toBe(200)
    expect(index.headers.get('content-type')).toContain('text/html')
    expect(await index.text()).toContain('<title>lite</title>')

    const js = await fetch(`${handle.url}assets/app.js`)
    expect(js.status).toBe(200)
    expect(js.headers.get('content-type')).toContain('text/javascript')
    expect(await js.text()).toBe('console.log(1)')
  })

  it('无扩展名路径回退 index.html，缺失文件 404，禁止路径穿越', async () => {
    if (!handle) handle = await startStaticServer({ root: tmpDir, port: 0 })
    const fallback = await fetch(`${handle.url}some/route`)
    expect(fallback.status).toBe(200)
    expect(await fallback.text()).toContain('<title>lite</title>')

    const missing = await fetch(`${handle.url}assets/nope.js`)
    expect(missing.status).toBe(404)

    const evil = await fetch(`${handle.url}%2e%2e/%2e%2e/package.json`)
    expect([403, 404]).toContain(evil.status)
  })

  it('端口被占用时自动递增到下一个可用端口', async () => {
    const busyPort = await getFreePort()
    const blocker = await occupyPort(busyPort)
    try {
      const h2 = await startStaticServer({ root: tmpDir, port: busyPort, maxTries: 20 })
      expect(h2.port).toBeGreaterThan(busyPort)
      expect(h2.port).toBeLessThanOrEqual(busyPort + 20)
      const res = await fetch(h2.url)
      expect(res.status).toBe(200)
      await h2.close()
    } finally {
      await new Promise<void>((resolve) => blocker.close(() => resolve()))
    }
  })

  it('close 后端口释放，可再次监听', async () => {
    const h3 = await startStaticServer({ root: tmpDir, port: 0 })
    const port = h3.port
    await h3.close()
    const h4 = await startStaticServer({ root: tmpDir, port, maxTries: 0 })
    expect(h4.port).toBe(port)
    await h4.close()
  })
})