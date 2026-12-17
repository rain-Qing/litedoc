<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch, nextTick } from 'vue'
import { EditorContent, useEditor } from '@tiptap/vue-3'
import StarterKit from '@tiptap/starter-kit'
import Highlight from '@tiptap/extension-highlight'
import Placeholder from '@tiptap/extension-placeholder'
import CharacterCount from '@tiptap/extension-character-count'
import { TableKit } from '@tiptap/extension-table'
import TaskList from '@tiptap/extension-task-list'
import TaskItem from '@tiptap/extension-task-item'
import { AssetPool, base64ToBytes } from '../core/assetPool'
import { DocImage } from '../core/extensions/image'
import { Audio } from '../core/extensions/audio'
import { Video } from '../core/extensions/video'
import { Blink, SyntaxUnderline, Wave } from '../core/extensions/syntax'
import { Sketch, SKETCH_VIEWBOX } from '../core/extensions/sketch'
import { bakeMosaic, normalizeRect, type NormalizedRect } from '../core/masking'
import { makeVideoPoster, mediaKindOf, prepareImage } from '../core/media'
import { DRAFT_ASSET_PREFIX, DRAFT_ASSET_RE, exportDocument, exportDraftDocument, importDocument, materializeAssets } from '../core/documentFile'
import { downloadFile, ensureHtmlName, pickOpenFile, saveDocumentFile } from '../io/fileAccess'
import {
  AUTOSAVE_KEY,
  clearDraft,
  listDraftAssetIds,
  loadDraft,
  loadDraftAsset,
  pruneDraftAssets,
  saveDraft,
  saveDraftAssets,
} from '../io/draftStore'
import { htmlToMarkdown, markdownToHtml } from '../io/markdown'
import { getDesktopBridge } from '../platform/bridge'
import { DOMSerializer } from '@tiptap/pm/model'
import { NodeSelection } from '@tiptap/pm/state'

let pool = new AssetPool()
const shellRef = ref<HTMLElement | null>(null)
const imageInput = ref<HTMLInputElement | null>(null)
const audioInput = ref<HTMLInputElement | null>(null)
const videoInput = ref<HTMLInputElement | null>(null)

/** 文档状态 */
const docTitle = ref('未命名文档')
const fileName = ref('未命名文档.html')
const dirty = ref(false)
let fileHandle: FileSystemFileHandle | null = null
/** Electron 桌面版：当前文件的真实路径（用于原地保存），网页版恒为 null */
let desktopPath: string | null = null
/** 程序性替换内容时不标记“未保存” */
let applying = false

/* ---------------- 草稿自动保存状态 ---------------- */
const DRAFT_DEBOUNCE_MS = 1500
let draftTimer: number | null = null
/** 有尚未写入 IndexedDB 的改动（用于关闭/隐藏前精确判断是否需要冲刷） */
let draftDirty = false
/** 本会话已写入草稿资源库的资源 id（增量写入，避免重复写大体积 base64） */
let draftAssetIds = new Set<string>()

const editor = useEditor({
  content: `
    <h1>未命名文档</h1>
    <p>直接开始写作。输入 <code># </code> 创建标题、<code>**加粗**</code>、<code>- </code> 列表，或选中文字使用上方工具栏。图片支持粘贴或拖入，音视频用工具栏按钮插入。</p>
    <p>扩展语法输入即生效：<code>==高亮==</code>、<code>++下划线++</code>、<code>~~删除线~~</code>、<code>%%波浪线%%</code>、<code>!!闪烁!!</code>。</p>
  `,
  extensions: [
    StarterKit.configure({
      link: { openOnClick: false },
      underline: false,
    }),
    Highlight.configure({ multicolor: true }),
    SyntaxUnderline,
    Wave,
    Blink,
    Placeholder.configure({ placeholder: '开始写作…' }),
    CharacterCount,
    TableKit.configure({ table: { resizable: true } }),
    TaskList,
    TaskItem.configure({ nested: true }),
    DocImage,
    Audio,
    Video,
    Sketch,
  ],
  editorProps: {
    handleClick(_view, _pos, event) {
      const target = event.target as HTMLElement | null
      const anchor = target && typeof target.closest === 'function' ? target.closest('a[href]') : null
      if (!anchor) return false
      const href = anchor.getAttribute('href') ?? ''
      const isHttp = /^https?:\/\//i.test(href)
      const isMailto = /^mailto:/i.test(href)
      if (!isHttp && !isMailto) return false
      event.preventDefault()
      const url = (anchor as HTMLAnchorElement).href || href
      const desktop = getDesktopBridge()
      if (desktop) {
        desktop.openLink(url)
      } else if (isHttp) {
        window.open(url, '_blank', 'noopener,noreferrer')
      } else {
        window.location.href = url
      }
      return true
    },
  },
  onUpdate: () => {
    if (applying) return
    markDirty()
  },
})

/* ---------------- 文档文件操作 ---------------- */

function baseName(name: string): string {
  return name.replace(/\.[^.]+$/, '')
}

function confirmDiscard(): boolean {
  if (!dirty.value) return true
  return window.confirm('当前文档有未保存的修改，继续将丢失这些修改。确定继续？')
}

