<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch, nextTick } from 'vue'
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
import { BgColor, Blink, SyntaxUnderline, TextColor, TextMask, Wave } from '../core/extensions/syntax'
import { Sketch, SKETCH_VIEWBOX } from '../core/extensions/sketch'
import { SearchHighlight, setSearchHighlights } from '../core/extensions/search'
import { findMatches } from '../core/search'
import { computeDocStats, extractOutline, type DocStats, type OutlineEntry } from '../core/editorMeta'
import { collectMediaUsage, mediaKindOfMime, type MediaKind } from '../core/mediaUsage'
import { embedExternalImages, hasExternalImage } from '../core/pasteImages'
import { makeVideoPoster, mediaKindOf, prepareImage } from '../core/media'
import { cropImageBlob, maxCropSide, normalizeCropInsets, widthAfterCrop } from '../core/imageCrop'
import { pdfFileName } from '../core/pdfExport'
import { DRAFT_ASSET_PREFIX, DRAFT_ASSET_RE, exportDocument, exportDraftDocument, importDocument, materializeAssets } from '../core/documentFile'
import { downloadFile, ensureHtmlName, pickOpenFile, saveDocumentFile } from '../io/fileAccess'
import {
  ACTIVE_DRAFT_KEY,
  clearDraft,
  listDraftAssetIds,
  listDrafts,
  loadDraft,
  loadDraftAsset,
  newDraftId,
  pruneOrphanDraftAssets,
  saveDraft,
  saveDraftAssets,
  type DraftRecord,
} from '../io/draftStore'
import { loadTabsState, persistTabsState, type DocTabMeta } from '../io/tabsStore'
import { htmlToMarkdown, markdownToHtml } from '../io/markdown'
import { getDesktopBridge } from '../platform/bridge'
import { DOMSerializer } from '@tiptap/pm/model'
import { NodeSelection } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'

function toggleMaskReveal(view: EditorView, el: HTMLElement): void {
  const { state } = view
  let pos = 0
  try {
    pos = view.posAtDOM(el, 0)
  } catch {
    return
  }
  let maskFrom = -1
  let revealed = false
  state.doc.descendants((node, nodePos) => {
    if (maskFrom >= 0) return false
    if (!node.isText) return true
    const mask = node.marks.find((m) => m.type.name === 'textMask')
    if (!mask) return false
    if (pos >= nodePos && pos <= nodePos + node.nodeSize) {
      maskFrom = nodePos
      revealed = Boolean(mask.attrs.revealed)
    }
    return false
  })
  if (maskFrom < 0) return
  const markType = state.schema.marks.textMask
  if (!markType) return
  const $from = state.doc.resolve(maskFrom)
  const parent = $from.parent
  const parentStart = $from.start()
  const children: Array<{ from: number; to: number; masked: boolean }> = []
  parent.forEach((child, offset) => {
    if (!child.isText) return
    children.push({
      from: parentStart + offset,
      to: parentStart + offset + child.nodeSize,
      masked: child.marks.some((m) => m.type.name === 'textMask'),
    })
  })
  let idx = children.findIndex((c) => maskFrom >= c.from && maskFrom <= c.to && c.masked)
  if (idx < 0) return
  let from = children[idx].from
  let to = children[idx].to
  for (let i = idx - 1; i >= 0 && children[i].masked; i--) from = children[i].from
  for (let i = idx + 1; i < children.length && children[i].masked; i++) to = children[i].to
  const mark = markType.create({ revealed: !revealed })
  const tr = state.tr.removeMark(from, to, markType).addMark(from, to, mark)
  view.dispatch(tr)
}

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
/** 当前活动标签页的草稿 id（与 IndexedDB 草稿记录共用同一 id） */
const tabs = ref<DocTabMeta[]>([])
const activeTabId = ref('')
const tabBusy = ref(false)
/** 网页版当前各标签页的 FileSystemFileHandle（仅内存） */
const tabHandles = new Map<string, FileSystemFileHandle>()
const draftManagerOpen = ref(false)
const draftList = ref<DraftRecord[]>([])
const draftBusy = ref(false)
const draftNotice = ref('')

/* ---------------- 查找替换状态 ---------------- */
const searchOpen = ref(false)
const findInput = ref<HTMLInputElement | null>(null)
const replaceInput = ref<HTMLInputElement | null>(null)
const searchQuery = ref('')
const replaceQuery = ref('')
const searchMatchCase = ref(false)
const searchMatches = ref<{ from: number; to: number }[]>([])
const searchCurrent = ref(-1)
let searchScrollRaf: number | null = null

/* 查找悬浮窗：可拖动、记住本次会话位置 */
const findPanelRef = ref<HTMLElement | null>(null)
const findPanelPos = reactive<{ x: number | null; y: number | null }>({ x: null, y: null })
const findPanelStyle = computed(() =>
  findPanelPos.x === null || findPanelPos.y === null
    ? {}
    : { left: `${findPanelPos.x}px`, top: `${findPanelPos.y}px`, right: 'auto' },
)
let findDragOffset: { dx: number; dy: number } | null = null

function clampFindPanel(x: number, y: number): { x: number; y: number } {
  const el = findPanelRef.value
  const w = el?.offsetWidth ?? 360
  const h = el?.offsetHeight ?? 160
  const maxX = Math.max(8, window.innerWidth - w - 8)
  const maxY = Math.max(8, window.innerHeight - h - 8)
  return { x: Math.min(Math.max(8, x), maxX), y: Math.min(Math.max(8, y), maxY) }
}

function startFindDrag(e: PointerEvent) {
  if (e.button !== 0) return
  if ((e.target as HTMLElement | null)?.closest('button, input')) return
  const el = findPanelRef.value
  if (!el) return
  const rect = el.getBoundingClientRect()
  const start = clampFindPanel(rect.left, rect.top)
  findPanelPos.x = start.x
  findPanelPos.y = start.y
  findDragOffset = { dx: e.clientX - start.x, dy: e.clientY - start.y }
  window.addEventListener('pointermove', onFindDrag)
  window.addEventListener('pointerup', stopFindDrag)
  window.addEventListener('pointercancel', stopFindDrag)
  e.preventDefault()
}

function onFindDrag(e: PointerEvent) {
  if (!findDragOffset) return
  const p = clampFindPanel(e.clientX - findDragOffset.dx, e.clientY - findDragOffset.dy)
  findPanelPos.x = p.x
  findPanelPos.y = p.y
}

function stopFindDrag() {
  findDragOffset = null
  window.removeEventListener('pointermove', onFindDrag)
  window.removeEventListener('pointerup', stopFindDrag)
  window.removeEventListener('pointercancel', stopFindDrag)
}

/* ---------------- 大纲与字数统计状态 ---------------- */
const outlineOpen = ref(false)
const outlineEntries = ref<OutlineEntry[]>([])
const activeOutlinePos = ref(-1)
const docStats = ref<DocStats>({ chars: 0, selectedChars: 0, lines: 0 })

/* ---------------- 行号 ---------------- */
const LINE_NUMBERS_KEY = 'litedoc:line-numbers'
function readLineNumbersPref(): boolean {
  try {
    return localStorage.getItem(LINE_NUMBERS_KEY) !== '0'
  } catch {
    return true
  }
}
/** 行号显示开关（默认打开，记入 localStorage） */
const lineNumbersOn = ref(readLineNumbersPref())
const editorBodyRef = ref<HTMLElement | null>(null)
const gutterLines = ref<{ n: number; top: number }[]>([])
let lineRaf: number | null = null
let lineResizeObserver: ResizeObserver | null = null

function toggleLineNumbers() {
  lineNumbersOn.value = !lineNumbersOn.value
  try {
    localStorage.setItem(LINE_NUMBERS_KEY, lineNumbersOn.value ? '1' : '0')
  } catch {
    /* 忽略 */
  }
  scheduleLineNumbers()
}

function scheduleLineNumbers() {
  if (lineRaf !== null) return
  lineRaf = requestAnimationFrame(() => {
    lineRaf = null
    refreshLineNumbers()
  })
}

