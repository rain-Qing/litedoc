<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import RichEditor from './editor/RichEditor.vue'
import SyntaxHelpButton from './help/SyntaxHelpButton.vue'
import { getDesktopBridge, type DesktopServiceStatus } from './platform/bridge'
import type { DocTabMeta } from './io/tabsStore'
import {
  applyTheme,
  readStoredTheme,
  resolveInitialTheme,
  toggleTheme,
  type ThemeMode,
} from './core/theme'

interface MenuItem {
  label?: string
  shortcut?: string
  action?: () => unknown
  disabled?: boolean
  checked?: () => boolean
  sep?: boolean
}

const editorRef = ref<InstanceType<typeof RichEditor> | null>(null)
const helpRef = ref<InstanceType<typeof SyntaxHelpButton> | null>(null)
const desktop = getDesktopBridge()
const service = ref<DesktopServiceStatus | null>(null)
let offService: (() => void) | null = null
const theme = ref<ThemeMode>(resolveInitialTheme())
let themeMedia: MediaQueryList | null = null

/* ---------------- 顶部菜单栏 ---------------- */

const menubarRef = ref<HTMLElement | null>(null)
const openMenu = ref('')

function toggleMenu(name: string) {
  openMenu.value = openMenu.value === name ? '' : name
}

function hoverMenu(name: string) {
  if (openMenu.value && openMenu.value !== name) openMenu.value = name
}

function runMenu(item: MenuItem) {
  if (item.disabled || item.sep) return
  openMenu.value = ''
  void item.action?.()
}

function onDocMouseDown(e: MouseEvent) {
  if (!openMenu.value) return
  if (!menubarRef.value?.contains(e.target as Node)) openMenu.value = ''
}

function onDocKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape' && openMenu.value) openMenu.value = ''
}

const menus = computed<{ name: string; items: MenuItem[] }[]>(() => {
  const ed = () => editorRef.value
  const list: { name: string; items: MenuItem[] }[] = [
    {
      name: '文件',
      items: [
        { label: '新建文档', shortcut: 'Ctrl+N', action: () => ed()?.newDocument() },
        { label: '打开…', shortcut: 'Ctrl+O', action: () => ed()?.openDocument() },
        { label: '保存', shortcut: 'Ctrl+S', action: () => ed()?.saveDocument() },
        { label: '另存为…', shortcut: 'Ctrl+Shift+S', action: () => ed()?.saveDocumentAs() },
        { sep: true },
        { label: '导出 Markdown…', action: () => ed()?.exportMarkdownFile() },
        { label: '导出 PDF…', action: () => ed()?.exportPdfFile() },
        { sep: true },
        { label: '草稿管理…', action: () => ed()?.openDraftManager() },
        {
          label: '关闭当前标签页',
          action: () => {
            const e = ed()
            if (e && e.activeTabId) void e.closeTab(e.activeTabId)
          },
        },
      ],
    },
    {
      name: '编辑',
      items: [
        { label: '撤销', shortcut: 'Ctrl+Z', action: () => ed()?.menuUndo() },
        { label: '重做', shortcut: 'Ctrl+Y', action: () => ed()?.menuRedo() },
        { sep: true },
        { label: '剪切', shortcut: 'Ctrl+X', action: () => ed()?.menuClipboard('cut') },
        { label: '复制', shortcut: 'Ctrl+C', action: () => ed()?.menuClipboard('copy') },
        { label: '粘贴', shortcut: 'Ctrl+V', action: () => ed()?.menuClipboard('paste') },
        { sep: true },
        { label: '全选', shortcut: 'Ctrl+A', action: () => ed()?.menuSelectAll() },
        { sep: true },
        { label: '查找', shortcut: 'Ctrl+F', action: () => ed()?.menuFind() },
        { label: '替换', shortcut: 'Ctrl+H', action: () => ed()?.menuReplace() },
        { sep: true },
        { label: '裁剪图片…', action: () => ed()?.menuCropImage() },
      ],
    },
    {
      name: '插入',
      items: [
        { label: '图片…', action: () => ed()?.menuInsertImage() },
        { label: '音频…', action: () => ed()?.menuInsertAudio() },
        { label: '视频…', action: () => ed()?.menuInsertVideo() },
        { sep: true },
        { label: '表格', action: () => ed()?.menuInsertTable() },
        { label: '分割线', action: () => ed()?.menuInsertRule() },
        { label: '涂鸦…', action: () => ed()?.menuOpenSketch() },
      ],
    },
    {
      name: '视图',
      items: [
        { label: '大纲目录', checked: () => !!ed()?.outlineOpen, action: () => ed()?.toggleOutline() },
        { label: '资源管理…', action: () => ed()?.menuResource() },
        { label: '行号', checked: () => !!ed()?.lineNumbersOn, action: () => ed()?.toggleLineNumbers() },
        { sep: true },
        { label: '深色模式', checked: () => theme.value === 'dark', action: onToggleTheme },
      ],
    },
  ]
  if (desktop) {
    list.push({
      name: '设置',
      items: [
        {
          label: service.value?.running
            ? `本地服务运行中：${service.value.url}`
            : '本地服务已关闭',
          disabled: true,
        },
        { sep: true },
        { label: '服务管理…', action: () => desktop.openServicePanel() },
        {
          label: '在默认浏览器中打开站点',
          disabled: !service.value?.running,
          action: () => {
            const url = service.value?.url
            if (service.value?.running && url) desktop.openExternal(url)
          },
        },
      ],
    })
  }
  list.push({
    name: '帮助',
    items: [{ label: '语法说明', action: () => helpRef.value?.openHelp() }],
  })
  return list
})

