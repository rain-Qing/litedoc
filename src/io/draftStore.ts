/**
 * 草稿存储：用 IndexedDB 保存当前未落盘的文档快照（完整单文件 HTML）与草稿资源。
 * - drafts：文档快照，媒体只写 `ldasset:<id>` 占位，体积小、写入快；
 * - assets：按资源 id 增量存放 { id, mime, base64 }，同一资源只写一次。
 * 页面关闭/刷新后下次打开可提示恢复。不可用时静默失败，不影响编辑。
 */

export interface DraftRecord {
  id: string
  /** 完整单文件 HTML（媒体为 ldasset: 占位；旧版本草稿可能是 data URI，仍可恢复） */
  html: string
  title: string
  fileName: string
  updatedAt: number
}

export interface DraftAssetRecord {
  id: string
  mime: string
  base64: string
}

export const AUTOSAVE_KEY = 'autosave'
export const ACTIVE_DRAFT_KEY = 'litedoc:active-draft'

export function newDraftId(): string {
  return `draft-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

const DB_NAME = 'litedoc'
const DB_VERSION = 2
const STORE = 'drafts'
const ASSET_STORE = 'assets'

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB 不可用'))
      return
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' })
      if (!db.objectStoreNames.contains(ASSET_STORE)) db.createObjectStore(ASSET_STORE, { keyPath: 'id' })
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('IndexedDB 打开失败'))
    req.onblocked = () => reject(new Error('IndexedDB 被占用'))
  })
}

async function run<T>(
  mode: IDBTransactionMode,
  op: (store: IDBObjectStore) => IDBRequest<T>,
  storeName: string = STORE,
): Promise<T> {
  const db = await openDb()
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(storeName, mode)
    const req = op(tx.objectStore(storeName))
    let result: T
    req.onsuccess = () => {
      result = req.result
    }
    tx.oncomplete = () => {
      db.close()
      resolve(result)
    }
    tx.onerror = () => {
      db.close()
      reject(tx.error ?? new Error('IndexedDB 事务失败'))
    }
    tx.onabort = () => {
      db.close()
      reject(tx.error ?? new Error('IndexedDB 事务中止'))
    }
  })
}

export function saveDraft(draft: DraftRecord): Promise<IDBValidKey> {
  return run('readwrite', (s) => s.put(draft))
}

export async function loadDraft(id: string = AUTOSAVE_KEY): Promise<DraftRecord | null> {
  const res = await run<DraftRecord | undefined>('readonly', (s) => s.get(id) as IDBRequest<DraftRecord | undefined>)
  return res ?? null
}

/** 按更新时间倒序列出所有草稿（自动保存与手动另存为的草稿） */
export async function listDrafts(): Promise<DraftRecord[]> {
  const all = await run<DraftRecord[]>('readonly', (s) => s.getAll() as IDBRequest<DraftRecord[]>)
  return (all ?? []).sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
}

/** 删除指定草稿，并清理所有草稿都不再引用的草稿资源 */
export async function clearDraft(id: string = AUTOSAVE_KEY): Promise<void> {
  const db = await openDb()
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).delete(id)
    tx.oncomplete = () => {
      db.close()
      resolve()
    }
    tx.onerror = () => {
      db.close()
      reject(tx.error ?? new Error('IndexedDB 事务失败'))
    }
    tx.onabort = () => {
      db.close()
      reject(tx.error ?? new Error('IndexedDB 事务中止'))
    }
  })
  await pruneOrphanDraftAssets()
}

/** 读取所有草稿引用到的资源 id（ldasset:<id>） */
async function collectReferencedDraftAssetIds(): Promise<string[]> {
  const drafts = await listDrafts()
  const keep = new Set<string>()
  for (const d of drafts) {
    for (const m of (d.html ?? '').matchAll(/ldasset:([0-9a-f]{24})/g)) keep.add(m[1])
  }
  return Array.from(keep)
}

/** 清理未被任何草稿引用的资源 */
export async function pruneOrphanDraftAssets(): Promise<void> {
  const keep = await collectReferencedDraftAssetIds()
  await pruneDraftAssets(keep)
}

/** 增量写入草稿资源（已存在的同 id 资源不需要重复写入） */
export function saveDraftAssets(records: DraftAssetRecord[]): Promise<void> {
  if (!records.length) return Promise.resolve()
  const db = openDb()
  return db.then(
    (conn) =>
      new Promise<void>((resolve, reject) => {
        const tx = conn.transaction(ASSET_STORE, 'readwrite')
        const store = tx.objectStore(ASSET_STORE)
        for (const r of records) store.put(r)
        tx.oncomplete = () => {
          conn.close()
          resolve()
        }
        tx.onerror = () => {
          conn.close()
          reject(tx.error ?? new Error('IndexedDB 事务失败'))
        }
        tx.onabort = () => {
          conn.close()
          reject(tx.error ?? new Error('IndexedDB 事务中止'))
        }
      }),
  )
}

export async function loadDraftAsset(id: string): Promise<DraftAssetRecord | null> {
  const res = await run<DraftAssetRecord | undefined>(
    'readonly',
    (s) => s.get(id) as IDBRequest<DraftAssetRecord | undefined>,
    ASSET_STORE,
  )
  return res ?? null
}

export async function listDraftAssetIds(): Promise<string[]> {
  const keys = await run<IDBValidKey[]>('readonly', (s) => s.getAllKeys(), ASSET_STORE)
  return keys.map(String)
}

/** 删除草稿中已不再引用的资源，防止草稿体积无限增长 */
export async function pruneDraftAssets(keepIds: string[]): Promise<void> {
  const keep = new Set(keepIds)
  const ids = await listDraftAssetIds()
  const remove = ids.filter((id) => !keep.has(id))
  if (!remove.length) return
  const db = await openDb()
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(ASSET_STORE, 'readwrite')
    const store = tx.objectStore(ASSET_STORE)
    for (const id of remove) store.delete(id)
    tx.oncomplete = () => {
      db.close()
      resolve()
    }
    tx.onerror = () => {
      db.close()
      reject(tx.error ?? new Error('IndexedDB 事务失败'))
    }
    tx.onabort = () => {
      db.close()
      reject(tx.error ?? new Error('IndexedDB 事务中止'))
    }
  })
}