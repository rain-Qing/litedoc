<script setup lang="ts">
import RichEditor from './editor/RichEditor.vue'
</script>

<template>
  <header class="topbar">
    <span class="brand">轻文档</span>
    <span class="hint">单文件 HTML · 本地文档</span>
  </header>
  <main class="page">
    <RichEditor />
  </main>
</template>