/** 按渲染坐标计算每一行（段落/标题/列表项/代码块每行/硬换行/表格每行）的纵向位置，供左侧行号槽对齐 */
function refreshLineNumbers() {
  const ed = editor.value
  const wrap = editorBodyRef.value
  if (!ed || !wrap) {
    gutterLines.value = []
    return
  }
  const baseTop = wrap.getBoundingClientRect().top
  const tops: { top: number; mid: number }[] = []
  const pushCoords = (c: { top: number; bottom: number } | null) => {
    if (!c || !Number.isFinite(c.top)) return
    const top = Math.round(c.top - baseTop)
    if (top < 0) return
    if (tops.some((t) => Math.abs(t.top - top) < 6)) return
    const mid = (c.top + c.bottom) / 2 - baseTop
    tops.push({ top, mid })
  }
  try {
    ed.state.doc.descendants((node, pos) => {
      if (!node.isTextblock) return true
      const start = pos + 1
      const end = pos + node.nodeSize - 1
      const coordsAt = (p: number) => {
        try {
          return ed.view.coordsAtPos(Math.max(start, Math.min(p, end)))
        } catch {
          return null
        }
      }
      const first = coordsAt(start)
      if (first) pushCoords(first)
      if (node.type.name === 'codeBlock') {
        const parts = node.textContent.split('\n')
        let offset = 0
        for (let i = 0; i < parts.length - 1; i++) {
          offset += parts[i].length + 1
          const c = coordsAt(start + offset)
          if (c) pushCoords(c)
        }
      } else {
        let offset = 0
        node.forEach((child) => {
          if (child.type.name === 'hardBreak') {
            const c = coordsAt(start + offset + 1)
            if (c) pushCoords(c)
          }
          offset += child.nodeSize
        })
      }
      return false
    })
  } catch {
    /* 忽略：测量失败时保留空行号 */
  }
  tops.sort((a, b) => a.top - b.top)
  // 行号字号 12px（行高约 14px），按每行垂直中心居中
  gutterLines.value = tops.map((t, i) => ({ n: i + 1, top: Math.max(0, Math.round(t.mid - 7)) }))
}
const lineCount = computed(() => gutterLines.value.length)

/* ---------------- 资源面板状态 ---------------- */
interface ResourceItem {
  id: string
  mime: string
  kind: MediaKind
  size: number
  blobUrl: string
  usage: number
}
const resourcePanelOpen = ref(false)
const resourceItems = ref<ResourceItem[]>([])
const resourceTotalBytes = computed(() => resourceItems.value.reduce((sum, r) => sum + r.size, 0))
const unusedResourceCount = computed(() => resourceItems.value.filter((r) => r.usage === 0).length)
const referencedResourceCount = computed(() => resourceItems.value.filter((r) => r.usage > 0).length)

/* ---------------- 粘贴提示 ---------------- */
const pasteNotice = ref('')
let pasteNoticeTimer: number | null = null

/* ---------------- 图片选中与裁剪 ---------------- */
interface SelectedImageInfo {
  pos: number
  src: string
  alt: string
  width: number | null
}
const selectedImage = ref<SelectedImageInfo | null>(null)

function refreshSelectedImage() {
  const ed = editor.value
  if (!ed) {
    selectedImage.value = null
    return
  }
  const sel = ed.state.selection
  if (sel instanceof NodeSelection && sel.node.type.name === 'image') {
    const attrs = sel.node.attrs
    const w = parseInt(String(attrs.width ?? ''), 10)
    selectedImage.value = {
      pos: sel.from,
      src: typeof attrs.src === 'string' ? attrs.src : '',
      alt: typeof attrs.alt === 'string' ? attrs.alt : '',
      width: Number.isFinite(w) && w > 0 ? w : null,
    }
  } else {
    selectedImage.value = null
  }
}

const cropOpen = ref(false)
const cropTarget = ref<SelectedImageInfo | null>(null)
const cropLeft = ref(0)
const cropRight = ref(0)
const cropTop = ref(0)
const cropBottom = ref(0)
const cropBusy = ref(false)
const cropError = ref('')
const cropNatural = ref({ width: 0, height: 0 })
const cropWidth = computed(() => Math.max(1, 100 - cropLeft.value - cropRight.value))
const cropHeight = computed(() => Math.max(1, 100 - cropTop.value - cropBottom.value))
const hasCrop = computed(() => cropLeft.value + cropRight.value + cropTop.value + cropBottom.value > 0)
const cropOutputSize = computed(() => {
  const w = Math.round((cropNatural.value.width * cropWidth.value) / 100)
  const h = Math.round((cropNatural.value.height * cropHeight.value) / 100)
  return w > 0 && h > 0 ? `${w} × ${h} px` : ''
})

function openCropDialog() {
  const info = selectedImage.value
  if (!info) return
  cropTarget.value = { ...info }
  cropLeft.value = 0
  cropRight.value = 0
  cropTop.value = 0
  cropBottom.value = 0
  cropError.value = ''
  cropNatural.value = { width: 0, height: 0 }
  cropOpen.value = true
}

function closeCropDialog() {
  if (cropBusy.value) return
  cropOpen.value = false
  cropTarget.value = null
}

function setCropSide(side: 'left' | 'right' | 'top' | 'bottom', raw: number) {
  const opposite =
    side === 'left' ? cropRight.value : side === 'right' ? cropLeft.value : side === 'top' ? cropBottom.value : cropTop.value
  const value = Math.max(0, Math.min(maxCropSide(opposite), Math.round(Number.isFinite(raw) ? raw : 0)))
  if (side === 'left') cropLeft.value = value
  else if (side === 'right') cropRight.value = value
  else if (side === 'top') cropTop.value = value
  else cropBottom.value = value
}

function onCropSlider(side: 'left' | 'right' | 'top' | 'bottom', e: Event) {
  setCropSide(side, Number((e.target as HTMLInputElement).value))
}

function onCropImageLoad(e: Event) {
  const el = e.target as HTMLImageElement
  cropNatural.value = { width: el.naturalWidth || 0, height: el.naturalHeight || 0 }
}

function resetCrop() {
  cropLeft.value = 0
  cropRight.value = 0
  cropTop.value = 0
  cropBottom.value = 0
}

async function applyCrop() {
  const target = cropTarget.value
  const ed = editor.value
  if (!target || !ed || cropBusy.value) return
  const insets = normalizeCropInsets({
    left: cropLeft.value,
    right: cropRight.value,
    top: cropTop.value,
    bottom: cropBottom.value,
  })
  if (insets.left + insets.right + insets.top + insets.bottom <= 0) return
  cropBusy.value = true
  cropError.value = ''
  try {
    const res = await fetch(target.src)
    if (!res.ok) throw new Error(`读取原图失败（${res.status}）`)
    const sourceBlob = await res.blob()
    const cropped = await cropImageBlob(sourceBlob, insets)
    const asset = await pool.addBlob(cropped)
    const cur = editor.value
    if (!cur) return
    const node = cur.state.doc.nodeAt(target.pos)
    if (!node || node.type.name !== 'image') {
      cropError.value = '图片位置已变化，请关闭后重新选中图片'
      return
    }
    const oldWidth = Number.isFinite(Number(node.attrs.width)) && Number(node.attrs.width) > 0
      ? Number(node.attrs.width)
      : null
    const newWidth = widthAfterCrop(oldWidth, insets)
    const tr = cur.state.tr.setNodeMarkup(target.pos, undefined, {
      ...node.attrs,
      src: asset.blobUrl,
      width: newWidth,
      external: null,
    })
    cur.view.dispatch(tr)
    cur.commands.setNodeSelection(target.pos)
    cropOpen.value = false
    cropTarget.value = null
    refreshSelectedImage()
    showPasteNotice('图片已裁剪')
  } catch (err) {
    console.warn('[LiteDoc] 裁剪图片失败：', err)
    cropError.value = '裁剪失败：图片可能来自跨域外链，或格式不受支持'
  } finally {
    cropBusy.value = false
  }
}

function showPasteNotice(message: string) {
  pasteNotice.value = message
  if (pasteNoticeTimer !== null) clearTimeout(pasteNoticeTimer)
  pasteNoticeTimer = window.setTimeout(() => {
    pasteNotice.value = ''
    pasteNoticeTimer = null
  }, 6000)
}

/* ---------------- 标签页状态 ---------------- */

function persistTabsNow() {
  persistTabsState(tabs.value, activeTabId.value)
  try {
    if (activeTabId.value) localStorage.setItem(ACTIVE_DRAFT_KEY, activeTabId.value)
  } catch {
    /* 忽略 */
  }
}

/** 把当前编辑器的标题 / 文件名 / 未保存状态同步到活动标签页（有变化时才写 localStorage） */
function syncActiveTabMeta() {
  const tab = tabs.value.find((t) => t.id === activeTabId.value)
  if (!tab) return
  const title = docTitle.value.trim() || '未命名文档'
  const name = fileName.value || '未命名文档.html'
  if (tab.title === title && tab.fileName === name && tab.dirty === dirty.value && tab.desktopPath === desktopPath) {
    return
  }
  tab.title = title
  tab.fileName = name
  tab.dirty = dirty.value
  tab.desktopPath = desktopPath
  persistTabsNow()
}