function cancelDraftTimer() {
  if (draftTimer !== null) {
    clearTimeout(draftTimer)
    draftTimer = null
  }
}

/** 统一的“文档有改动”入口：置未保存标记并排期草稿保存 */
function markDirty() {
  dirty.value = true
  draftDirty = true
  scheduleDraftSave()
}

function scheduleDraftSave() {
  draftDirty = true
  cancelDraftTimer()
  draftTimer = window.setTimeout(() => {
    draftTimer = null
    void persistDraft()
  }, DRAFT_DEBOUNCE_MS)
}

let persistChain: Promise<void> = Promise.resolve()

/** 串行化草稿写入，避免防抖写入与关闭冲刷交错 */
function persistDraft(): Promise<void> {
  persistChain = persistChain.then(doPersistDraft, doPersistDraft)
  return persistChain
}

/** 把草稿快照与尚未落盘的资源增量写入 IndexedDB（失败不影响编辑，保留 draftDirty 待下次重试） */
async function doPersistDraft() {
  try {
    const { html, assetIds } = exportDraftDocument({
      title: docTitle.value.trim() || '未命名文档',
      bodyHtml: editor.value?.getHTML() ?? '',
      pool,
    })
    for (const a of pool.all()) {
      if (!assetIds.includes(a.id) || draftAssetIds.has(a.id)) continue
      await saveDraftAssets([{ id: a.id, mime: a.mime, base64: a.base64 }])
      draftAssetIds.add(a.id)
    }
    await saveDraft({
      id: AUTOSAVE_KEY,
      html,
      title: docTitle.value,
      fileName: fileName.value,
      updatedAt: Date.now(),
    })
    // 快照落盘后再裁剪不再被引用的旧资源，保证任何时刻草稿引用的资源都在
    await pruneDraftAssets(assetIds)
    for (const id of Array.from(draftAssetIds)) if (!assetIds.includes(id)) draftAssetIds.delete(id)
    draftDirty = false
  } catch (err) {
    console.warn('[LiteDoc] 草稿保存失败（已忽略）：', err)
  }
}

/** 立即冲刷待写草稿（关闭/隐藏/退出前调用）；没有待写改动时立即返回 */
async function flushDraft(): Promise<void> {
  cancelDraftTimer()
  if (!draftDirty) return
  await persistDraft()
}

/** 清掉已落盘的草稿与草稿资源（等待在途写入完成后再清，避免被写回） */
async function discardPersistedDraft() {
  cancelDraftTimer()
  draftDirty = false
  try {
    await persistChain
    await clearDraft()
    draftAssetIds.clear()
  } catch {
    /* 忽略 */
  }
}

/** 把草稿 HTML 里的 ldasset:<id> 占位还原成资源池里的 blob: URL（同时把资源注册进新资源池） */
async function hydrateDraftHtml(html: string, target: AssetPool): Promise<string> {
  if (!html.includes(DRAFT_ASSET_PREFIX)) return html
  const ids = new Set<string>()
  for (const m of html.matchAll(DRAFT_ASSET_RE)) ids.add(m[1])
  let out = html
  for (const id of ids) {
    const rec = await loadDraftAsset(id)
    if (!rec) continue
    const asset = await target.addBase64(rec.mime, rec.base64)
    out = out.split(DRAFT_ASSET_PREFIX + id).join(asset.blobUrl)
  }
  return out
}

/** 用新资源池替换旧池：新内容已送进编辑器后再释放旧池的 blob URL */
function replacePool(next: AssetPool) {
  const old = pool
  pool = next
  old.dispose()
}

/** 启动时检查是否有上次未落盘的草稿，提示恢复 */
async function tryRestoreDraft() {
  try {
    const draft = await loadDraft()
    if (!draft?.html) return
    const label = draft.title?.trim() || '未命名文档'
    const when = new Date(draft.updatedAt).toLocaleString()
    const ok = window.confirm(`发现 ${when} 的未保存草稿《${label}》，是否恢复？`)
    if (!ok) {
      await clearDraft()
      draftAssetIds.clear()
      return
    }
    const ed = editor.value
    if (!ed) return
    const nextPool = new AssetPool()
    let imported
    try {
      const html = await hydrateDraftHtml(draft.html, nextPool)
      imported = await importDocument(html, nextPool)
    } catch (err) {
      nextPool.dispose()
      throw err
    }
    applying = true
    try {
      ed.commands.setContent(imported.bodyHtml, { emitUpdate: false })
      docTitle.value = draft.title || imported.title || '未命名文档'
      fileName.value = draft.fileName || '未命名文档.html'
    } finally {
      applying = false
    }
    replacePool(nextPool)
    try {
      draftAssetIds = new Set(await listDraftAssetIds())
    } catch {
      draftAssetIds = new Set()
    }
    markDirty()
  } catch (err) {
    console.warn('[LiteDoc] 恢复草稿失败：', err)
  }
}

function newDocument() {
  if (!confirmDiscard()) return
  const ed = editor.value
  if (!ed) return
  const nextPool = new AssetPool()
  applying = true
  try {
    ed.commands.setContent('<h1>未命名文档</h1><p></p>', { emitUpdate: false })
    docTitle.value = '未命名文档'
    fileName.value = '未命名文档.html'
  } finally {
    applying = false
  }
  replacePool(nextPool)
  fileHandle = null
  desktopPath = null
  dirty.value = false
  void discardPersistedDraft()
}

