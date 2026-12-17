import type { AssetPool } from './assetPool'
import { READING_CSS } from './readingStyle'
import { ENHANCE_SCRIPT } from './enhanceScript'

export const DOC_GENERATOR = 'LiteDoc 1.0'
export const DOC_VERSION = '1'
export const DOC_ARTICLE_CLASS = 'ld-doc'
/** 草稿快照里的资源占位前缀：`ldasset:<assetId>`（草稿资源按 id 单独存 IndexedDB，增量写入） */
export const DRAFT_ASSET_PREFIX = 'ldasset:'
export const DRAFT_ASSET_RE = /ldasset:([0-9a-f]{24})/g

export interface ExportDocOptions {
  title: string
  /** 编辑器导出的 HTML（媒体 src 为 blob: URL 或 data: URI） */
  bodyHtml: string
  pool: AssetPool
  lang?: string
}

export interface ImportedDocument {
  title: string
  /** 可直接送入编辑器的 HTML（媒体 src 已换成 blob: URL） */
  bodyHtml: string
  /** 是否为 LiteDoc 文档（含 article.ld-doc） */
  editable: boolean
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

const MEDIA_ATTRS = ['src', 'poster'] as const
const ASSET_SELECTOR = '[src],[poster]'

/** 导出/复制时清除文本打码的临时展开态，确保文件打开后默认隐藏 */
function clearRevealed(root: ParentNode): void {
  root.querySelectorAll('span.ld-mask[data-revealed]').forEach((el) => el.removeAttribute('data-revealed'))
}

function serializeBlocks(root: ParentNode): string {
  const parts: string[] = []
  root.childNodes.forEach((node) => {
    if (node.nodeType === 1) parts.push((node as Element).outerHTML)
    else if (node.nodeType === 3) {
      const text = (node.textContent ?? '').trim()
      if (text) parts.push(text)
    }
  })
  return parts.join('\n')
}

function replaceAssetAttrs(root: ParentNode, pool: AssetPool): void {
  for (const el of Array.from(root.querySelectorAll(ASSET_SELECTOR))) {
    for (const attr of MEDIA_ATTRS) {
      const value = el.getAttribute(attr)
      if (!value) continue
      const dataUri = pool.srcToDataUri(value)
      if (dataUri) el.setAttribute(attr, dataUri)
    }
  }
}

/**
 * 把 HTML 中的 blob: 引用还原为 data: URI（外部 http(s) 链接原样保留），
 * 不改变结构，用于复制到剪贴板等场景。
 */
export function materializeAssets(html: string, pool: AssetPool): string {
  const tpl = document.createElement('template')
  tpl.innerHTML = html
  replaceAssetAttrs(tpl.content, pool)
  clearRevealed(tpl.content)
  return tpl.innerHTML
}

/**
 * 把 HTML 中的 blob: 引用还原为 data: URI（外部 http(s) 链接原样保留），
 * 并按顶层块换行输出，方便文本 diff。
 */
export function inlineAssets(html: string, pool: AssetPool): string {
  const tpl = document.createElement('template')
  tpl.innerHTML = html
  replaceAssetAttrs(tpl.content, pool)
  clearRevealed(tpl.content)
  return serializeBlocks(tpl.content)
}

/** 序列化为自包含单文件 HTML */
export function exportDocument(opts: ExportDocOptions): string {
  const body = inlineAssets(opts.bodyHtml, opts.pool)
  return wrapDocumentHtml(opts, body)
}

function wrapDocumentHtml(opts: ExportDocOptions, body: string): string {
  const lang = opts.lang ?? 'zh-CN'
  return [
    '<!doctype html>',
    `<html lang="${lang}">`,
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<meta name="generator" content="${DOC_GENERATOR}">`,
    `<title>${escapeHtml(opts.title)}</title>`,
    `<style>${READING_CSS}</style>`,
    '</head>',
    '<body>',
    `<article class="${DOC_ARTICLE_CLASS}" data-version="${DOC_VERSION}">`,
    body,
    '</article>',
    `<script>${ENHANCE_SCRIPT}</script>`,
    '</body>',
    '</html>',
    '',
  ].join('\n')
}

/**
 * 草稿专用序列化：媒体 src/poster 不展开为 data URI，而是写成 `ldasset:<id>` 占位，
 * 资源本体由调用方按 id 增量写入 IndexedDB，避免每次自动保存都全量重写大体积 base64。
 * 返回草稿 HTML 与正文实际引用的资源 id 列表。
 */
export function exportDraftDocument(opts: ExportDocOptions): { html: string; assetIds: string[] } {
  const tpl = document.createElement('template')
  tpl.innerHTML = opts.bodyHtml
  const used = new Set<string>()
  for (const el of Array.from(tpl.content.querySelectorAll(ASSET_SELECTOR))) {
    for (const attr of MEDIA_ATTRS) {
      const value = el.getAttribute(attr)
      if (!value) continue
      const id = opts.pool.idOfBlobUrl(value)
      if (id) {
        el.setAttribute(attr, `${DRAFT_ASSET_PREFIX}${id}`)
        used.add(id)
      }
    }
  }
  clearRevealed(tpl.content)
  const assetIds = Array.from(used)
  return { html: wrapDocumentHtml(opts, serializeBlocks(tpl.content)), assetIds }
}

/** 解析单文件 HTML：提取标题与正文，把 data: 媒体注册进资源池并换成 blob: URL */
export async function importDocument(html: string, pool: AssetPool): Promise<ImportedDocument> {
  const dom = new DOMParser().parseFromString(html, 'text/html')
  const article = dom.querySelector(`article.${DOC_ARTICLE_CLASS}`)
  const root: Element = article ?? dom.body
  const title = dom.querySelector('title')?.textContent?.trim() ?? ''

  // 正文里的脚本/样式不进入编辑器
  root.querySelectorAll('script,style').forEach((n) => n.remove())

  for (const el of Array.from(root.querySelectorAll(ASSET_SELECTOR))) {
    for (const attr of MEDIA_ATTRS) {
      const value = el.getAttribute(attr)
      if (!value || !value.startsWith('data:')) continue
      const asset = await pool.addDataUri(value)
      if (asset) el.setAttribute(attr, asset.blobUrl)
    }
  }

  return {
    title,
    bodyHtml: article ? article.innerHTML : root.innerHTML,
    editable: Boolean(article),
  }
}