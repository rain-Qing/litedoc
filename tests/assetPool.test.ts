import { describe, expect, it } from 'vitest'
import { AssetPool, bytesToBase64, parseDataUri } from '../src/core/assetPool'

const HELLO_B64 = 'aGVsbG8=' // "hello"
const PNG_URI = 'data:image/png;base64,' + HELLO_B64

describe('parseDataUri', () => {
  it('解析带参数的 data URI', () => {
    expect(parseDataUri('data:image/png;charset=utf-8;base64,AAAA')).toEqual({
      mime: 'image/png',
      base64: 'AAAA',
    })
  })

  it('非 data URI 返回 null', () => {
    expect(parseDataUri('https://example.com/a.png')).toBeNull()
    expect(parseDataUri('blob:http://localhost/abc')).toBeNull()
  })
})

describe('AssetPool', () => {
  it('addDataUri 生成 blobUrl，srcToDataUri 可还原为原始 data URI', async () => {
    const pool = new AssetPool()
    const asset = await pool.addDataUri(PNG_URI)
    expect(asset).not.toBeNull()
    expect(pool.size).toBe(1)
    expect(asset!.mime).toBe('image/png')
    expect(asset!.size).toBe(5)
    expect(asset!.blobUrl.startsWith('blob:')).toBe(true)
    expect(pool.srcToDataUri(asset!.blobUrl)).toBe(PNG_URI)
    pool.dispose()
  })

  it('相同内容只存一份（按内容哈希去重）', async () => {
    const pool = new AssetPool()
    const a = await pool.addDataUri(PNG_URI)
    const b = await pool.addDataUri(PNG_URI)
    expect(a!.id).toBe(b!.id)
    expect(a!.blobUrl).toBe(b!.blobUrl)
    expect(pool.size).toBe(1)
  })

  it('不同 mime 相同字节视为不同资源', async () => {
    const pool = new AssetPool()
    const a = await pool.addBase64('image/png', HELLO_B64)
    const b = await pool.addBase64('audio/mpeg', HELLO_B64)
    expect(a.id).not.toBe(b.id)
    expect(pool.size).toBe(2)
    expect(pool.totalBytes()).toBe(10)
  })

  it('addBlob 与 addBase64 结果一致', async () => {
    const pool = new AssetPool()
    const a = await pool.addBlob(new Blob(['hello'], { type: 'text/plain' }))
    const b = await pool.addBase64('text/plain', HELLO_B64)
    expect(a.id).toBe(b.id)
    expect(a.base64).toBe(HELLO_B64)
    expect(pool.size).toBe(1)
  })

  it('外部 URL 与未知 blob 不改写；data: 原样穿透', () => {
    const pool = new AssetPool()
    expect(pool.srcToDataUri('https://example.com/a.png')).toBeNull()
    expect(pool.srcToDataUri('blob:unknown')).toBeNull()
    expect(pool.srcToDataUri('data:image/webp;base64,AAAA')).toBe('data:image/webp;base64,AAAA')
  })

  it('bytesToBase64 与 base64ToBytes 可逆（含跨 32KB 分块）', async () => {
    const bytes = new Uint8Array(70000)
    for (let i = 0; i < bytes.length; i++) bytes[i] = i % 256
    const b64 = bytesToBase64(bytes)
    const pool = new AssetPool()
    const a = await pool.addBase64('application/octet-stream', b64)
    expect(a.size).toBe(70000)
    expect(await pool.addBlob(new Blob([bytes]))).toBeDefined()
  })

  it('deleteUnused 只删除未引用资源并解除 blob 映射', async () => {
    const pool = new AssetPool()
    const a = await pool.addBase64('image/png', HELLO_B64)
    const b = await pool.addBase64('audio/mpeg', HELLO_B64)
    const removed = pool.deleteUnused([a.id])
    expect(removed).toEqual([b.id])
    expect(pool.size).toBe(1)
    expect(pool.idOfBlobUrl(b.blobUrl)).toBeNull()
    expect(pool.srcToDataUri(a.blobUrl)).toBe(PNG_URI)
  })

  it('dispose 后清空', async () => {
    const pool = new AssetPool()
    await pool.addDataUri(PNG_URI)
    pool.dispose()
    expect(pool.size).toBe(0)
    expect(pool.all()).toEqual([])
  })
})