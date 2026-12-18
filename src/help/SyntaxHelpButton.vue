<script setup lang="ts">
import { BASIC_SYNTAX_HINTS, buildSyntaxHelpHtml } from './syntaxHelp'
import { getDesktopBridge } from '../platform/bridge'

function openHelp() {
  const html = buildSyntaxHelpHtml()
  const desktop = getDesktopBridge()
  if (desktop?.openSyntaxHelp) {
    desktop.openSyntaxHelp(html)
    return
  }
  const win = window.open('', 'litedoc-syntax-help', 'width=860,height=820,resizable=yes,scrollbars=yes')
  if (!win) {
    window.alert('浏览器拦截了弹出窗口，请允许本站点弹窗后重试。')
    return
  }
  win.document.open()
  win.document.write(html)
  win.document.close()
  win.focus()
}

defineExpose({ openHelp })
</script>

<template>
  <div class="syntax-help">
    <button class="syntax-help-btn" type="button" aria-label="语法说明" @click="openHelp">!</button>
    <div class="syntax-help-tip" role="tooltip">
      <div class="tip-title">基础语法</div>
      <ul>
        <li v-for="h in BASIC_SYNTAX_HINTS" :key="h.syntax">
          <code>{{ h.syntax }}</code>
          <span>{{ h.desc }}</span>
        </li>
      </ul>
      <div class="tip-foot">点击“!”查看完整语法说明</div>
    </div>
  </div>
</template>