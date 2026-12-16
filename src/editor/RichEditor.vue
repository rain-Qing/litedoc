<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { EditorContent, useEditor } from '@tiptap/vue-3'
import StarterKit from '@tiptap/starter-kit'
import Highlight from '@tiptap/extension-highlight'
import Placeholder from '@tiptap/extension-placeholder'
import CharacterCount from '@tiptap/extension-character-count'
import { TableKit } from '@tiptap/extension-table'
import TaskList from '@tiptap/extension-task-list'
import TaskItem from '@tiptap/extension-task-item'
import { AssetPool } from '../core/assetPool'
import { DocImage } from '../core/extensions/image'
import { Audio } from '../core/extensions/audio'
import { Video } from '../core/extensions/video'
import { makeVideoPoster, mediaKindOf, prepareImage } from '../core/media'
import { exportDocument, importDocument, materializeAssets } from '../core/documentFile'
import { downloadFile, ensureHtmlName, pickOpenFile, saveDocumentFile } from '../io/fileAccess'
import { AUTOSAVE_KEY, clearDraft, loadDraft, saveDraft } from '../io/draftStore'
import { htmlToMarkdown, markdownToHtml } from '../io/markdown'
import { getDesktopBridge } from '../platform/bridge'
import { DOMSerializer } from '@tiptap/pm/model'

const pool = new AssetPool()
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