/** 把当前标签页状态落到标签列表并冲刷草稿（切换 / 新建 / 打开前调用） */
async function parkActiveTab(): Promise<void> {
  syncActiveTabMeta()
  if (!activeTabId.value) return
  // 切走前必须落盘一次：即使标签页处于“已保存/未改动”状态，草稿库里也要有它的最新内容，
  // 否则切回来时找不到草稿会被重置成空白。
  draftDirty = true
  await flushDraft()
}

function formatDraftTime(ts: number): string {
  try {
    return new Date(ts).toLocaleString('zh-CN', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return new Date(ts).toLocaleString()
  }
}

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
    TextColor,
    BgColor,
    TextMask,
    SearchHighlight,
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
    handleDOMEvents: {
      click(view, event) {
        const target = event.target as HTMLElement | null
        const masked = target && typeof target.closest === 'function' ? target.closest('span.ld-mask') : null
        if (masked) toggleMaskReveal(view, masked as HTMLElement)
        return false
      },
    },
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
  onCreate: () => {
    refreshEditorMeta()
    refreshSelectedImage()
  },
  onSelectionUpdate: () => {
    updateActiveOutline()
    refreshDocStats()
    refreshSelectedImage()
  },
  onUpdate: () => {
    if (applying) return
    markDirty()
    if (searchOpen.value) refreshSearch(false)
    refreshEditorMeta()
    refreshSelectedImage()
    if (resourcePanelOpen.value) refreshResources()
  },
})

/* ---------------- 文档文件操作 ---------------- */

