/**
 * 草稿存储：用 IndexedDB 保存当前未落盘的文档快照（完整单文件 HTML），
 * 页面关闭/刷新后下次打开可提示恢复。不可用时静默失败，不影响编辑。
 */

export interface DraftRecord {
  id: string
  /** 完整单文件 HTML（媒体已内联 data URI） */
  html: string
  title: string
  fileName: string
  updatedAt: number
}

export const AUTOSAVE_KEY = 'autosave'

const DB_NAME = 'litedoc'
const DB_VERSION = 1
const STORE = 'drafts'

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
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('IndexedDB 打开失败'))
    req.onblocked = () => reject(new Error('IndexedDB 被占用'))
  })
}

async function run<T>(
  mode: IDBTransactionMode,
  op: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openDb()
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(STORE, mode)
    const req = op(tx.objectStore(STORE))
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

export function clearDraft(id: string = AUTOSAVE_KEY): Promise<undefined> {
  return run('readwrite', (s) => s.delete(id) as IDBRequest<undefined>)
}