const editor = useEditor({
  content: `
    <h1>未命名文档</h1>
    <p>直接开始写作。输入 <code># </code> 创建标题、<code>**加粗**</code>、<code>- </code> 列表，或选中文字使用上方工具栏。图片支持粘贴或拖入，音视频用工具栏按钮插入。</p>
    <p><mark>高亮</mark>、<u>下划线</u>、<s>删除线</s> 都已可用。</p>
  `,
  extensions: [
    StarterKit.configure({
      link: { openOnClick: false },
    }),
    Highlight,
    Placeholder.configure({ placeholder: '开始写作…' }),
    CharacterCount,
    TableKit.configure({ table: { resizable: true } }),
    TaskList,
    TaskItem.configure({ nested: true }),
    DocImage,
    Audio,
    Video,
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
    dirty.value = true
    scheduleDraftSave()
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

function scheduleDraftSave() {
  cancelDraftTimer()
  draftTimer = window.setTimeout(() => {
    draftTimer = null
    void persistDraft()
  }, DRAFT_DEBOUNCE_MS)
}

/** 把当前文档快照写入 IndexedDB（失败不影响编辑） */
async function persistDraft() {
  try {
    const html = buildDocumentHtml()
    await saveDraft({
      id: AUTOSAVE_KEY,
      html,
      title: docTitle.value,
      fileName: fileName.value,
      updatedAt: Date.now(),
    })
  } catch (err) {
    console.warn('[LiteDoc] 草稿保存失败（已忽略）：', err)
  }
}

/** 清掉已落盘的草稿 */
async function discardPersistedDraft() {
  cancelDraftTimer()
  try {
    await clearDraft()
  } catch {
    /* 忽略 */
  }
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
      return
    }
    const ed = editor.value
    if (!ed) return
    pool.dispose()
    const imported = await importDocument(draft.html, pool)
    applying = true
    ed.commands.setContent(imported.bodyHtml, { emitUpdate: false })
    docTitle.value = draft.title || imported.title || '未命名文档'
    fileName.value = draft.fileName || '未命名文档.html'
    applying = false
    dirty.value = true
  } catch (err) {
    console.warn('[LiteDoc] 恢复草稿失败：', err)
  }
}

function newDocument() {
  if (!confirmDiscard()) return
  const ed = editor.value
  if (!ed) return
  pool.dispose()
  applying = true
  ed.commands.setContent('<h1>未命名文档</h1><p></p>', { emitUpdate: false })
  docTitle.value = '未命名文档'
  fileName.value = '未命名文档.html'
  applying = false
  fileHandle = null
  desktopPath = null
  dirty.value = false
  void discardPersistedDraft()
}

async function openFromFile(file: File, handle: FileSystemFileHandle | null, dPath: string | null = null) {
  if (!confirmDiscard()) return
  try {
    const text = await file.text()
    pool.dispose()
    const imported = await importDocument(text, pool)
    applying = true
    editor.value?.commands.setContent(imported.bodyHtml, { emitUpdate: false })
    docTitle.value = imported.title || baseName(file.name) || '未命名文档'
    fileName.value = file.name
    applying = false
    fileHandle = handle
    desktopPath = dPath
    dirty.value = false
    void discardPersistedDraft()
  } catch (err) {
    console.error('[LiteDoc] 打开失败：', err)
    window.alert('打开失败：文件无法解析为 HTML 文档。')
  }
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

/** 导入 Markdown：extraFiles 为同批拖入的配图（按文件名解析相对路径） */
async function importMarkdownFromFiles(mdFile: File, extraFiles: File[] = [], dPath: string | null = null) {
  if (!confirmDiscard()) return
  try {
    const mdText = await mdFile.text()
    const images = extraFiles.filter((f) => mediaKindOf(f) === 'image')
    pool.dispose()
    const html = await markdownToHtml(mdText, {
      resolveImage: async (src) => {
        const name = imageBaseName(src)
        const f =
          images.find((x) => x.name === name) ?? images.find((x) => x.name.toLowerCase() === name.toLowerCase())
        if (!f) return null
        const { blob } = await prepareImage(f)
        const asset = await pool.addBlob(blob)
        return asset.blobUrl
      },
    })
    const title = baseName(mdFile.name) || '未命名文档'
    applying = true
    editor.value?.commands.setContent(html, { emitUpdate: false })
    docTitle.value = title
    fileName.value = ensureHtmlName(title)
    applying = false
    fileHandle = null
    desktopPath = dPath
    dirty.value = true
    void discardPersistedDraft()
  } catch (err) {
    console.error('[LiteDoc] 导入 Markdown 失败：', err)
    window.alert('导入 Markdown 失败。')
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
  const html = files.find(isHtmlFile)
  if (html) {
    e.preventDefault()
    e.stopPropagation()
    void openFromFile(html, null)
    return
  }
  const mdFile = files.find(isMarkdownFile)
  if (mdFile) {
    e.preventDefault()
    e.stopPropagation()
    void importMarkdownFromFiles(
      mdFile,
      files.filter((f) => f !== mdFile),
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

watch(
  docTitle,
  () => {
    if (applying) return
    dirty.value = true
    scheduleDraftSave()
  },
  { flush: 'sync' },
)

function onPageHide() {
  if (draftTimer !== null) {
    cancelDraftTimer()
    void persistDraft()
  }
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown)
  window.addEventListener('pagehide', onPageHide)
  const el = shellRef.value
  if (el) {
    el.addEventListener('paste', onPasteCapture, true)
    el.addEventListener('drop', onDropCapture, true)
    el.addEventListener('dragover', onDragOverCapture, true)
    el.addEventListener('copy', onCopyCapture, true)
  }
  void tryRestoreDraft()
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  window.removeEventListener('pagehide', onPageHide)
  const el = shellRef.value
  if (el) {
    el.removeEventListener('paste', onPasteCapture, true)
    el.removeEventListener('drop', onDropCapture, true)
    el.removeEventListener('dragover', onDragOverCapture, true)
    el.removeEventListener('copy', onCopyCapture, true)
  }
  // 还有待写入的草稿：尽量在编辑器销毁前落盘
  if (draftTimer !== null) {
    cancelDraftTimer()
    void persistDraft()
  }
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
      <button :class="{ on: editor.isActive('underline') }" title="下划线" @click="editor.chain().focus().toggleUnderline().run()"><u>U</u></button>
      <button :class="{ on: editor.isActive('strike') }" title="删除线" @click="editor.chain().focus().toggleStrike().run()"><s>S</s></button>
      <button :class="{ on: editor.isActive('code') }" title="行内代码" @click="editor.chain().focus().toggleCode().run()">&lt;/&gt;</button>
      <button :class="{ on: editor.isActive('highlight') }" title="高亮" @click="editor.chain().focus().toggleHighlight().run()">高亮</button>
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
    </div>

    <EditorContent class="editor-content" :editor="editor" />

    <input ref="imageInput" type="file" accept="image/*" multiple hidden @change="onFilePicked" />
    <input ref="audioInput" type="file" accept="audio/*" multiple hidden @change="onFilePicked" />
    <input ref="videoInput" type="file" accept="video/*" multiple hidden @change="onFilePicked" />
  </div>
  <footer class="status">
    <span>{{ editor?.storage.characterCount.characters() ?? 0 }} 字</span>
  </footer>
</template>