/**
 * 资源池：管理文档内嵌媒体（图片/音频/视频）。
 * 内存中以短 blob: URL 供编辑器显示，落盘时还原为 data: URI。
 */

export interface Asset {
  /** 内容寻址 id（sha-256 前 24 位十六进制） */
  id: string
  mime: string
  /** 原始 base64（不含 data: 前缀） */
  base64: string
  /** 供编辑器 DOM 显示的短 URL */
  blobUrl: string
  /** 原始字节数 */
  size: number
}

export interface ParsedDataUri {
  mime: string
  base64: string
}

const DATA_URI_RE = /^data:([^;,]+)(?:;[^,]*)?;base64,([\s\S]*)$/

export function parseDataUri(uri: string): ParsedDataUri | null {
  const m = DATA_URI_RE.exec(uri)
  if (!m) return null
  return { mime: m[1].toLowerCase(), base64: m[2] }
}

export function base64ToBytes(base64: string): Uint8Array {
  const bin = atob(base64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return bytes
}

export function bytesToBase64(bytes: Uint8Array): string {
  const CHUNK = 0x8000
  let bin = ''
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK))
  }
  return btoa(bin)
}

async function sha256Hex(data: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', data as unknown as BufferSource)
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

async function makeAssetId(mime: string, bytes: Uint8Array): Promise<string> {
  const mimeBytes = new TextEncoder().encode(mime + '\0')
  const joined = new Uint8Array(mimeBytes.length + bytes.length)
  joined.set(mimeBytes, 0)
  joined.set(bytes, mimeBytes.length)
  return (await sha256Hex(joined)).slice(0, 24)
}

function makeBlobUrl(blob: Blob, id: string): string {
  if (typeof URL.createObjectURL === 'function') return URL.createObjectURL(blob)
  return `blob:litedoc/${id}`
}

export class AssetPool {
  private assets = new Map<string, Asset>()
  private blobToId = new Map<string, string>()

  get size(): number {
    return this.assets.size
  }

  get(id: string): Asset | undefined {
    return this.assets.get(id)
  }

  all(): Asset[] {
    return Array.from(this.assets.values())
  }

  totalBytes(): number {
    let n = 0
    for (const a of this.assets.values()) n += a.size
    return n
  }

  /** 注册 data: URI，返回资源；相同内容只存一份 */
  async addDataUri(uri: string): Promise<Asset | null> {
    const parsed = parseDataUri(uri)
    if (!parsed) return null
    return this.addBase64(parsed.mime, parsed.base64)
  }

  async addBase64(mime: string, base64: string): Promise<Asset> {
    const bytes = base64ToBytes(base64)
    const id = await makeAssetId(mime, bytes)
    const existing = this.assets.get(id)
    if (existing) return existing
    const blob = new Blob([bytes as unknown as BlobPart], { type: mime })
    const blobUrl = makeBlobUrl(blob, id)
    const asset: Asset = { id, mime, base64, blobUrl, size: bytes.length }
    this.assets.set(id, asset)
    this.blobToId.set(blobUrl, id)
    return asset
  }

  async addBlob(blob: Blob): Promise<Asset> {
    const bytes = new Uint8Array(await blob.arrayBuffer())
    return this.addBase64(blob.type || 'application/octet-stream', bytesToBase64(bytes))
  }

  /** 由 blob: URL 反查资源 id（外部地址或未知 URL 返回 null） */
  idOfBlobUrl(src: string): string | null {
    return this.blobToId.get(src) ?? null
  }

  /** 把 DOM 里的 src（blob: 或 data:）转成可写入文件的 data: URI；外部 http URL 返回 null */
  srcToDataUri(src: string): string | null {
    if (src.startsWith('data:')) return src
    const id = this.blobToId.get(src)
    if (!id) return null
    const a = this.assets.get(id)
    return a ? `data:${a.mime};base64,${a.base64}` : null
  }

  /** 释放单个资源并撤销其 blob URL */
  remove(id: string): boolean {
    const asset = this.assets.get(id)
    if (!asset) return false
    if (typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(asset.blobUrl)
    this.assets.delete(id)
    this.blobToId.delete(asset.blobUrl)
    return true
  }

  /** 删除所有不在 usedIds 中的资源，返回被删除的 id 列表 */
  deleteUnused(usedIds: Iterable<string>): string[] {
    const used = new Set(usedIds)
    const removed: string[] = []
    for (const id of Array.from(this.assets.keys())) {
      if (!used.has(id) && this.remove(id)) removed.push(id)
    }
    return removed
  }

  /** 释放所有 blob URL（文档关闭时调用） */
  dispose(): void {
    if (typeof URL.revokeObjectURL === 'function') {
      for (const a of this.assets.values()) URL.revokeObjectURL(a.blobUrl)
    }
    this.assets.clear()
    this.blobToId.clear()
  }
}