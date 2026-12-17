import { describe, expect, it } from 'vitest'
import { AssetPool } from '../src/core/assetPool'
import {
  DOC_GENERATOR,
  DRAFT_ASSET_PREFIX,
  exportDocument,
  exportDraftDocument,
  importDocument,
  inlineAssets,
} from '../src/core/documentFile'

const IMG_B64 = 'aGVsbG8='
const AUDIO_B64 = 'SUQzAAAA'
const VIDEO_B64 = 'AAAAIGZ0eXA='
const POSTER_B64 = 'cG9zdGVy'

async function makePool() {
  const pool = new AssetPool()
  const img = await pool.addBase64('image/png', IMG_B64)
  const audio = await pool.addBase64('audio/mpeg', AUDIO_B64)
  const video = await pool.addBase64('video/mp4', VIDEO_B64)
  const poster = await pool.addBase64('image/webp', POSTER_B64)
  return { pool, img, audio, video, poster }
}

describe('single-file document round trip', () => {
  it('export 内联 data URI、不残留 blob: 引用', async () => {
    const { pool, img } = await makePool()
    const bodyHtml = `<h1>标题</h1>\n<p>正文 <img src="${img.blobUrl}" alt="图" width="480"></p>`
    const out = exportDocument({ title: '我的文档', bodyHtml, pool })

    expect(out).toContain(`<meta name="generator" content="${DOC_GENERATOR}">`)
    expect(out).toContain('<article class="ld-doc" data-version="1">')
    expect(out).toContain(`data:image/png;base64,${IMG_B64}`)
    expect(out).not.toContain('blob:')
    expect(out).toContain('<title>我的文档</title>')
    expect(out).toContain('<style>')
    expect(out).toContain('<script>')
  })

  it('标题中的特殊字符被转义', async () => {
    const { pool } = await makePool()
    const out = exportDocument({ title: 'a<b>&"c"', bodyHtml: '<p>x</p>', pool })
    expect(out).toContain('<title>a&lt;b&gt;&amp;&quot;c&quot;</title>')
  })

  it('导入后再导出得到逐字节相同的文件', async () => {
    const { pool, img, audio, video, poster } = await makePool()
    const bodyHtml = [
      '<h1>标题</h1>',
      `<p>正文 <strong>加粗</strong> <img src="${img.blobUrl}" alt="图" width="480"></p>`,
      `<audio controls="" preload="metadata" src="${audio.blobUrl}"></audio>`,
      `<video controls="" playsinline="" preload="metadata" poster="${poster.blobUrl}" src="${video.blobUrl}"></video>`,
    ].join('\n')

    const out1 = exportDocument({ title: '往返测试 <T>', bodyHtml, pool })

    const pool2 = new AssetPool()
    const imported = await importDocument(out1, pool2)

    expect(imported.title).toBe('往返测试 <T>')
    expect(imported.editable).toBe(true)
    expect(pool2.size).toBe(4)
    // 正文里的媒体已换回 blob: URL（happy-dom 的 blob URL 形如 blob:nodedata:...，故按 data:MIME 匹配）
    expect(imported.bodyHtml).toContain('blob:')
    expect(imported.bodyHtml).not.toMatch(/data:(image|audio|video)\//)
    // 资源字节不丢
    expect(pool2.srcToDataUri(pool2.all()[0].blobUrl)).not.toBeNull()

    const out2 = exportDocument({ title: imported.title, bodyHtml: imported.bodyHtml, pool: pool2 })
    expect(out2).toBe(out1)
  })

  it('同一资源多次出现时按资源池去重：只导入被引用的资源且仅存一份', async () => {
    const { pool, img } = await makePool()
    const bodyHtml = `<p><img src="${img.blobUrl}"><img src="${img.blobUrl}"></p>`
    const out = exportDocument({ title: 't', bodyHtml, pool })
    const pool2 = new AssetPool()
    const imported = await importDocument(out, pool2)
    expect(pool2.size).toBe(1)
    expect(imported.bodyHtml).toContain(pool2.all()[0].blobUrl)
    expect(imported.bodyHtml).not.toMatch(/data:(image|audio|video)\//)
  })

  it('导入非 LiteDoc 的普通 HTML：不可编辑标记、脚本被移除', async () => {
    const pool = new AssetPool()
    const html =
      '<!doctype html><html><head><title>外来的</title></head><body><h1>Hi</h1><script>alert(1)</script><p>正文</p></body></html>'
    const imported = await importDocument(html, pool)
    expect(imported.editable).toBe(false)
    expect(imported.title).toBe('外来的')
    expect(imported.bodyHtml).not.toContain('script')
    expect(imported.bodyHtml).not.toContain('alert')
    expect(imported.bodyHtml).toContain('<h1>Hi</h1>')
    expect(pool.size).toBe(0)
  })

  it('inlineAssets 保留外部 http 链接不改写', async () => {
    const { pool } = await makePool()
    const html = '<p><img src="https://example.com/a.png" alt="外链"></p>'
    expect(inlineAssets(html, pool)).toBe(html)
  })

  it('顶层块按行输出', async () => {
    const { pool } = await makePool()
    const html = '<h1>A</h1><p>B</p><ul><li>C</li></ul>'
    expect(inlineAssets(html, pool)).toBe('<h1>A</h1>\n<p>B</p>\n<ul><li>C</li></ul>')
  })

  it('草稿序列化：媒体写成 ldasset 占位，不展开 base64，只列出被引用的资源 id', async () => {
    const { pool, img, video, poster } = await makePool()
    const bodyHtml = [
      `<p><img src="${img.blobUrl}" alt="图"></p>`,
      `<video poster="${poster.blobUrl}" src="${video.blobUrl}"></video>`,
      `<img src="https://example.com/a.png">`,
    ].join('\n')
    const { html, assetIds } = exportDraftDocument({ title: '草稿 <T>', bodyHtml, pool })
    expect(html).toContain('<title>草稿 &lt;T&gt;</title>')
    expect(html).toContain(`${DRAFT_ASSET_PREFIX}${img.id}`)
    expect(html).toContain(`${DRAFT_ASSET_PREFIX}${video.id}`)
    expect(html).toContain(`${DRAFT_ASSET_PREFIX}${poster.id}`)
    expect(html).toContain('https://example.com/a.png')
    expect(html).not.toContain('blob:')
    expect(html).not.toContain(`data:image/png;base64,${IMG_B64}`)
    // 未被正文引用的 audio 资源不列入
    expect(assetIds.sort()).toEqual([img.id, video.id, poster.id].sort())
  })

  it('草稿占位还原后可正常导入', async () => {
    const { pool, img } = await makePool()
    const { html } = exportDraftDocument({ title: '草稿', bodyHtml: `<p><img src="${img.blobUrl}"></p>`, pool })
    const restored = html.replace(`${DRAFT_ASSET_PREFIX}${img.id}`, 'data:image/png;base64,' + IMG_B64)
    const pool2 = new AssetPool()
    const imported = await importDocument(restored, pool2)
    expect(imported.editable).toBe(true)
    expect(imported.bodyHtml).not.toContain('data:image')
    expect(pool2.size).toBe(1)
  })
})