/**
 * 本地文件读写：
 * 优先 File System Access API（Chromium 桌面版可原地保存），
 * 不支持时退回 <input type=file> 选择 + 下载保存。
 */

interface FilePickerAcceptType {
  description?: string
  accept: Record<string, string[]>
}

interface FilePickerWindow extends Window {
  showOpenFilePicker?: (options?: {
    multiple?: boolean
    excludeAcceptAllOption?: boolean
    types?: FilePickerAcceptType[]
  }) => Promise<FileSystemFileHandle[]>
  showSaveFilePicker?: (options?: {
    suggestedName?: string
    excludeAcceptAllOption?: boolean
    types?: FilePickerAcceptType[]
  }) => Promise<FileSystemFileHandle>
}

export interface PickedFile {
  file: File
  handle: FileSystemFileHandle | null
}

export interface SaveResult {
  handle: FileSystemFileHandle | null
  filename: string
  method: 'fs' | 'download'
}

export interface SaveOptions {
  suggestedName: string
  handle: FileSystemFileHandle | null
  /** 强制弹出“另存为”选择框 */
  forceDialog: boolean
}

const HTML_TYPES: FilePickerAcceptType[] = [
  { description: 'HTML 文档', accept: { 'text/html': ['.html', '.htm'] } },
]

const OPEN_TYPES: FilePickerAcceptType[] = [
  { description: 'HTML 或 Markdown 文档', accept: { 'text/html': ['.html', '.htm'], 'text/markdown': ['.md', '.markdown'] } },
]

function pickerWindow(): FilePickerWindow {
  return window as FilePickerWindow
}

function isAbort(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { name?: string }).name === 'AbortError'
}

/** 保证文件名以 .html/.htm 结尾；空名回退“未命名文档” */
export function ensureHtmlName(name: string): string {
  const trimmed = name.trim() || '未命名文档'
  return /\.html?$/i.test(trimmed) ? trimmed : trimmed + '.html'
}

export function isFileSystemAccessSupported(): boolean {
  const w = pickerWindow()
  return typeof w.showOpenFilePicker === 'function' && typeof w.showSaveFilePicker === 'function'
}

/** 打开 .html 文件：优先系统文件选择器（拿到可回写的句柄），失败或不可用退回 input */
export async function pickOpenFile(): Promise<PickedFile | null> {
  const w = pickerWindow()
  if (typeof w.showOpenFilePicker === 'function') {
    try {
      const handles = await w.showOpenFilePicker({ multiple: false, types: OPEN_TYPES })
      const handle = handles[0]
      if (!handle) return null
      return { file: await handle.getFile(), handle }
    } catch (err) {
      if (isAbort(err)) return null
      // 其他错误走降级路径
    }
  }
  return pickOpenFileFallback()
}

function pickOpenFileFallback(): Promise<PickedFile | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = '.html,.htm,.md,.markdown,text/html,text/markdown'
    input.style.display = 'none'
    const done = (value: PickedFile | null) => {
      input.remove()
      resolve(value)
    }
    input.addEventListener('change', () => {
      const f = input.files && input.files[0]
      done(f ? { file: f, handle: null } : null)
    })
    input.addEventListener('cancel', () => done(null))
    document.body.appendChild(input)
    input.click()
  })
}

/** 以浏览器下载方式导出任意文本文件 */
export function downloadFile(content: string, filename: string, mime: string): void {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.style.display = 'none'
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** 以浏览器下载方式保存 HTML（不支持 File System Access API 或写入失败时的兜底） */
export function downloadHtml(content: string, filename: string): void {
  downloadFile(content, ensureHtmlName(filename), 'text/html;charset=utf-8')
}

/**
 * 保存文档：
 * - 有句柄且非“另存为” → 直接覆盖写入；
 * - 无句柄或 forceDialog → 弹出系统保存框（或降级为下载）；
 * - 用户取消 → 返回 null。
 */
export async function saveDocumentFile(content: string, opts: SaveOptions): Promise<SaveResult | null> {
  const w = pickerWindow()
  const name = ensureHtmlName(opts.suggestedName)
  if (typeof w.showSaveFilePicker === 'function') {
    try {
      const handle =
        !opts.forceDialog && opts.handle
          ? opts.handle
          : await w.showSaveFilePicker({ suggestedName: name, types: HTML_TYPES })
      const writable = await handle.createWritable()
      await writable.write(content)
      await writable.close()
      return { handle, filename: handle.name, method: 'fs' }
    } catch (err) {
      if (isAbort(err)) return null
      // 写入失败也不能丢数据：落到下载兜底
      console.warn('[LiteDoc] 文件写入失败，改用下载方式：', err)
    }
  }
  downloadHtml(content, name)
  return { handle: null, filename: name, method: 'download' }
}