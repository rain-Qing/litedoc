<script setup lang="ts">
import { ref } from 'vue'
import RichEditor from './editor/RichEditor.vue'

const editorRef = ref<InstanceType<typeof RichEditor> | null>(null)

function onTitleInput(e: Event) {
  const el = editorRef.value
  if (el) el.docTitle = (e.target as HTMLInputElement).value
}
</script>

<template>
  <header class="topbar">
    <span class="brand">轻文档</span>
    <input
      class="doc-title"
      type="text"
      placeholder="未命名文档"
      :value="editorRef?.docTitle ?? ''"
      @input="onTitleInput"
    />
    <span class="file-state">{{ editorRef?.dirty ? '● 未保存' : editorRef?.fileName }}</span>
    <span class="spacer" />
    <button title="新建空白文档" @click="editorRef?.newDocument()">新建</button>
    <button title="打开本地 .html 文档 (Ctrl+O)" @click="editorRef?.openDocument()">打开</button>
    <button title="保存到原文件 (Ctrl+S)" @click="editorRef?.saveDocument()">保存</button>
    <button title="另存为新文件 (Ctrl+Shift+S)" @click="editorRef?.saveDocumentAs()">另存为</button>
    <button title="导出为 Markdown（图片/音视频以 data URI 内嵌）" @click="editorRef?.exportMarkdownFile()">导出MD</button>
  </header>
  <main class="page">
    <RichEditor ref="editorRef" />
  </main>
</template>