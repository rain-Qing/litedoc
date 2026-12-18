<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import RichEditor from './editor/RichEditor.vue'
import SyntaxHelpButton from './help/SyntaxHelpButton.vue'
import { getDesktopBridge, type DesktopServiceStatus } from './platform/bridge'
import {
  applyTheme,
  readStoredTheme,
  resolveInitialTheme,
  toggleTheme,
  type ThemeMode,
} from './core/theme'

const editorRef = ref<InstanceType<typeof RichEditor> | null>(null)
const desktop = getDesktopBridge()
const service = ref<DesktopServiceStatus | null>(null)
let offService: (() => void) | null = null
const theme = ref<ThemeMode>(resolveInitialTheme())
let themeMedia: MediaQueryList | null = null

function onToggleTheme() {
  theme.value = toggleTheme(theme.value)
}

function onSystemThemeChange(e: MediaQueryListEvent) {
  // 用户尚未手动选择过主题时，跟随系统变化
  if (readStoredTheme()) return
  theme.value = e.matches ? 'dark' : 'light'
  applyTheme(theme.value)
}

function onTitleInput(e: Event) {
  const el = editorRef.value
  if (el) el.docTitle = (e.target as HTMLInputElement).value
}

/** 点击服务状态：运行中 → 默认浏览器打开站点；已关闭 → 打开服务管理面板 */
function onServiceClick() {
  if (!desktop || !service.value) return
  if (service.value.running && service.value.url) desktop.openExternal(service.value.url)
  else desktop.openServicePanel()
}

onMounted(async () => {
  themeMedia = window.matchMedia?.('(prefers-color-scheme: dark)') ?? null
  themeMedia?.addEventListener?.('change', onSystemThemeChange)
  if (!desktop) return
  try {
    service.value = await desktop.getServiceStatus()
    offService = desktop.onServiceStatus((s) => {
      service.value = s
    })
  } catch (err) {
    console.warn('[LiteDoc] 读取服务状态失败：', err)
  }
})

onBeforeUnmount(() => {
  offService?.()
  themeMedia?.removeEventListener?.('change', onSystemThemeChange)
})
</script>

<template>
  <header class="topbar">
    <input
      class="doc-title"
      type="text"
      placeholder="未命名文档"
      :value="editorRef?.docTitle ?? ''"
      @input="onTitleInput"
    />
    <span class="file-state">{{ editorRef?.fileName }}</span>
    <span class="spacer" />
    <button
      class="theme-toggle"
      :title="theme === 'dark' ? '切换到浅色主题' : '切换到暗色主题'"
      @click="onToggleTheme"
    >{{ theme === 'dark' ? '浅色' : '暗色' }}</button>
    <button :class="{ on: editorRef?.outlineOpen }" title="显示/隐藏大纲目录" @click="editorRef?.toggleOutline()">大纲</button>
    <button title="草稿管理（自动保存草稿、另存为草稿、打开/删除）" @click="editorRef?.openDraftManager()">草稿</button>
    <button title="新建空白文档" @click="editorRef?.newDocument()">新建</button>
    <button title="打开本地 .html / .md 文档 (Ctrl+O)" @click="editorRef?.openDocument()">打开</button>
    <button title="保存到原文件 (Ctrl+S)" @click="editorRef?.saveDocument()">保存</button>
    <button title="另存为新文件 (Ctrl+Shift+S)" @click="editorRef?.saveDocumentAs()">另存为</button>
    <button title="导出为 Markdown（图片/音视频以 data URI 内嵌）" @click="editorRef?.exportMarkdownFile()">导出MD</button>
    <button title="导出为 PDF（桌面版直接保存；网页版打开打印窗口选择“另存为 PDF”）" @click="editorRef?.exportPdfFile()">导出PDF</button>
    <template v-if="desktop">
      <span class="topbar-sep" />
      <button
        v-if="service"
        class="service-chip"
        :class="{ on: service.running }"
        :title="service.running ? '服务运行中，点击用默认浏览器打开站点' : '服务已关闭，点击打开服务管理'"
        @click="onServiceClick"
      >
        {{ service.running ? '● ' + service.url + ' ↗' : '○ 服务已关闭' }}
      </button>
      <button title="服务管理" @click="desktop.openServicePanel()">服务</button>
    </template>
  </header>
  <div v-if="editorRef && editorRef.tabs.length" class="tabbar" role="tablist" aria-label="文档标签页">
    <div
      v-for="t in editorRef.tabs"
      :key="t.id"
      class="doc-tab"
      :class="{ active: t.id === editorRef.activeTabId }"
      role="tab"
      :aria-selected="t.id === editorRef.activeTabId"
      :title="`${t.title || '未命名文档'} · ${t.fileName || '未命名文档.html'}`"
      @click="editorRef?.switchTab(t.id)"
    >
      <span class="doc-tab-title">{{ t.title || '未命名文档' }}</span>
      <span
        class="doc-tab-dot"
        :class="t.dirty ? 'is-dirty' : 'is-saved'"
        :title="t.dirty ? '有改动未保存' : '已保存'"
      ></span>
      <button class="doc-tab-close" type="button" title="关闭标签页" @click.stop="editorRef?.closeTab(t.id)">×</button>
    </div>
    <button class="tab-add" type="button" title="新建标签页" @click="editorRef?.newDocument()">＋</button>
  </div>
  <main class="page">
    <RichEditor ref="editorRef" />
  </main>
  <SyntaxHelpButton />
</template>