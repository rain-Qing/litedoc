/**
 * 应用内浏览窗口的 preload：
 * 只在页面顶部注入一条工具条（Shadow DOM 隔离样式），提供“用默认浏览器打开”和“关闭”按钮。
 * 不向外部网页暴露任何其它能力。
 */
import { ipcRenderer } from 'electron'

const BAR_ID = '__litedoc_browser_bar__'

function ensureBar(): void {
  if (document.getElementById(BAR_ID) || !document.documentElement) return
  const host = document.createElement('div')
  host.id = BAR_ID
  host.style.cssText = 'all:initial;position:fixed;top:0;left:0;right:0;height:38px;z-index:2147483647;'
  const shadow = host.attachShadow({ mode: 'open' })
  shadow.innerHTML = `
    <style>
      .bar { display:flex; align-items:center; gap:10px; height:38px; box-sizing:border-box; padding:0 12px; background:#1f2328; color:#e6e8eb; font:13px/1.4 -apple-system,"Segoe UI","Microsoft YaHei",sans-serif; box-shadow:0 1px 6px rgba(0,0,0,.35); }
      .tag { flex:none; font-size:12px; color:#9aa4b2; }
      .url { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:#d0d7de; }
      button { flex:none; height:26px; padding:0 10px; border-radius:6px; border:1px solid transparent; font:inherit; cursor:pointer; }
      .primary { background:#3b82f6; color:#fff; }
      .primary:hover { background:#2563eb; }
      .ghost { background:transparent; border-color:#3d444d; color:#c9d1d9; }
      .ghost:hover { background:#2d333b; }
    </style>
    <div class="bar">
      <span class="tag">应用内浏览</span>
      <span class="url" id="url"></span>
      <button class="primary" id="ext" type="button">用默认浏览器打开</button>
      <button class="ghost" id="close" type="button">关闭</button>
    </div>`
  const urlEl = shadow.getElementById('url')
  const update = () => {
    if (urlEl) {
      urlEl.textContent = location.href
      urlEl.title = location.href
    }
  }
  update()
  shadow.getElementById('ext')?.addEventListener('click', () => {
    ipcRenderer.send('browser-bar:action', 'external', location.href)
  })
  shadow.getElementById('close')?.addEventListener('click', () => {
    ipcRenderer.send('browser-bar:action', 'close', '')
  })
  document.documentElement.appendChild(host)
}

ipcRenderer.on('browser-bar:url', () => {
  ensureBar()
  const host = document.getElementById(BAR_ID)
  const urlEl = host?.shadowRoot?.getElementById('url')
  if (urlEl) {
    urlEl.textContent = location.href
    urlEl.title = location.href
  }
})

if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', ensureBar, { once: true })
} else {
  ensureBar()
}