function baseName(name: string): string {
  return name.replace(/\.[^.]+$/, '')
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
  syncActiveTabMeta()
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

/** 生成指定草稿 id 的完整快照，并增量写入尚未落盘的草稿资源 */
async function composeDraftRecord(id: string): Promise<{ record: DraftRecord; assetIds: string[] } | null> {
  const ed = editor.value
  if (!ed) return null
  const { html, assetIds } = exportDraftDocument({
    title: docTitle.value.trim() || '未命名文档',
    bodyHtml: ed.getHTML(),
    pool,
  })
  for (const a of pool.all()) {
    if (!assetIds.includes(a.id) || draftAssetIds.has(a.id)) continue
    await saveDraftAssets([{ id: a.id, mime: a.mime, base64: a.base64 }])
    draftAssetIds.add(a.id)
  }
  return {
    record: {
      id,
      html,
      title: docTitle.value.trim() || '未命名文档',
      fileName: fileName.value,
      updatedAt: Date.now(),
    },
    assetIds,
  }
}

/** 把草稿快照与尚未落盘的资源增量写入 IndexedDB（失败不影响编辑，保留 draftDirty 待下次重试） */
async function doPersistDraft() {
  try {
    if (!activeTabId.value) return
    const built = await composeDraftRecord(activeTabId.value)
    if (!built) return
    await saveDraft(built.record)
    // 快照落盘后再清理所有草稿都不再引用的资源，避免影响其它已保存草稿
    await pruneOrphanDraftAssets()
    try {
      draftAssetIds = new Set(await listDraftAssetIds())
    } catch {
      /* 忽略 */
    }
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

/** 关闭/删除某个标签页时清掉它的草稿记录，并更新资源缓存 */
async function clearTabDraft(id: string) {
  cancelDraftTimer()
  draftDirty = false
  try {
    await persistChain
    await clearDraft(id)
    try {
      draftAssetIds = new Set(await listDraftAssetIds())
    } catch {
      draftAssetIds.clear()
    }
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

/** 把解析好的正文与资源池装入编辑器（不决定 dirty 状态，由调用方设置） */
async function mountDocument(bodyHtml: string, nextPool: AssetPool, title: string, name: string): Promise<boolean> {
  const ed = editor.value
  if (!ed) {
    nextPool.dispose()
    return false
  }
  applying = true
  try {
    ed.commands.setContent(bodyHtml, { emitUpdate: false })
    docTitle.value = title || '未命名文档'
    fileName.value = name || '未命名文档.html'
  } finally {
    applying = false
  }
  replacePool(nextPool)
  closeSearchPanel()
  closeResourcePanel()
  refreshEditorMeta()
  cancelDraftTimer()
  draftDirty = false
  try {
    draftAssetIds = new Set(await listDraftAssetIds())
  } catch {
    draftAssetIds = new Set()
  }
  return true
}

/** 把指定草稿记录加载进编辑器；dirtyAfter 决定标签页状态点（草稿恢复 / 打开草稿默认黄色未保存） */
async function loadDraftRecord(draft: DraftRecord, dirtyAfter = true) {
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
  await mountDocument(
    imported.bodyHtml,
    nextPool,
    draft.title || imported.title || '未命名文档',
    draft.fileName || '未命名文档.html',
  )
  dirty.value = dirtyAfter
}

/** 激活指定标签页：读取其草稿正文（没有草稿则显示空白文档）并恢复标题、原文件路径等状态 */
async function activateTab(tabId: string, alreadyParked = false) {
  const target = tabs.value.find((t) => t.id === tabId)
  if (!target) return
  if (!alreadyParked) await parkActiveTab()
  activeTabId.value = tabId
  let draft: DraftRecord | null = null
  try {
    draft = await loadDraft(tabId)
  } catch {
    draft = null
  }
  if (draft?.html) {
    await loadDraftRecord(draft, target.dirty)
  } else {
    resetBlankDocument()
    applying = true
    try {
      docTitle.value = target.title || '未命名文档'
      fileName.value = target.fileName || '未命名文档.html'
    } finally {
      applying = false
    }
    dirty.value = target.dirty
    try {
      draftAssetIds = new Set(await listDraftAssetIds())
    } catch {
      draftAssetIds = new Set()
    }
  }
  fileHandle = tabHandles.get(tabId) ?? null
  desktopPath = target.desktopPath ?? null
  syncActiveTabMeta()
  persistTabsNow()
}

/** 切换标签页（暴露给顶栏标签栏） */
async function switchTab(tabId: string) {
  if (tabBusy.value || tabId === activeTabId.value) return
  if (!tabs.value.some((t) => t.id === tabId)) return
  tabBusy.value = true
  try {
    await activateTab(tabId)
  } catch (err) {
    console.warn('[LiteDoc] 切换标签页失败：', err)
  } finally {
    tabBusy.value = false
  }
}

/** 关闭标签页：未保存的先冲刷草稿并保留在“草稿”中；已保存/空白则清掉其草稿记录 */
async function closeTab(tabId: string) {
  if (tabBusy.value) return
  const idx = tabs.value.findIndex((t) => t.id === tabId)
  if (idx < 0) return
  const target = tabs.value[idx]
  const isActive = tabId === activeTabId.value
  const unsaved = isActive ? dirty.value : target.dirty
  if (unsaved) {
    const label = (isActive ? docTitle.value : target.title)?.trim() || '未命名文档'
    const ok = window.confirm(`《${label}》有未保存的修改，关闭后仍可在“草稿”中找回，确定关闭？`)
    if (!ok) return
  }
  tabBusy.value = true
  try {
    if (isActive) {
      if (unsaved) {
        await flushDraft()
      } else {
        cancelDraftTimer()
        draftDirty = false
        await persistChain
      }
    }
    tabs.value.splice(idx, 1)
    tabHandles.delete(tabId)
    if (!unsaved) {
      try {
        await clearDraft(tabId)
      } catch {
        /* 忽略 */
      }
      try {
        draftAssetIds = new Set(await listDraftAssetIds())
      } catch {
        /* 忽略 */
      }
    }
    if (!tabs.value.length) {
      activeTabId.value = ''
      createBlankTab(true)
    } else if (isActive) {
      const next = tabs.value[Math.min(idx, tabs.value.length - 1)]
      activeTabId.value = ''
      await activateTab(next.id, true)
    } else {
      persistTabsNow()
    }
  } catch (err) {
    console.warn('[LiteDoc] 关闭标签页失败：', err)
  } finally {
    tabBusy.value = false
    if (draftManagerOpen.value) void refreshDrafts()
  }
}

/** 启动时静默恢复标签页工作区（优先新标签页状态，其次兼容旧版单草稿） */
async function tryRestoreDraft() {
  try {
    const stored = loadTabsState()
    if (stored) {
      tabs.value = stored.tabs
      const target = stored.tabs.find((t) => t.id === stored.activeId) ?? stored.tabs[0]
      activeTabId.value = target.id
      tabHandles.clear()
      let draft: DraftRecord | null = null
      try {
        draft = await loadDraft(target.id)
      } catch {
        draft = null
      }
      if (draft?.html) {
        await loadDraftRecord(draft, target.dirty)
      } else {
        resetBlankDocument()
        applying = true
        try {
          docTitle.value = target.title || '未命名文档'
          fileName.value = target.fileName || '未命名文档.html'
        } finally {
          applying = false
        }
        dirty.value = target.dirty
        try {
          draftAssetIds = new Set(await listDraftAssetIds())
        } catch {
          draftAssetIds = new Set()
        }
      }
      desktopPath = target.desktopPath ?? null
      syncActiveTabMeta()
      persistTabsNow()
      return
    }
    // 兼容旧版本：读取上一活动草稿或最近更新的草稿，作为一个标签页恢复
    let draft: DraftRecord | null = null
    try {
      const savedId = localStorage.getItem(ACTIVE_DRAFT_KEY)
      if (savedId) draft = await loadDraft(savedId)
    } catch {
      /* 忽略 */
    }
    if (!draft?.html) {
      const all = await listDrafts()
      draft = all.find((d) => d.html) ?? null
    }
    if (draft?.html) {
      tabs.value = [
        {
          id: draft.id,
          title: draft.title || '未命名文档',
          fileName: draft.fileName || '未命名文档.html',
          dirty: true,
          desktopPath: null,
        },
      ]
      activeTabId.value = draft.id
      await loadDraftRecord(draft, true)
      syncActiveTabMeta()
      persistTabsNow()
      return
    }
    createBlankTab(false)
    draftDirty = true
    await flushDraft()
  } catch (err) {
    console.warn('[LiteDoc] 恢复草稿失败：', err)
    if (!tabs.value.length) createBlankTab(false)
  }
}

/** 清空为空白文档（不删除草稿记录） */
function resetBlankDocument() {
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
  closeSearchPanel()
  closeResourcePanel()
  refreshEditorMeta()
  fileHandle = null
  desktopPath = null
  dirty.value = false
  draftDirty = false
  cancelDraftTimer()
}

/** 新建一个空白标签页；reset=false 用于首次启动保留欢迎示例内容 */
function createBlankTab(reset = true) {
  if (reset) resetBlankDocument()
  const id = newDraftId()
  tabs.value.push({
    id,
    title: docTitle.value.trim() || '未命名文档',
    fileName: fileName.value || '未命名文档.html',
    dirty: dirty.value,
    desktopPath: desktopPath,
  })
  activeTabId.value = id
  persistTabsNow()
}

async function newDocument() {
  if (tabBusy.value) return
  tabBusy.value = true
  try {
    await parkActiveTab()
    createBlankTab(true)
  } finally {
    tabBusy.value = false
  }
}

async function openFromFile(file: File, handle: FileSystemFileHandle | null, dPath: string | null = null) {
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
  await parkActiveTab()
  const title = imported.title || baseName(file.name) || '未命名文档'
  const mounted = await mountDocument(imported.bodyHtml, nextPool, title, file.name)
  if (!mounted) return
  const id = newDraftId()
  fileHandle = handle
  desktopPath = dPath
  if (handle) tabHandles.set(id, handle)
  dirty.value = false
  tabs.value.push({ id, title, fileName: file.name, dirty: false, desktopPath: dPath })
  activeTabId.value = id
  syncActiveTabMeta()
  persistTabsNow()
  // 立即把新标签页正文写入草稿库，便于下次启动恢复标签页
  draftDirty = true
  void flushDraft()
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
  const name = ensureHtmlName(title)
  await parkActiveTab()
  const mounted = await mountDocument(html, nextPool, title, name)
  if (!mounted) return
  const id = newDraftId()
  fileHandle = null
  desktopPath = dPath
  tabs.value.push({ id, title, fileName: name, dirty: true, desktopPath: dPath })
  activeTabId.value = id
  markDirty()
  persistTabsNow()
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

/** 导出当前文档为 PDF：桌面版由主进程直接保存文件；网页版打开打印窗口，由用户选择“另存为 PDF” */
async function exportPdfFile(): Promise<void> {
  try {
    const html = buildDocumentHtml()
    const name = pdfFileName(fileName.value, docTitle.value)
    const desktop = getDesktopBridge()
    if (desktop) {
      const saved = await desktop.exportPdf({ suggestedName: name, html })
      if (saved) showPasteNotice(`已导出 PDF：${saved.name}`)
      return
    }
    const printWin = window.open('', '_blank', 'width=920,height=760')
    if (!printWin) {
      window.alert('浏览器拦截了新窗口，请允许本站点弹出窗口后重试导出 PDF。')
      return
    }
    printWin.document.open()
    printWin.document.write(html)
    printWin.document.close()
    const triggerPrint = () => {
      try {
        printWin.focus()
        printWin.print()
      } catch (err) {
        console.warn('[LiteDoc] 调用打印失败：', err)
      }
    }
    const waitAndPrint = () => {
      const doc = printWin.document
      const images = Array.from(doc.images ?? [])
      const pending = images
        .filter((img) => !img.complete)
        .map(
          (img) =>
            new Promise<void>((resolve) => {
              img.addEventListener('load', () => resolve(), { once: true })
              img.addEventListener('error', () => resolve(), { once: true })
              window.setTimeout(resolve, 5000)
            }),
        )
      const fonts = doc.fonts?.ready ?? Promise.resolve()
      Promise.all([fonts, ...pending])
        .then(() => window.setTimeout(triggerPrint, 300))
        .catch(() => window.setTimeout(triggerPrint, 300))
    }
    if (printWin.document.readyState === 'complete') waitAndPrint()
    else printWin.addEventListener('load', waitAndPrint, { once: true })
    showPasteNotice('已打开打印窗口，请在打印对话框中选择“另存为 PDF”')
  } catch (err) {
    console.error('[LiteDoc] 导出 PDF 失败：', err)
    window.alert('导出 PDF 失败，请重试。')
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
    if (res.handle && activeTabId.value) tabHandles.set(activeTabId.value, res.handle)
    fileName.value = res.filename
    dirty.value = false
    // 标签页内容仍保留在草稿库中用于重启恢复；仅更新标签页状态为已保存（绿灯）
    syncActiveTabMeta()
    persistTabsNow()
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

/* ---------------- 大纲与字数统计 ---------------- */

function refreshOutline() {
  const ed = editor.value
  if (!ed) return
  outlineEntries.value = extractOutline(ed.state.doc)
  updateActiveOutline()
}

function updateActiveOutline() {
  const ed = editor.value
  if (!ed) return
  let active = -1
  for (const entry of outlineEntries.value) {
    if (entry.pos < ed.state.selection.from) active = entry.pos
    else break
  }
  activeOutlinePos.value = active
}

function refreshDocStats() {
  const ed = editor.value
  if (!ed) return
  const { from, to, empty } = ed.state.selection
  docStats.value = computeDocStats(ed.state.doc, {
    chars: ed.storage.characterCount?.characters?.() ?? ed.state.doc.textContent.length,
    from,
    to,
    empty,
  })
}

function refreshEditorMeta() {
  refreshOutline()
  refreshDocStats()
  refreshLineNumbers()
}

function toggleOutline() {
  outlineOpen.value = !outlineOpen.value
  if (outlineOpen.value) refreshEditorMeta()
}

function jumpToHeading(entry: OutlineEntry) {
  const ed = editor.value
  if (!ed) return
  const target = Math.min(entry.pos + 1, ed.state.doc.content.size)
  ed.chain().focus().setTextSelection(target).scrollIntoView().run()
  activeOutlinePos.value = entry.pos
}

/* ---------------- 资源面板 ---------------- */

function formatResourceSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`
}

function resourceKindLabel(kind: MediaKind): string {
  if (kind === 'image') return '图片'
  if (kind === 'audio') return '音频'
  if (kind === 'video') return '视频'
  return '文件'
}

function refreshResources() {
  const ed = editor.value
  if (!ed) return
  const usage = collectMediaUsage(ed.state.doc, (url) => pool.idOfBlobUrl(url))
  const items: ResourceItem[] = pool.all().map((asset) => ({
    id: asset.id,
    mime: asset.mime,
    kind: mediaKindOfMime(asset.mime),
    size: asset.size,
    blobUrl: asset.blobUrl,
    usage: usage.get(asset.id) ?? 0,
  }))
  items.sort((a, b) => {
    const aRef = a.usage > 0 ? 0 : 1
    const bRef = b.usage > 0 ? 0 : 1
    return aRef - bRef || b.size - a.size
  })
  resourceItems.value = items
}

function openResourcePanel() {
  resourcePanelOpen.value = true
  refreshResources()
}

function closeResourcePanel() {
  resourcePanelOpen.value = false
}

function removeUnusedResource(id: string) {
  if (pool.remove(id)) refreshResources()
}

function removeAllUnusedResources() {
  const unused = resourceItems.value.filter((r) => r.usage === 0)
  if (!unused.length) return
  const bytes = unused.reduce((sum, r) => sum + r.size, 0)
  if (!window.confirm(`释放 ${unused.length} 个未引用资源（共 ${formatResourceSize(bytes)}）？`)) return
  const referencedIds = resourceItems.value.filter((r) => r.usage > 0).map((r) => r.id)
  pool.deleteUnused(referencedIds)
  refreshResources()
}

/* ---------------- 查找与替换 ---------------- */

const searchSummary = computed(() => {
  if (!searchQuery.value) return ''
  if (!searchMatches.value.length) return '无匹配'
  return `${searchCurrent.value + 1}/${searchMatches.value.length}`
})

function scrollToCurrentSearchMatch() {
  if (searchScrollRaf !== null) cancelAnimationFrame(searchScrollRaf)
  searchScrollRaf = requestAnimationFrame(() => {
    searchScrollRaf = null
    const el = editor.value?.view.dom.querySelector('.ld-search-current')
    if (el && typeof (el as HTMLElement).scrollIntoView === 'function') {
      ;(el as HTMLElement).scrollIntoView({ block: 'center', behavior: 'smooth' })
    }
  })
}

function applySearchHighlights() {
  const ed = editor.value
  if (!ed) return
  setSearchHighlights(ed.view, searchMatches.value, searchCurrent.value)
  if (searchCurrent.value >= 0 && searchMatches.value.length) scrollToCurrentSearchMatch()
}

function refreshSearch(resetCurrent: boolean) {
  const ed = editor.value
  if (!ed) return
  const q = searchQuery.value
  if (!q) {
    searchMatches.value = []
    searchCurrent.value = -1
    setSearchHighlights(ed.view, [], -1)
    return
  }
  const matches = findMatches(ed.state.doc, q, searchMatchCase.value)
  searchMatches.value = matches
  if (!matches.length) {
    searchCurrent.value = -1
    setSearchHighlights(ed.view, [], -1)
    return
  }
  if (resetCurrent || searchCurrent.value < 0 || searchCurrent.value >= matches.length) searchCurrent.value = 0
  applySearchHighlights()
}

function selectedSearchText(): string {
  const ed = editor.value
  if (!ed) return ''
  const { from, to, empty } = ed.state.selection
  if (empty) return ''
  const text = ed.state.doc.textBetween(from, to, ' ').trim()
  return text && text.length <= 80 && !text.includes('\n') ? text : ''
}

function openFindPanel(focusReplace = false) {
  searchOpen.value = true
  const sel = selectedSearchText()
  if (sel) searchQuery.value = sel
  void nextTick(() => {
    refreshSearch(Boolean(sel))
    if (findPanelPos.x !== null && findPanelPos.y !== null) {
      const p = clampFindPanel(findPanelPos.x, findPanelPos.y)
      findPanelPos.x = p.x
      findPanelPos.y = p.y
    }
    const target = focusReplace ? replaceInput.value : findInput.value
    target?.focus()
    target?.select()
  })
}

function closeSearchPanel() {
  searchOpen.value = false
  if (searchScrollRaf !== null) {
    cancelAnimationFrame(searchScrollRaf)
    searchScrollRaf = null
  }
  const ed = editor.value
  if (ed) setSearchHighlights(ed.view, [], -1)
}

function nextSearchMatch(delta: number) {
  if (!searchMatches.value.length) {
    refreshSearch(true)
    return
  }
  const len = searchMatches.value.length
  searchCurrent.value = (searchCurrent.value + delta + len) % len
  applySearchHighlights()
}

function replaceCurrentMatch() {
  const ed = editor.value
  const m = searchMatches.value[searchCurrent.value]
  if (!ed || !m) return
  ed.view.dispatch(ed.state.tr.insertText(replaceQuery.value, m.from, m.to))
  refreshSearch(false)
}

function replaceAllMatches() {
  const ed = editor.value
  const matches = searchMatches.value
  if (!ed || !matches.length) return
  const tr = ed.state.tr
  for (let i = matches.length - 1; i >= 0; i--) {
    tr.insertText(replaceQuery.value, matches[i].from, matches[i].to)
  }
  ed.view.dispatch(tr)
  refreshSearch(true)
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
  } else if (key === 'f' && !e.shiftKey) {
    e.preventDefault()
    openFindPanel(false)
  } else if (key === 'h' && !e.shiftKey) {
    e.preventDefault()
    openFindPanel(true)
  } else if (key === 'n' && !e.shiftKey) {
    e.preventDefault()
    void newDocument()
  }
}

watch(searchQuery, () => {
  if (searchOpen.value) refreshSearch(true)
})
watch(searchMatchCase, () => {
  if (searchOpen.value) refreshSearch(true)
})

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

/** 尝试抓取并内嵌网页外链图片；跨域/失败返回 null，由调用方保留外链并标记 */
async function embedRemoteImage(url: string): Promise<string | null> {
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), 10000)
  try {
    const res = await fetch(url, {
      mode: 'cors',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: controller.signal,
    })
    if (!res.ok) return null
    let blob = await res.blob()
    if (!blob.type) {
      const ext = /\.(png|jpe?g|gif|webp|bmp|svg)(?:[?#]|$)/i.exec(url)?.[1]?.toLowerCase() ?? ''
      const mime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext ? `image/${ext}` : ''
      if (mime) blob = new Blob([blob], { type: mime })
    }
    if (!blob.type.startsWith('image/')) return null
    const prepared = await prepareImage(blob)
    const asset = await pool.addBlob(prepared.blob)
    return asset.blobUrl
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

function onPasteCapture(e: ClipboardEvent) {
  const files = e.clipboardData ? Array.from(e.clipboardData.files) : []
  const media = files.filter((f) => mediaKindOf(f) !== null)
  if (media.length) {
    e.preventDefault()
    e.stopPropagation()
    void insertFiles(media)
    return
  }
  const html = e.clipboardData?.getData('text/html') ?? ''
  if (!html || !hasExternalImage(html)) return
  const ed = editor.value
  if (!ed) return
  e.preventDefault()
  e.stopPropagation()
  const from = ed.state.selection.from
  const to = ed.state.selection.to
  void (async () => {
    try {
      const result = await embedExternalImages(html, embedRemoteImage)
      const cur = editor.value
      if (!cur) return
      const max = cur.state.doc.content.size
      const start = Math.min(from, max)
      const end = Math.min(to, max)
      const target = start === end ? start : { from: start, to: end }
      cur.chain().focus().insertContentAt(target, result.html).run()
      if (result.failed > 0) showPasteNotice(`已保留 ${result.failed} 张外链图片（无法内嵌）`)
      else if (result.embedded > 0) showPasteNotice(`已内嵌 ${result.embedded} 张图片`)
    } catch (err) {
      console.warn('[LiteDoc] 粘贴网页图片处理失败，退回原样粘贴：', err)
      const cur = editor.value
      if (cur) {
        const max = cur.state.doc.content.size
        const start = Math.min(from, max)
        const end = Math.min(to, max)
        const target = start === end ? start : { from: start, to: end }
        cur.chain().focus().insertContentAt(target, html).run()
      }
    }
  })()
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

/* ---------------- 荧光笔 / 文本打码 / 块级涂鸦 ---------------- */

type ToolbarColorItem = 'highlight' | 'fg' | 'bg' | 'blink'

interface ColorChoice {
  value: string
  name: string
}

const COLOR_PRESETS: Record<ToolbarColorItem, ColorChoice[]> = {
  highlight: [
    { value: '#ffe58a', name: '黄色' },
    { value: '#b8f2c9', name: '绿色' },
    { value: '#bfe3ff', name: '蓝色' },
    { value: '#ffd0e6', name: '粉色' },
    { value: '#e3d3ff', name: '紫色' },
    { value: '#ffd8a8', name: '橙色' },
    { value: '#b9f3f0', name: '青色' },
    { value: '#e5e7eb', name: '灰色' },
  ],
  fg: [
    { value: '#1f2328', name: '黑色' },
    { value: '#6b7280', name: '灰色' },
    { value: '#d93025', name: '红色' },
    { value: '#d97706', name: '橙色' },
    { value: '#16a34a', name: '绿色' },
    { value: '#2563eb', name: '蓝色' },
    { value: '#7c3aed', name: '紫色' },
    { value: '#db2777', name: '玫红' },
  ],
  bg: [
    { value: '#fff3bf', name: '黄色' },
    { value: '#d3f9d8', name: '绿色' },
    { value: '#d0ebff', name: '蓝色' },
    { value: '#ffdeeb', name: '粉色' },
    { value: '#e5dbff', name: '紫色' },
    { value: '#ffe8cc', name: '橙色' },
    { value: '#c5f6fa', name: '青色' },
    { value: '#e9ecef', name: '灰色' },
  ],
  blink: [
    { value: '#e5484d', name: '红色' },
    { value: '#d97706', name: '橙色' },
    { value: '#16a34a', name: '绿色' },
    { value: '#2563eb', name: '蓝色' },
    { value: '#7c3aed', name: '紫色' },
    { value: '#db2777', name: '玫红' },
    { value: '#0891b2', name: '青色' },
    { value: '#1f2328', name: '黑色' },
  ],
}

const COLOR_DEFAULT: Record<ToolbarColorItem, string> = {
  highlight: '#ffe58a',
  fg: '#1f2328',
  bg: '#fff3bf',
  blink: '#e5484d',
}

const COLOR_STORAGE_KEY: Record<ToolbarColorItem, string> = {
  highlight: 'litedoc:highlight-color',
  fg: 'litedoc:fg-color',
  bg: 'litedoc:bg-color',
  blink: 'litedoc:blink-color',
}

const COLOR_META: Record<ToolbarColorItem, { label: string; title: string; clear: string }> = {
  highlight: { label: '高亮', title: '高亮（也可输入 ==文字==）', clear: '清除高亮' },
  fg: { label: '字体颜色', title: '字体颜色', clear: '恢复默认色' },
  bg: { label: '背景色', title: '文字背景色', clear: '清除背景色' },
  blink: { label: '闪烁', title: '闪烁（也可输入 !!文字!!）', clear: '取消闪烁' },
}

/** 工具栏顺序：高亮、字体颜色、背景色、波浪线、闪烁 */
const COLOR_TOOLBAR: ReadonlyArray<ToolbarColorItem | 'wave'> = ['highlight', 'fg', 'bg', 'wave', 'blink']

function readColorPref(key: string, fallback: string): string {
  try {
    return localStorage.getItem(key) || fallback
  } catch {
    return fallback
  }
}

function saveColorPref(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* 忽略 */
  }
}

/** 最近一次选择的高亮/字体/背景/闪烁颜色（记住偏好，工具栏常驻只保留主按钮，颜色面板点开才显示） */
const lastColor = reactive<Record<ToolbarColorItem, string>>({
  highlight: readColorPref(COLOR_STORAGE_KEY.highlight, COLOR_DEFAULT.highlight),
  fg: readColorPref(COLOR_STORAGE_KEY.fg, COLOR_DEFAULT.fg),
  bg: readColorPref(COLOR_STORAGE_KEY.bg, COLOR_DEFAULT.bg),
  blink: readColorPref(COLOR_STORAGE_KEY.blink, COLOR_DEFAULT.blink),
})
const openColorPop = ref<'' | ToolbarColorItem>('')

function toggleColorPop(kind: ToolbarColorItem) {
  openColorPop.value = openColorPop.value === kind ? '' : kind
}

function onColorPopMouseDown(e: MouseEvent) {
  if (!openColorPop.value) return
  const target = e.target as HTMLElement | null
  if (!target?.closest?.('.tb-split')) openColorPop.value = ''
}

function onColorPopKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape' && openColorPop.value) openColorPop.value = ''
}

function isColorActive(kind: ToolbarColorItem): boolean {
  const ed = editor.value
  if (!ed) return false
  if (kind === 'highlight') return ed.isActive('highlight')
  if (kind === 'blink') return ed.isActive('blink')
  if (kind === 'fg') return ed.isActive('textColor')
  return ed.isActive('bgColor')
}

/** 主按钮：用最近一次选中的颜色切换对应标记（无选区时作用于后续输入） */
function toggleColorMain(kind: ToolbarColorItem) {
  const ed = editor.value
  if (!ed) return
  const color = lastColor[kind]
  const chain = ed.chain().focus()
  if (kind === 'highlight') chain.toggleHighlight({ color }).run()
  else if (kind === 'blink') chain.toggleMark('blink', { color }).run()
  else if (kind === 'fg') chain.toggleMark('textColor', { color }).run()
  else chain.toggleMark('bgColor', { color }).run()
}

/** 从面板选色：记住偏好；有选区时立即应用到选中文字 */
function applyColor(kind: ToolbarColorItem, color: string) {
  lastColor[kind] = color
  saveColorPref(COLOR_STORAGE_KEY[kind], color)
  openColorPop.value = ''
  const ed = editor.value
  if (!ed) return
  if (ed.state.selection.empty) {
    ed.chain().focus().run()
    return
  }
  const chain = ed.chain().focus()
  if (kind === 'highlight') chain.setHighlight({ color }).run()
  else if (kind === 'blink') chain.setMark('blink', { color }).run()
  else if (kind === 'fg') chain.setMark('textColor', { color }).run()
  else chain.setMark('bgColor', { color }).run()
}

function clearColor(kind: ToolbarColorItem) {
  const ed = editor.value
  if (!ed) return
  openColorPop.value = ''
  const chain = ed.chain().focus()
  if (kind === 'highlight') chain.unsetHighlight().run()
  else if (kind === 'blink') chain.unsetMark('blink').run()
  else if (kind === 'fg') chain.unsetMark('textColor').run()
  else chain.unsetMark('bgColor').run()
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

// 窗口 / 浏览器标签标题：「当前标签页标题 - LiteDoc」
watch(
  () => docTitle.value.trim() || '未命名文档',
  (title) => {
    document.title = `${title} - LiteDoc`
  },
  { immediate: true },
)

/* ---------------- 顶部菜单命令 ---------------- */

/** 在标签页标题处改名：同步文档标题与建议文件名，并标记为未保存 */
function renameActiveTab(raw: string) {
  const title = raw.trim().replace(/[\\/:*?"<>|]/g, '_') || '未命名文档'
  const ext = /\.md$/i.test(fileName.value) ? '.md' : '.html'
  const name = ensureHtmlName(title).replace(/\.html?$/i, ext)
  if (title === docTitle.value && name === fileName.value) return
  docTitle.value = title
  fileName.value = name
  markDirty()
  syncActiveTabMeta()
  persistTabsNow()
}

function menuUndo() {
  editor.value?.chain().focus().undo().run()
}

function menuRedo() {
  editor.value?.chain().focus().redo().run()
}

function menuSelectAll() {
  editor.value?.chain().focus().selectAll().run()
}

function menuClipboard(kind: 'cut' | 'copy' | 'paste') {
  const ed = editor.value
  if (!ed) return
  ed.commands.focus()
  try {
    document.execCommand(kind)
  } catch {
    /* 忽略：部分浏览器禁止脚本触发剪贴板命令 */
  }
}

function menuFind() {
  openFindPanel(false)
}

function menuReplace() {
  openFindPanel(true)
}

/* ---- 顶部“编辑/视图”菜单：裁剪、资源 ---- */

function menuCropImage() {
  if (!selectedImage.value) {
    showPasteNotice('请先点击选中要裁剪的图片')
    return
  }
  openCropDialog()
}

function menuResource() {
  openResourcePanel()
}

/* ---- 顶部“插入”菜单命令 ---- */

function menuInsertImage() {
  imageInput.value?.click()
}

function menuInsertAudio() {
  audioInput.value?.click()
}

function menuInsertVideo() {
  videoInput.value?.click()
}

function menuInsertTable() {
  editor.value?.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()
}

function menuInsertRule() {
  editor.value?.chain().focus().setHorizontalRule().run()
}

function menuOpenSketch() {
  openSketchDialog()
}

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

async function refreshDrafts() {
  try {
    draftList.value = await listDrafts()
  } catch (err) {
    console.warn('[LiteDoc] 读取草稿列表失败：', err)
    draftList.value = []
  }
}

async function openDraftManager() {
  draftNotice.value = ''
  draftManagerOpen.value = true
  await refreshDrafts()
}

function closeDraftManager() {
  draftManagerOpen.value = false
}

async function saveCurrentAsDraft() {
  if (draftBusy.value) return
  draftBusy.value = true
  try {
    const id = newDraftId()
    const built = await composeDraftRecord(id)
    if (!built) return
    await saveDraft(built.record)
    await pruneOrphanDraftAssets()
    draftNotice.value = '已保存为新草稿'
    await refreshDrafts()
  } catch (err) {
    console.warn('[LiteDoc] 另存为草稿失败：', err)
    window.alert('保存草稿失败，请重试。')
  } finally {
    draftBusy.value = false
  }
}

async function openDraftById(id: string) {
  if (draftBusy.value) return
  const target = draftList.value.find((d) => d.id === id)
  if (!target) return
  if (tabs.value.some((t) => t.id === id)) {
    draftManagerOpen.value = false
    await switchTab(id)
    return
  }
  draftBusy.value = true
  try {
    await parkActiveTab()
    const tab: DocTabMeta = {
      id,
      title: target.title || '未命名文档',
      fileName: target.fileName || '未命名文档.html',
      dirty: true,
      desktopPath: null,
    }
    tabs.value.push(tab)
    activeTabId.value = id
    fileHandle = null
    desktopPath = null
    await loadDraftRecord(target, true)
    syncActiveTabMeta()
    persistTabsNow()
    draftManagerOpen.value = false
  } catch (err) {
    console.warn('[LiteDoc] 打开草稿失败：', err)
    window.alert('打开草稿失败，请重试。')
  } finally {
    draftBusy.value = false
  }
}

async function deleteDraftById(id: string) {
  if (draftBusy.value) return
  const target = draftList.value.find((d) => d.id === id)
  if (!target) return
  const label = target.title?.trim() || '未命名文档'
  if (!window.confirm(`确定删除草稿《${label}》？此操作不可恢复。`)) return
  draftBusy.value = true
  try {
    const tabIdx = tabs.value.findIndex((t) => t.id === id)
    const isActiveTab = id === activeTabId.value
    if (isActiveTab) {
      cancelDraftTimer()
      draftDirty = false
      await persistChain
    }
    if (tabIdx >= 0) {
      tabs.value.splice(tabIdx, 1)
      tabHandles.delete(id)
    }
    await clearDraft(id)
    try {
      draftAssetIds = new Set(await listDraftAssetIds())
    } catch {
      /* 忽略 */
    }
    if (isActiveTab) {
      if (tabs.value.length) {
        const next = tabs.value[Math.min(tabIdx, tabs.value.length - 1)]
        activeTabId.value = ''
        await activateTab(next.id, true)
      } else {
        activeTabId.value = ''
        createBlankTab(true)
      }
    } else if (tabIdx >= 0) {
      persistTabsNow()
    }
    draftNotice.value = '已删除草稿'
    await refreshDrafts()
  } catch (err) {
    console.warn('[LiteDoc] 删除草稿失败：', err)
    window.alert('删除草稿失败，请重试。')
  } finally {
    draftBusy.value = false
  }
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
  document.addEventListener('mousedown', onColorPopMouseDown)
  document.addEventListener('keydown', onColorPopKeydown)
  if (typeof ResizeObserver !== 'undefined' && editorBodyRef.value) {
    lineResizeObserver = new ResizeObserver(() => scheduleLineNumbers())
    lineResizeObserver.observe(editorBodyRef.value)
  }
  refreshLineNumbers()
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
  document.removeEventListener('mousedown', onColorPopMouseDown)
  document.removeEventListener('keydown', onColorPopKeydown)
  stopFindDrag()
  lineResizeObserver?.disconnect()
  lineResizeObserver = null
  if (lineRaf !== null) {
    cancelAnimationFrame(lineRaf)
    lineRaf = null
  }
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
  if (pasteNoticeTimer !== null) clearTimeout(pasteNoticeTimer)
  editor.value?.destroy()
  pool.dispose()
})

defineExpose({
  docTitle,
  fileName,
  dirty,
  tabs,
  activeTabId,
  switchTab,
  closeTab,
  newDocument,
  openDocument,
  saveDocument,
  saveDocumentAs,
  exportMarkdownFile,
  exportPdfFile,
  openDraftManager,
  outlineOpen,
  toggleOutline,
  lineNumbersOn,
  toggleLineNumbers,
  renameActiveTab,
  menuUndo,
  menuRedo,
  menuSelectAll,
  menuClipboard,
  menuFind,
  menuReplace,
  menuCropImage,
  menuResource,
  menuInsertImage,
  menuInsertAudio,
  menuInsertVideo,
  menuInsertTable,
  menuInsertRule,
  menuOpenSketch,
})
</script>

<template>
  <div class="editor-with-outline" :class="{ 'outline-open': outlineOpen }">
    <div class="editor-main">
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
      <template v-for="kind in COLOR_TOOLBAR" :key="kind">
        <button v-if="kind === 'wave'" :class="{ on: editor.isActive('wave') }" title="波浪线（也可输入 %%文字%%）" @click="editor.chain().focus().toggleMark('wave').run()">波浪线</button>
        <span v-else class="tb-split" :class="{ open: openColorPop === kind }">
          <button
            :class="{ on: isColorActive(kind) }"
            :title="COLOR_META[kind].title"
            @mousedown.prevent
            @click="toggleColorMain(kind)"
          >{{ COLOR_META[kind].label }}<span class="tb-color-dot" :style="{ backgroundColor: lastColor[kind] }"></span></button>
          <button
            class="tb-caret"
            type="button"
            :title="`${COLOR_META[kind].label}：更多颜色 / 自定义`"
            aria-label="选择颜色"
            :aria-expanded="openColorPop === kind"
            @mousedown.prevent
            @click="toggleColorPop(kind)"
          >▾</button>
          <div v-if="openColorPop === kind" class="tb-color-pop" role="menu">
            <div class="tb-color-grid">
              <button
                v-for="c in COLOR_PRESETS[kind]"
                :key="c.value"
                class="tb-color-chip"
                type="button"
                role="menuitem"
                :class="{ on: lastColor[kind].toLowerCase() === c.value.toLowerCase() }"
                :style="{ backgroundColor: c.value }"
                :title="c.name"
                :aria-label="c.name"
                @mousedown.prevent
                @click="applyColor(kind, c.value)"
              />
            </div>
            <div class="tb-color-foot">
              <label class="tb-color-custom" title="自定义颜色">
                <input
                  type="color"
                  :value="lastColor[kind]"
                  aria-label="自定义颜色"
                  @change="applyColor(kind, ($event.target as HTMLInputElement).value)"
                />
                自定义…
              </label>
              <button class="tb-color-clear" type="button" @mousedown.prevent @click="clearColor(kind)">{{ COLOR_META[kind].clear }}</button>
            </div>
          </div>
        </span>
      </template>
      <button :class="{ on: editor.isActive('link') }" title="链接" @click="setLink">链接</button>
      <button :class="{ on: editor.isActive('textMask') }" title="给选中文字打码（隐藏显示，点击可查看）" @click="editor.chain().focus().toggleMark('textMask').run()">打码</button>
      <span class="sep" />
      <button :class="{ on: editor.isActive('bulletList') }" title="无序列表" @click="editor.chain().focus().toggleBulletList().run()">• 列表</button>
      <button :class="{ on: editor.isActive('orderedList') }" title="有序列表" @click="editor.chain().focus().toggleOrderedList().run()">1. 列表</button>
      <button :class="{ on: editor.isActive('taskList') }" title="任务列表" @click="editor.chain().focus().toggleTaskList().run()">☑ 任务</button>
      <button :class="{ on: editor.isActive('blockquote') }" title="引用" @click="editor.chain().focus().toggleBlockquote().run()">引用</button>
      <button :class="{ on: editor.isActive('codeBlock') }" title="代码块" @click="editor.chain().focus().toggleCodeBlock().run()">代码块</button>
    </div>

    <div
      v-if="searchOpen"
      ref="findPanelRef"
      class="find-panel"
      :style="findPanelStyle"
      role="dialog"
      aria-label="查找与替换"
      @keydown.esc.stop.prevent="closeSearchPanel"
    >
      <div class="find-head" title="按住拖动悬浮窗" @pointerdown="startFindDrag">
        <span class="find-grip" aria-hidden="true">⋮⋮</span>
        <span class="find-title">查找与替换</span>
        <span class="spacer" />
        <button title="关闭 (Esc)" @click="closeSearchPanel">✕</button>
      </div>
      <div class="find-row">
        <input
          ref="findInput"
          v-model="searchQuery"
          class="find-input"
          type="text"
          placeholder="查找内容"
          @keydown.enter.prevent="nextSearchMatch($event.shiftKey ? -1 : 1)"
        />
        <span class="find-count">{{ searchSummary }}</span>
        <button :class="{ on: searchMatchCase }" title="区分大小写" @click="searchMatchCase = !searchMatchCase">Aa</button>
        <button :disabled="!searchMatches.length" title="上一个 (Shift+Enter)" @click="nextSearchMatch(-1)">↑</button>
        <button :disabled="!searchMatches.length" title="下一个 (Enter)" @click="nextSearchMatch(1)">↓</button>
      </div>
      <div class="find-row">
        <input
          ref="replaceInput"
          v-model="replaceQuery"
          class="find-input"
          type="text"
          placeholder="替换为"
          @keydown.enter.prevent="replaceCurrentMatch"
        />
        <button :disabled="!searchMatches.length" title="替换当前匹配" @click="replaceCurrentMatch">替换</button>
        <button :disabled="!searchMatches.length" title="替换全部匹配" @click="replaceAllMatches">全部替换</button>
      </div>
    </div>

    <div ref="editorBodyRef" class="editor-body" :class="{ 'with-line-numbers': lineNumbersOn }">
      <div v-show="lineNumbersOn" class="line-gutter" aria-hidden="true">
        <span
          v-for="line in gutterLines"
          :key="line.n"
          class="line-number"
          :style="{ top: line.top + 'px' }"
          >{{ line.n }}</span
        >
      </div>
      <EditorContent class="editor-content" :editor="editor" />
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

    <div v-if="cropOpen && cropTarget" class="modal-mask" @click.self="closeCropDialog">
      <div class="modal-card crop-card">
        <h3>裁剪图片</h3>
        <p class="hint">拖动滑块设置四周裁剪比例，虚线框外区域将被裁掉；裁剪会生成新图片（GIF 动图仅保留当前帧）。</p>
        <div class="crop-preview">
          <div class="crop-stage">
            <img :src="cropTarget.src" alt="" draggable="false" @load="onCropImageLoad" />
            <div
              class="crop-frame"
              :style="{
                left: cropLeft + '%',
                top: cropTop + '%',
                width: cropWidth + '%',
                height: cropHeight + '%',
              }"
            />
          </div>
        </div>
        <div class="crop-controls">
          <label>左 {{ cropLeft }}% <input type="range" min="0" :max="maxCropSide(cropRight)" :value="cropLeft" @input="onCropSlider('left', $event)" /></label>
          <label>右 {{ cropRight }}% <input type="range" min="0" :max="maxCropSide(cropLeft)" :value="cropRight" @input="onCropSlider('right', $event)" /></label>
          <label>上 {{ cropTop }}% <input type="range" min="0" :max="maxCropSide(cropBottom)" :value="cropTop" @input="onCropSlider('top', $event)" /></label>
          <label>下 {{ cropBottom }}% <input type="range" min="0" :max="maxCropSide(cropTop)" :value="cropBottom" @input="onCropSlider('bottom', $event)" /></label>
        </div>
        <p v-if="cropOutputSize" class="crop-dims">裁剪后尺寸：{{ cropOutputSize }}（保留 {{ cropWidth }}% × {{ cropHeight }}%）</p>
        <p v-if="cropError" class="crop-error">{{ cropError }}</p>
        <div class="modal-actions">
          <button :disabled="!hasCrop || cropBusy" @click="resetCrop">重置</button>
          <span class="spacer" />
          <button :disabled="cropBusy" @click="closeCropDialog">取消</button>
          <button class="primary" :disabled="!hasCrop || cropBusy" @click="applyCrop">{{ cropBusy ? '裁剪中…' : '应用裁剪' }}</button>
        </div>
      </div>
    </div>

    <div v-if="draftManagerOpen" class="modal-mask" @click.self="closeDraftManager">
      <div class="modal-card draft-card">
        <h3>草稿管理</h3>
        <p class="hint">编辑内容会自动保存为草稿，下次启动直接恢复。可将当前文档另存为独立草稿，或打开 / 删除已有草稿。</p>
        <div class="draft-toolbar">
          <button class="primary" :disabled="draftBusy" @click="saveCurrentAsDraft">保存当前为草稿</button>
          <span v-if="draftNotice" class="draft-notice">{{ draftNotice }}</span>
        </div>
        <div class="draft-list">
          <div v-if="!draftList.length" class="draft-empty">暂无草稿</div>
          <div v-for="d in draftList" :key="d.id" class="draft-item">
            <div class="draft-info">
              <div class="draft-name">
                {{ d.title?.trim() || '未命名文档' }}
                <span v-if="d.id === activeTabId" class="draft-badge">当前</span>
              </div>
              <div class="draft-meta">{{ formatDraftTime(d.updatedAt) }} · {{ d.fileName || '未命名文档.html' }}</div>
            </div>
            <button :disabled="draftBusy" @click="openDraftById(d.id)">打开</button>
            <button class="danger" :disabled="draftBusy" @click="deleteDraftById(d.id)">删除</button>
          </div>
        </div>
        <div class="modal-actions">
          <span class="spacer" />
          <button @click="closeDraftManager">关闭</button>
        </div>
      </div>
    </div>

    <div v-if="resourcePanelOpen" class="modal-mask" @click.self="closeResourcePanel">
      <div class="modal-card resource-card">
        <h3>文档资源</h3>
        <p class="hint">列出文档中嵌入的图片、音频、视频。未引用的资源不会进入导出文件，可在此释放以节省内存。</p>
        <div class="resource-summary">
          <span>共 {{ resourceItems.length }} 个资源 · {{ formatResourceSize(resourceTotalBytes) }}</span>
          <span>已引用 {{ referencedResourceCount }} · 未引用 {{ unusedResourceCount }}</span>
          <span class="spacer" />
          <button class="danger" :disabled="!unusedResourceCount" @click="removeAllUnusedResources">
            清理未引用（{{ unusedResourceCount }}）
          </button>
        </div>
        <div class="resource-list">
          <div v-if="!resourceItems.length" class="draft-empty">暂无嵌入资源</div>
          <div v-for="r in resourceItems" :key="r.id" class="resource-item">
            <div class="resource-thumb">
              <img v-if="r.kind === 'image'" :src="r.blobUrl" alt="" />
              <span v-else>{{ resourceKindLabel(r.kind) }}</span>
            </div>
            <div class="resource-info">
              <div class="resource-name">
                {{ resourceKindLabel(r.kind) }} · {{ r.mime }}
                <span class="resource-id">#{{ r.id.slice(0, 8) }}</span>
              </div>
              <div class="resource-meta">
                {{ formatResourceSize(r.size) }} · {{ r.usage ? `已引用 ${r.usage} 处` : '未引用' }}
              </div>
            </div>
            <span class="resource-badge" :class="{ unused: !r.usage }">{{ r.usage ? '已引用' : '未引用' }}</span>
            <button v-if="!r.usage" class="danger" @click="removeUnusedResource(r.id)">删除</button>
          </div>
        </div>
        <div class="modal-actions">
          <span class="spacer" />
          <button @click="closeResourcePanel">关闭</button>
        </div>
      </div>
    </div>

    <input ref="imageInput" type="file" accept="image/*" multiple hidden @change="onFilePicked" />
    <input ref="audioInput" type="file" accept="audio/*" multiple hidden @change="onFilePicked" />
    <input ref="videoInput" type="file" accept="video/*" multiple hidden @change="onFilePicked" />
  </div>
      <footer class="status">
        <span>{{ docStats.chars }} 字 · {{ lineCount }} 行</span>
        <span v-if="docStats.selectedChars > 0"> · 选中 {{ docStats.selectedChars }} 字</span>
        <span v-if="pasteNotice" class="paste-notice"> · {{ pasteNotice }}</span>
      </footer>
    </div>
    <aside v-if="outlineOpen" class="outline-panel">
      <div class="outline-title">大纲</div>
      <div v-if="!outlineEntries.length" class="outline-empty">暂无标题</div>
      <button
        v-for="entry in outlineEntries"
        :key="entry.pos"
        class="outline-item"
        :class="[`outline-level-${entry.level}`, { on: entry.pos === activeOutlinePos }]"
        :title="entry.text"
        @click="jumpToHeading(entry)"
      >
        {{ entry.text }}
      </button>
    </aside>
  </div>
</template>