async function openFromFile(file: File, handle: FileSystemFileHandle | null, dPath: string | null = null) {
  if (!confirmDiscard()) return
  const nextPool = new AssetPool()
  let imported
  try {
    const text = await file.text()
    imported = await importDocument(text, nextPool)
  } catch (err) {
    nextPool.dispose()
    console.error('[LiteDoc] 打开失败：', err)
    window.alert('打开失败：文件无法解析为 HTML 文档。')
    return
  }
  const ed = editor.value
  if (!ed) {
    nextPool.dispose()
    return
  }
  applying = true
  try {
    ed.commands.setContent(imported.bodyHtml, { emitUpdate: false })
    docTitle.value = imported.title || baseName(file.name) || '未命名文档'
    fileName.value = file.name
  } finally {
    applying = false
  }
  replacePool(nextPool)
  fileHandle = handle
  desktopPath = dPath
  dirty.value = false
  void discardPersistedDraft()
}

function isMarkdownFile(f: File): boolean {
  return /\.(md|markdown)$/i.test(f.name) || f.type === 'text/markdown'
}

function imageBaseName(src: string): string {
  const raw = src.replace(/^.*[\\/]/, '').split(/[?#]/)[0] ?? ''
  try {
    return decodeURIComponent(raw)
  } catch {
    return raw
  }
}

/** 导入 Markdown：extraFiles 为同批拖入的配图（按文件名解析相对路径）；桌面版还可按 dPath 所在目录读取相对路径图片 */
async function importMarkdownFromFiles(mdFile: File, extraFiles: File[] = [], dPath: string | null = null) {
  if (!confirmDiscard()) return
  const nextPool = new AssetPool()
  let html: string
  const unresolved: string[] = []
  try {
    const mdText = await mdFile.text()
    const images = extraFiles.filter((f) => mediaKindOf(f) === 'image')
    const desktop = getDesktopBridge()
    html = await markdownToHtml(mdText, {
      resolveImage: async (src) => {
        const name = imageBaseName(src)
        const f =
          images.find((x) => x.name === name) ?? images.find((x) => x.name.toLowerCase() === name.toLowerCase())
        if (f) {
          const { blob } = await prepareImage(f)
          const asset = await nextPool.addBlob(blob)
          return asset.blobUrl
        }
        if (dPath && desktop) {
          try {
            const res = await desktop.readRelativeFile(dPath, src)
            if (res) {
              const bytes = base64ToBytes(res.base64)
              const prepared = await prepareImage(new Blob([bytes as unknown as BlobPart], { type: res.mime }))
              const asset = await nextPool.addBlob(prepared.blob)
              return asset.blobUrl
            }
          } catch {
            /* 读取失败按未找到处理 */
          }
        }
        if (!/^(?:data:|blob:|https?:)/i.test(src)) unresolved.push(src)
        return null
      },
    })
  } catch (err) {
    nextPool.dispose()
    console.error('[LiteDoc] 导入 Markdown 失败：', err)
    window.alert('导入 Markdown 失败。')
    return
  }
  const ed = editor.value
  if (!ed) {
    nextPool.dispose()
    return
  }
  const title = baseName(mdFile.name) || '未命名文档'
  applying = true
  try {
    ed.commands.setContent(html, { emitUpdate: false })
    docTitle.value = title
    fileName.value = ensureHtmlName(title)
  } finally {
    applying = false
  }
  replacePool(nextPool)
  fileHandle = null
  desktopPath = dPath
  await discardPersistedDraft()
  markDirty()
  if (unresolved.length) {
    const list = unresolved.slice(0, 3).join('、') + (unresolved.length > 3 ? ` 等 ${unresolved.length} 张` : '')
    window.alert(`以下本地图片未找到，暂保留为外链路径：${list}。请将 .md 与配图一起拖入窗口，或确认图片与 .md 位于同一目录。`)
  }
}

/** 导出当前文档为 Markdown（图片/音视频以 data URI 内嵌，便于单文件交换） */
async function exportMarkdownFile(): Promise<void> {
  try {
    const md = htmlToMarkdown(editor.value?.getHTML() ?? '', pool)
    const name = ensureHtmlName(fileName.value).replace(/\.html?$/i, '.md')
    const desktop = getDesktopBridge()
    if (desktop) {
      await desktop.saveFile({ suggestedName: name, content: md, forceDialog: true, kind: 'md' })
      return
    }
    downloadFile(md, name, 'text/markdown;charset=utf-8')
  } catch (err) {
    console.error('[LiteDoc] 导出 Markdown 失败：', err)
    window.alert('导出 Markdown 失败。')
  }
}

async function openDocument() {
  try {
    const desktop = getDesktopBridge()
    if (desktop) {
      const res = await desktop.openDocument()
      if (!res) return
      const file = new File([res.content], res.name)
      if (isMarkdownFile(file)) {
        await importMarkdownFromFiles(file, [], res.path)
      } else {
        await openFromFile(file, null, res.path)
      }
      return
    }
    const picked = await pickOpenFile()
    if (!picked) return
    if (isMarkdownFile(picked.file)) {
      await importMarkdownFromFiles(picked.file, [])
    } else {
      await openFromFile(picked.file, picked.handle)
    }
  } catch (err) {
    console.error('[LiteDoc] 打开失败：', err)
  }
}

function buildDocumentHtml(): string {
  return exportDocument({
    title: docTitle.value.trim() || '未命名文档',
    bodyHtml: editor.value?.getHTML() ?? '',
    pool,
  })
}

async function saveDocument(forceDialog = false): Promise<boolean> {
  try {
    const content = buildDocumentHtml()
    const desktop = getDesktopBridge()
    let res: { handle: FileSystemFileHandle | null; filename: string } | null = null
    if (desktop) {
      const saved = await desktop.saveFile({
        suggestedName: fileName.value,
        content,
        path: forceDialog ? null : desktopPath,
        forceDialog,
        kind: 'html',
      })
      if (!saved) return false
      desktopPath = saved.path
      res = { handle: null, filename: saved.name }
    } else {
      res = await saveDocumentFile(content, {
        suggestedName: fileName.value,
        handle: fileHandle,
        forceDialog,
      })
    }
    if (!res) return false
    fileHandle = res.handle
    fileName.value = res.filename
    dirty.value = false
    void discardPersistedDraft()
    return true
  } catch (err) {
    console.error('[LiteDoc] 保存失败：', err)
    window.alert('保存失败，请重试或使用“另存为”。')
    return false
  }
}

function saveDocumentAs(): Promise<boolean> {
  return saveDocument(true)
}

function onKeydown(e: KeyboardEvent) {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return
  const key = e.key.toLowerCase()
  if (key === 's') {
    e.preventDefault()
    void (e.shiftKey ? saveDocumentAs() : saveDocument())
  } else if (key === 'o' && !e.shiftKey) {
    e.preventDefault()
    void openDocument()
  }
}

/* ---------------- 编辑器工具栏 ---------------- */

function setLink() {
  const prev = editor.value?.getAttributes('link').href ?? ''
  const url = window.prompt('链接地址', prev)
  if (url === null) return
  if (url === '') {
    editor.value?.chain().focus().extendMarkRange('link').unsetLink().run()
    return
  }
  editor.value?.chain().focus().extendMarkRange('link').setLink({ href: url }).run()
}

/* ---------------- 媒体插入 ---------------- */

/** 依次把文件处理并插入文档：blob 进资源池，文档里只放短引用 */
async function insertFiles(files: File[]) {
  const ed = editor.value
  if (!ed) return
  for (const file of files) {
    const kind = mediaKindOf(file)
    if (!kind) continue
    try {
      if (kind === 'image') {
        const { blob } = await prepareImage(file)
        const asset = await pool.addBlob(blob)
        ed.chain().focus().setImage({ src: asset.blobUrl, alt: baseName(file.name) }).run()
      } else if (kind === 'audio') {
        const asset = await pool.addBlob(file)
        ed.chain().focus().insertContent({ type: 'audio', attrs: { src: asset.blobUrl } }).run()
      } else if (kind === 'video') {
        const asset = await pool.addBlob(file)
        const posterBlob = await makeVideoPoster(file)
        const poster = posterBlob ? await pool.addBlob(posterBlob) : null
        ed.chain()
          .focus()
          .insertContent({ type: 'video', attrs: { src: asset.blobUrl, poster: poster?.blobUrl ?? null } })
          .run()
      }
    } catch (err) {
      console.error('[LiteDoc] 插入媒体失败：', file.name, err)
    }
  }
}

function onFilePicked(e: Event) {
  const input = e.target as HTMLInputElement
  const files = input.files ? Array.from(input.files) : []
  input.value = ''
  if (files.length) void insertFiles(files)
}

function isHtmlFile(f: File): boolean {
  return /\.html?$/i.test(f.name) || f.type === 'text/html'
}

function onPasteCapture(e: ClipboardEvent) {
  const files = e.clipboardData ? Array.from(e.clipboardData.files) : []
  const media = files.filter((f) => mediaKindOf(f) !== null)
  if (!media.length) return
  e.preventDefault()
  e.stopPropagation()
  void insertFiles(media)
}

function onDropCapture(e: DragEvent) {
  const files = e.dataTransfer?.files ? Array.from(e.dataTransfer.files) : []
  if (!files.length) return
  const desktop = getDesktopBridge()
  const pathOf = (f: File): string | null => desktop?.getPathForFile(f) || null
  const html = files.find(isHtmlFile)
  if (html) {
    e.preventDefault()
    e.stopPropagation()
    // 桌面版可拿到真实路径：打开后 Ctrl+S 可原地保存
    void openFromFile(html, null, pathOf(html))
    return
  }
  const mdFile = files.find(isMarkdownFile)
  if (mdFile) {
    e.preventDefault()
    e.stopPropagation()
    void importMarkdownFromFiles(
      mdFile,
      files.filter((f) => f !== mdFile),
      pathOf(mdFile),
    )
    return
  }
  const media = files.filter((f) => mediaKindOf(f) !== null)
  if (!media.length) return
  e.preventDefault()
  e.stopPropagation()
  void insertFiles(media)
}

/** 复制到系统剪贴板：把选区里的 blob: 媒体引用还原成 data URI，粘到别处图片不丢 */
function onCopyCapture(e: ClipboardEvent) {
  const ed = editor.value
  if (!ed || !e.clipboardData) return
  const { from, to, empty } = ed.state.selection
  if (empty) return
  let hasAsset = false
  ed.state.doc.nodesBetween(from, to, (node) => {
    if (hasAsset) return false
    const src = typeof node.attrs.src === 'string' ? node.attrs.src : ''
    const poster = typeof node.attrs.poster === 'string' ? node.attrs.poster : ''
    if (src.startsWith('blob:') || poster.startsWith('blob:')) hasAsset = true
    return true
  })
  if (!hasAsset) return
  try {
    const slice = ed.state.doc.slice(from, to)
    const container = document.createElement('div')
    container.appendChild(DOMSerializer.fromSchema(ed.schema).serializeFragment(slice.content))
    const html = materializeAssets(container.innerHTML, pool)
    e.preventDefault()
    e.stopPropagation()
    e.clipboardData.setData('text/html', html)
    e.clipboardData.setData('text/plain', ed.state.doc.textBetween(from, to, '\n'))
  } catch (err) {
    console.warn('[LiteDoc] 复制时还原资源失败，退回默认复制：', err)
  }
}

function onDragOverCapture(e: DragEvent) {
  const types = e.dataTransfer?.types
  if (types && Array.from(types).includes('Files')) e.preventDefault()
}

/* ---------------- 荧光笔 / 图片打码 / 块级涂鸦 ---------------- */

const HIGHLIGHT_COLORS = [
  { value: '#ffe58a', name: '黄色' },
  { value: '#b8f2c9', name: '绿色' },
  { value: '#bfe3ff', name: '蓝色' },
  { value: '#ffd0e6', name: '粉色' },
] as const

function toggleHighlightColor(color: string) {
  editor.value?.chain().focus().toggleHighlight({ color }).run()
}

const BLINK_COLORS = [
  { value: '#e5484d', name: '红色' },
  { value: '#d97706', name: '橙色' },
  { value: '#16a34a', name: '绿色' },
  { value: '#2563eb', name: '蓝色' },
] as const

function toggleBlinkColor(color: string) {
  editor.value?.chain().focus().toggleMark('blink', { color }).run()
}

/* ---- 图片打码 ---- */
const maskOpen = ref(false)
const maskSrc = ref('')
const maskRects = ref<NormalizedRect[]>([])
const draftRect = ref<NormalizedRect | null>(null)
const maskApplying = ref(false)
let maskTarget: { pos: number; src: string } | null = null
let maskDragStart: { x: number; y: number; boxW: number; boxH: number } | null = null

function rectStyle(r: NormalizedRect): Record<string, string> {
  return { left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` }
}

function openMaskDialog() {
  const ed = editor.value
  if (!ed) return
  const sel = ed.state.selection
  if (!(sel instanceof NodeSelection) || sel.node.type.name !== 'image') {
    window.alert('请先点击选中要打码的图片，再点击“打码”。')
    return
  }
  const src = String(sel.node.attrs.src ?? '')
  if (!src.startsWith('blob:') && !src.startsWith('data:')) {
    window.alert('仅支持对已内嵌到文档中的本地图片打码。')
    return
  }
  maskTarget = { pos: sel.from, src }
  maskSrc.value = src
  maskRects.value = []
  draftRect.value = null
  maskOpen.value = true
}

function closeMask() {
  maskOpen.value = false
  maskTarget = null
  maskDragStart = null
  draftRect.value = null
}

function maskPoint(e: PointerEvent): { x: number; y: number; boxW: number; boxH: number } | null {
  const el = e.currentTarget as HTMLElement | null
  if (!el) return null
  const box = el.getBoundingClientRect()
  if (!(box.width > 0) || !(box.height > 0)) return null
  return {
    x: Math.min(box.width, Math.max(0, e.clientX - box.left)),
    y: Math.min(box.height, Math.max(0, e.clientY - box.top)),
    boxW: box.width,
    boxH: box.height,
  }
}

function onMaskDown(e: PointerEvent) {
  if (e.button !== 0) return
  const p = maskPoint(e)
  if (!p) return
  maskDragStart = p
  draftRect.value = { x: p.x / p.boxW, y: p.y / p.boxH, w: 0, h: 0 }
  ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
  e.preventDefault()
}

function onMaskMove(e: PointerEvent) {
  if (!maskDragStart) return
  const p = maskPoint(e)
  if (!p) return
  const s = maskDragStart
  draftRect.value = {
    x: Math.min(s.x, p.x) / s.boxW,
    y: Math.min(s.y, p.y) / s.boxH,
    w: Math.abs(p.x - s.x) / s.boxW,
    h: Math.abs(p.y - s.y) / s.boxH,
  }
}

function onMaskUp(e: PointerEvent) {
  if (!maskDragStart) return
  const p = maskPoint(e)
  const s = maskDragStart
  maskDragStart = null
  draftRect.value = null
  if (!p) return
  const rect = normalizeRect(s.x, s.y, p.x, p.y, s.boxW, s.boxH)
  if (rect) maskRects.value.push(rect)
}

function undoMaskRect() {
  maskRects.value.pop()
}

function clearMaskRects() {
  maskRects.value = []
}

async function sourceBlob(uri: string): Promise<Blob> {
  if (uri.startsWith('blob:')) {
    const id = pool.idOfBlobUrl(uri)
    const asset = id ? pool.get(id) : undefined
    if (!asset) throw new Error('资源不存在')
    return new Blob([base64ToBytes(asset.base64) as unknown as BlobPart], { type: asset.mime })
  }
  if (uri.startsWith('data:')) {
    const res = await fetch(uri)
    return res.blob()
  }
  throw new Error('不支持的图片地址')
}

async function applyMask() {
  if (!maskTarget || !maskRects.value.length || maskApplying.value) return
  const target = maskTarget
  const rects = maskRects.value.slice()
  maskApplying.value = true
  try {
    const source = await sourceBlob(target.src)
    const baked = await bakeMosaic(source, rects)
    const asset = await pool.addBlob(baked)
    const ed = editor.value
    if (!ed) throw new Error('编辑器不可用')
    const node = ed.state.doc.nodeAt(target.pos)
    if (!node || node.type.name !== 'image') throw new Error('图片位置已变化')
    // 新字节作为新的内容寻址资源替换图片 src；导出时旧资源因不再被引用会被过滤掉
    const tr = ed.state.tr.setNodeMarkup(target.pos, undefined, { ...node.attrs, src: asset.blobUrl })
    ed.view.dispatch(tr)
    closeMask()
  } catch (err) {
    console.error('[LiteDoc] 图片打码失败：', err)
    window.alert('打码失败：无法处理该图片（请重试或重新插入图片）。')
  } finally {
    maskApplying.value = false
  }
}

/* ---- 块级涂鸦 ---- */
const SKETCH_W = 400
const SKETCH_H = 240
const sketchOpen = ref(false)
const sketchCanvas = ref<HTMLCanvasElement | null>(null)
const sketchColor = ref('#1f2328')
const sketchHasStrokes = ref(false)
interface SketchStroke {
  color: string
  width: number
  points: Array<{ x: number; y: number }>
}
let sketchStrokes: SketchStroke[] = []
let sketchCurrent: SketchStroke | null = null

function redrawSketch() {
  const canvas = sketchCanvas.value
  if (!canvas) return
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.clearRect(0, 0, SKETCH_W, SKETCH_H)
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, SKETCH_W, SKETCH_H)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  const draw = (s: SketchStroke) => {
    if (!s.points.length) return
    ctx.strokeStyle = s.color
    ctx.lineWidth = s.width
    ctx.beginPath()
    ctx.moveTo(s.points[0].x, s.points[0].y)
    for (let i = 1; i < s.points.length; i++) ctx.lineTo(s.points[i].x, s.points[i].y)
    if (s.points.length === 1) ctx.lineTo(s.points[0].x + 0.01, s.points[0].y)
    ctx.stroke()
  }
  for (const s of sketchStrokes) draw(s)
  if (sketchCurrent) draw(sketchCurrent)
}

function openSketchDialog() {
  sketchStrokes = []
  sketchCurrent = null
  sketchHasStrokes.value = false
  sketchOpen.value = true
  void nextTick(() => redrawSketch())
}

function closeSketchDialog() {
  sketchOpen.value = false
  sketchStrokes = []
  sketchCurrent = null
  sketchHasStrokes.value = false
}

function sketchPoint(e: PointerEvent): { x: number; y: number } | null {
  const canvas = sketchCanvas.value
  if (!canvas) return null
  const box = canvas.getBoundingClientRect()
  if (!(box.width > 0) || !(box.height > 0)) return null
  return {
    x: Math.min(SKETCH_W, Math.max(0, ((e.clientX - box.left) / box.width) * SKETCH_W)),
    y: Math.min(SKETCH_H, Math.max(0, ((e.clientY - box.top) / box.height) * SKETCH_H)),
  }
}

function onSketchDown(e: PointerEvent) {
  if (e.button !== 0) return
  const p = sketchPoint(e)
  if (!p) return
  sketchCurrent = { color: sketchColor.value, width: 3, points: [p] }
  sketchStrokes.push(sketchCurrent)
  sketchHasStrokes.value = true
  ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
  e.preventDefault()
  redrawSketch()
}

function onSketchMove(e: PointerEvent) {
  if (!sketchCurrent) return
  const p = sketchPoint(e)
  if (!p) return
  sketchCurrent.points.push(p)
  redrawSketch()
}

function onSketchUp() {
  sketchCurrent = null
}

function undoSketchStroke() {
  sketchStrokes.pop()
  sketchHasStrokes.value = sketchStrokes.length > 0
  redrawSketch()
}

function clearSketch() {
  sketchStrokes = []
  sketchCurrent = null
  sketchHasStrokes.value = false
  redrawSketch()
}

function buildPathD(points: Array<{ x: number; y: number }>): string {
  if (!points.length) return ''
  const f = (n: number) => Math.round(n * 10) / 10
  const d = `M ${f(points[0].x)} ${f(points[0].y)}`
  if (points.length === 1) return `${d} l 0.01 0`
  let out = d
  for (let i = 1; i < points.length; i++) out += ` L ${f(points[i].x)} ${f(points[i].y)}`
  return out
}

function insertSketch() {
  const ed = editor.value
  if (!ed) return
  const strokes = sketchStrokes
    .map((s) => ({ d: buildPathD(s.points), color: s.color, width: s.width }))
    .filter((s) => s.d)
  if (!strokes.length) return
  ed.chain()
    .focus()
    .insertContent({
      type: 'sketch',
      attrs: { viewBox: SKETCH_VIEWBOX, paths: JSON.stringify(strokes) },
    })
    .run()
  closeSketchDialog()
}

watch(
  docTitle,
  () => {
    if (applying) return
    markDirty()
  },
  { flush: 'sync' },
)

function onPageHide() {
  void flushDraft()
}

function onVisibilityChange() {
  if (document.visibilityState === 'hidden') void flushDraft()
}

/** 网页版：关闭/刷新标签页前提示未保存修改（桌面版由主进程在关闭/退出前冲刷草稿） */
function onBeforeUnload(e: BeforeUnloadEvent) {
  if (!dirty.value) return
  e.preventDefault()
  e.returnValue = ''
}

let offDesktopFlush: (() => void) | null = null

onMounted(async () => {
  window.addEventListener('keydown', onKeydown)
  window.addEventListener('pagehide', onPageHide)
  const desktop = getDesktopBridge()
  if (desktop) {
    offDesktopFlush = desktop.onFlushDraft(() => flushDraft())
  } else {
    window.addEventListener('beforeunload', onBeforeUnload)
  }
  document.addEventListener('visibilitychange', onVisibilityChange)
  const el = shellRef.value
  if (el) {
    el.addEventListener('paste', onPasteCapture, true)
    el.addEventListener('drop', onDropCapture, true)
    el.addEventListener('dragover', onDragOverCapture, true)
    el.addEventListener('copy', onCopyCapture, true)
  }
  try {
    draftAssetIds = new Set(await listDraftAssetIds())
  } catch {
    draftAssetIds = new Set()
  }
  void tryRestoreDraft()
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  window.removeEventListener('pagehide', onPageHide)
  window.removeEventListener('beforeunload', onBeforeUnload)
  document.removeEventListener('visibilitychange', onVisibilityChange)
  offDesktopFlush?.()
  offDesktopFlush = null
  const el = shellRef.value
  if (el) {
    el.removeEventListener('paste', onPasteCapture, true)
    el.removeEventListener('drop', onDropCapture, true)
    el.removeEventListener('dragover', onDragOverCapture, true)
    el.removeEventListener('copy', onCopyCapture, true)
  }
  // 还有待写入的草稿：尽量在编辑器销毁前落盘
  void flushDraft()
  editor.value?.destroy()
  pool.dispose()
})

defineExpose({
  docTitle,
  fileName,
  dirty,
  newDocument,
  openDocument,
  saveDocument,
  saveDocumentAs,
  exportMarkdownFile,
})
</script>

<template>
  <div ref="shellRef" class="editor-shell">
    <div v-if="editor" class="toolbar">
      <button title="撤销" @click="editor.chain().focus().undo().run()">↶</button>
      <button title="重做" @click="editor.chain().focus().redo().run()">↷</button>
      <span class="sep" />
      <button :class="{ on: editor.isActive('heading', { level: 1 }) }" @click="editor.chain().focus().toggleHeading({ level: 1 }).run()">H1</button>
      <button :class="{ on: editor.isActive('heading', { level: 2 }) }" @click="editor.chain().focus().toggleHeading({ level: 2 }).run()">H2</button>
      <button :class="{ on: editor.isActive('heading', { level: 3 }) }" @click="editor.chain().focus().toggleHeading({ level: 3 }).run()">H3</button>
      <button :class="{ on: editor.isActive('paragraph') }" @click="editor.chain().focus().setParagraph().run()">正文</button>
      <span class="sep" />
      <button :class="{ on: editor.isActive('bold') }" title="加粗" @click="editor.chain().focus().toggleBold().run()"><b>B</b></button>
      <button :class="{ on: editor.isActive('italic') }" title="斜体" @click="editor.chain().focus().toggleItalic().run()"><i>I</i></button>
      <button :class="{ on: editor.isActive('underline') }" title="下划线（也可输入 ++文字++）" @click="editor.chain().focus().toggleUnderline().run()"><u>U</u></button>
      <button :class="{ on: editor.isActive('strike') }" title="删除线（也可输入 ~~文字~~）" @click="editor.chain().focus().toggleStrike().run()"><s>S</s></button>
      <button :class="{ on: editor.isActive('code') }" title="行内代码" @click="editor.chain().focus().toggleCode().run()">&lt;/&gt;</button>
      <button :class="{ on: editor.isActive('highlight') && !editor.getAttributes('highlight').color }" title="高亮（也可输入 ==文字==）" @click="editor.chain().focus().toggleHighlight().run()">高亮</button>
      <span class="hl-palette">
        <button
          v-for="c in HIGHLIGHT_COLORS"
          :key="c.value"
          class="swatch"
          :class="{ on: editor.isActive('highlight', { color: c.value }) }"
          :style="{ backgroundColor: c.value }"
          :title="`荧光笔：${c.name}`"
          @click="toggleHighlightColor(c.value)"
        />
      </span>
      <button :class="{ on: editor.isActive('wave') }" title="波浪线（也可输入 %%文字%%）" @click="editor.chain().focus().toggleMark('wave').run()">波浪线</button>
      <button :class="{ on: editor.isActive('blink') }" title="闪烁（也可输入 !!文字!!，默认红色）" @click="editor.chain().focus().toggleMark('blink').run()">闪烁</button>
      <span class="hl-palette">
        <button
          v-for="c in BLINK_COLORS"
          :key="c.value"
          class="swatch"
          :class="{ on: editor.isActive('blink', { color: c.value }) }"
          :style="{ backgroundColor: c.value }"
          :title="`闪烁颜色：${c.name}`"
          @click="toggleBlinkColor(c.value)"
        />
      </span>
      <button :class="{ on: editor.isActive('link') }" title="链接" @click="setLink">链接</button>
      <span class="sep" />
      <button :class="{ on: editor.isActive('bulletList') }" title="无序列表" @click="editor.chain().focus().toggleBulletList().run()">• 列表</button>
      <button :class="{ on: editor.isActive('orderedList') }" title="有序列表" @click="editor.chain().focus().toggleOrderedList().run()">1. 列表</button>
      <button :class="{ on: editor.isActive('taskList') }" title="任务列表" @click="editor.chain().focus().toggleTaskList().run()">☑ 任务</button>
      <button :class="{ on: editor.isActive('blockquote') }" title="引用" @click="editor.chain().focus().toggleBlockquote().run()">引用</button>
      <button :class="{ on: editor.isActive('codeBlock') }" title="代码块" @click="editor.chain().focus().toggleCodeBlock().run()">代码块</button>
      <button title="分割线" @click="editor.chain().focus().setHorizontalRule().run()">分割线</button>
      <button title="插入 3×3 表格" @click="editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()">表格</button>
      <span class="sep" />
      <button title="插入图片（也可粘贴或拖入）" @click="imageInput?.click()">图片</button>
      <button title="插入音频" @click="audioInput?.click()">音频</button>
      <button title="插入视频" @click="videoInput?.click()">视频</button>
      <button title="对选中的图片打码（先点击选中图片）" @click="openMaskDialog">打码</button>
      <button title="插入块级涂鸦（内联 SVG）" @click="openSketchDialog">涂鸦</button>
    </div>

    <EditorContent class="editor-content" :editor="editor" />

    <div v-if="maskOpen" class="modal-mask" @click.self="closeMask">
      <div class="modal-card">
        <h3>图片打码</h3>
        <p class="hint">在图片上按住拖动框选要打码的区域（可框选多处），应用后马赛克会写入图片像素，不可撤销。</p>
        <div class="mask-stage">
          <img :src="maskSrc" alt="打码预览" draggable="false" @dragstart.prevent />
          <div
            class="mask-overlay"
            @pointerdown="onMaskDown"
            @pointermove="onMaskMove"
            @pointerup="onMaskUp"
            @pointercancel="onMaskUp"
          >
            <div v-for="(r, i) in maskRects" :key="i" class="mask-rect" :style="rectStyle(r)" />
            <div v-if="draftRect" class="mask-rect draft" :style="rectStyle(draftRect)" />
          </div>
        </div>
        <div class="modal-actions">
          <button :disabled="!maskRects.length" @click="undoMaskRect">撤销上一块</button>
          <button :disabled="!maskRects.length" @click="clearMaskRects">清空</button>
          <span class="spacer" />
          <button @click="closeMask">取消</button>
          <button class="primary" :disabled="!maskRects.length || maskApplying" @click="applyMask">
            {{ maskApplying ? '处理中…' : '应用打码' }}
          </button>
        </div>
      </div>
    </div>

    <div v-if="sketchOpen" class="modal-mask" @click.self="closeSketchDialog">
      <div class="modal-card">
        <h3>块级涂鸦</h3>
        <p class="hint">在画布上按住拖动绘制，插入后为内联 SVG（矢量、可缩放）。</p>
        <canvas
          ref="sketchCanvas"
          class="sketch-canvas"
          :width="SKETCH_W"
          :height="SKETCH_H"
          @pointerdown="onSketchDown"
          @pointermove="onSketchMove"
          @pointerup="onSketchUp"
          @pointercancel="onSketchUp"
        />
        <div class="modal-actions">
          <label class="sketch-color">颜色 <input v-model="sketchColor" type="color" /></label>
          <button :disabled="!sketchHasStrokes" @click="undoSketchStroke">撤销一笔</button>
          <button :disabled="!sketchHasStrokes" @click="clearSketch">清空</button>
          <span class="spacer" />
          <button @click="closeSketchDialog">取消</button>
          <button class="primary" :disabled="!sketchHasStrokes" @click="insertSketch">插入涂鸦</button>
        </div>
      </div>
    </div>

    <input ref="imageInput" type="file" accept="image/*" multiple hidden @change="onFilePicked" />
    <input ref="audioInput" type="file" accept="audio/*" multiple hidden @change="onFilePicked" />
    <input ref="videoInput" type="file" accept="video/*" multiple hidden @change="onFilePicked" />
  </div>
  <footer class="status">
    <span>{{ editor?.storage.characterCount.characters() ?? 0 }} 字</span>
  </footer>
</template>