/* ---------------- 主题与服务状态 ---------------- */

function onToggleTheme() {
  theme.value = toggleTheme(theme.value)
}

function onSystemThemeChange(e: MediaQueryListEvent) {
  // 用户尚未手动选择过主题时，跟随系统变化
  if (readStoredTheme()) return
  theme.value = e.matches ? 'dark' : 'light'
  applyTheme(theme.value)
}

/** 点击服务状态：运行中 → 默认浏览器打开站点；已关闭 → 打开服务管理面板 */
function onServiceClick() {
  if (!desktop || !service.value) return
  if (service.value.running && service.value.url) desktop.openExternal(service.value.url)
  else desktop.openServicePanel()
}

/* ---------------- 标签页重命名 ---------------- */

const editingTabId = ref('')
const editingTitle = ref('')
let renameInputEl: HTMLInputElement | null = null

function setRenameInput(el: unknown) {
  renameInputEl = (el as HTMLInputElement | null) ?? null
}

async function startRename(t: DocTabMeta) {
  if (editingTabId.value) return
  if (t.id !== editorRef.value?.activeTabId) await editorRef.value?.switchTab(t.id)
  editingTabId.value = t.id
  editingTitle.value = t.title || '未命名文档'
  await nextTick()
  renameInputEl?.focus()
  renameInputEl?.select()
}

function commitRename() {
  const id = editingTabId.value
  if (!id) return
  editingTabId.value = ''
  const ed = editorRef.value
  if (ed && ed.activeTabId === id) ed.renameActiveTab(editingTitle.value)
}

function cancelRename() {
  editingTabId.value = ''
}

onMounted(async () => {
  document.addEventListener('mousedown', onDocMouseDown)
  document.addEventListener('keydown', onDocKeydown)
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
  document.removeEventListener('mousedown', onDocMouseDown)
  document.removeEventListener('keydown', onDocKeydown)
  offService?.()
  themeMedia?.removeEventListener?.('change', onSystemThemeChange)
})
</script>

<template>
  <nav ref="menubarRef" class="menubar" aria-label="主菜单">
    <div class="menubar-menus">
      <div
        v-for="m in menus"
        :key="m.name"
        class="menu"
        :class="{ open: openMenu === m.name }"
      >
        <button
          class="menu-btn"
          type="button"
          aria-haspopup="true"
          :aria-expanded="openMenu === m.name"
          @click="toggleMenu(m.name)"
          @mouseenter="hoverMenu(m.name)"
        >{{ m.name }}</button>
        <div v-if="openMenu === m.name" class="menu-drop" role="menu">
          <template v-for="(item, i) in m.items" :key="i">
            <div v-if="item.sep" class="menu-sep" role="separator"></div>
            <button
              v-else
              class="menu-item"
              :class="{ disabled: item.disabled }"
              type="button"
              role="menuitem"
              :disabled="item.disabled"
              @click="runMenu(item)"
            >
              <span class="menu-check">{{ item.checked?.() ? '✓' : '' }}</span>
              <span class="menu-label">{{ item.label }}</span>
              <span v-if="item.shortcut" class="menu-shortcut">{{ item.shortcut }}</span>
            </button>
          </template>
        </div>
      </div>
    </div>
    <button
      v-if="desktop && service"
      class="menubar-status"
      :class="{ on: service.running }"
      type="button"
      :title="service.running ? `本地服务运行中：${service.url}（点击用默认浏览器打开）` : '本地服务已关闭（点击打开服务管理）'"
      @click="onServiceClick"
    >
      {{ service.running ? '● 本地服务运行中' : '○ 本地服务已关闭' }}
    </button>
  </nav>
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
      <input
        v-if="editingTabId === t.id"
        :ref="setRenameInput"
        v-model="editingTitle"
        class="doc-tab-input"
        type="text"
        aria-label="重命名文档"
        @click.stop
        @dblclick.stop
        @keydown.enter.prevent="commitRename"
        @keydown.esc.prevent="cancelRename"
        @blur="commitRename"
      />
      <span v-else class="doc-tab-title" title="双击重命名" @dblclick.stop="startRename(t)">{{ t.title || '未命名文档' }}</span>
      <span
        class="doc-tab-dot"
        :class="t.dirty ? 'is-dirty' : 'is-saved'"
        :title="t.dirty ? '有改动未保存' : '已保存'"
      ></span>
      <button class="doc-tab-close" type="button" title="关闭标签页" @click.stop="editorRef?.closeTab(t.id)">×</button>
    </div>
    <button class="tab-add" type="button" title="新建标签页 (Ctrl+N)" @click="editorRef?.newDocument()">＋</button>
  </div>
  <main class="page">
    <RichEditor ref="editorRef" />
  </main>
  <SyntaxHelpButton ref="helpRef" />
</template>