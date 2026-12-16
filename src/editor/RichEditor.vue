<script setup lang="ts">
import { onBeforeUnmount } from 'vue'
import { EditorContent, useEditor } from '@tiptap/vue-3'
import StarterKit from '@tiptap/starter-kit'
import Highlight from '@tiptap/extension-highlight'
import Placeholder from '@tiptap/extension-placeholder'
import CharacterCount from '@tiptap/extension-character-count'
import { TableKit } from '@tiptap/extension-table'
import TaskList from '@tiptap/extension-task-list'
import TaskItem from '@tiptap/extension-task-item'

const editor = useEditor({
  content: `
    <h1>未命名文档</h1>
    <p>直接开始写作。输入 <code># </code> 创建标题、<code>**加粗**</code>、<code>- </code> 列表，或选中文字使用上方工具栏。</p>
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
  ],
})

onBeforeUnmount(() => editor.value?.destroy())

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
</script>

<template>
  <div class="editor-shell">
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
    </div>

    <EditorContent class="editor-content" :editor="editor" />
  </div>
  <footer class="status">
    <span>{{ editor?.storage.characterCount.characters() ?? 0 }} 字</span>
  </footer>
</template>