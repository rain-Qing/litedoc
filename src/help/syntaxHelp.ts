/**
 * 语法说明：右下角悬浮提示（基础语法）与独立帮助窗口（完整语法）。
 * 内容与当前编辑器实际支持的能力保持一致。
 */

export interface SyntaxHint {
  syntax: string
  desc: string
}

export interface SyntaxSection {
  title: string
  intro?: string
  items: SyntaxHint[]
  note?: string
}

/** 悬浮提示里展示的基础语法（保持简短，不超过 8 条） */
export const BASIC_SYNTAX_HINTS: SyntaxHint[] = [
  { syntax: '# 标题', desc: '一级标题（## 二级、### 三级）' },
  { syntax: '**加粗**  *斜体*', desc: '加粗、斜体' },
  { syntax: '==高亮==  ++下划线++', desc: '高亮、下划线' },
  { syntax: '~~删除线~~  `行内代码`', desc: '删除线、行内代码' },
  { syntax: '%%波浪线%%  !!闪烁!!', desc: '波浪线、闪烁' },
  { syntax: '- 列表  1. 列表  - [ ] 任务', desc: '无序、有序、任务列表' },
  { syntax: '> 引用  ``` 代码块  ---', desc: '引用、代码块、分割线（空格后生效）' },
  { syntax: '媒体与工具', desc: '工具栏可插入图片 / 音频 / 视频，给选中文字打码、插入涂鸦，悬停按钮看说明' },
]

/** 完整语法说明（新窗口展示） */
export const SYNTAX_SECTIONS: SyntaxSection[] = [
  {
    title: '文本样式',
    intro: '以下符号在输入闭合部分后自动转换，也可以选中文字后点击上方工具栏按钮（把鼠标停在按钮上可看提示）。',
    items: [
      { syntax: '**文字**', desc: '加粗' },
      { syntax: '*文字*', desc: '斜体' },
      { syntax: '++文字++', desc: '下划线' },
      { syntax: '~~文字~~', desc: '删除线' },
      { syntax: '==文字==', desc: '高亮（默认黄色）' },
      { syntax: '%%文字%%', desc: '波浪线（红色波浪下划线）' },
      { syntax: '!!文字!!', desc: '闪烁（默认红色，可在工具栏选红/橙/绿/蓝）' },
      { syntax: '`文字`', desc: '行内代码' },
    ],
    note: '高亮支持 4 色荧光笔：工具栏“高亮”右侧的黄、绿、蓝、粉圆形色块，作用于当前选区；导出 HTML 与 Markdown 时保留颜色。闪烁默认红色，工具栏“闪烁”右侧提供红、橙、绿、蓝 4 色，选中文字点击色块即可设置/取消对应闪烁颜色；导出时同样保留颜色。链接：选中文字后点工具栏“链接”，在弹窗中输入地址；留空确认可取消链接。',
  },
  {
    title: '标题、列表与块级元素',
    intro: '在行首输入以下前缀并按空格（分割线除外）即可创建对应块。',
    items: [
      { syntax: '# 标题', desc: '一级标题（## 为二级、### 为三级；也可用工具栏 H1/H2/H3）' },
      { syntax: '正文', desc: '工具栏“正文”恢复为普通段落' },
      { syntax: '- 项目', desc: '无序列表（也可用 * 或 + 开头）' },
      { syntax: '1. 项目', desc: '有序列表' },
      { syntax: '- [ ] 待办', desc: '任务列表（未完成）；- [x] 为已完成；也可点工具栏“☑ 任务”' },
      { syntax: '> 引用', desc: '引用块' },
      { syntax: '```语言', desc: '代码块（输入三个反引号后按空格；语言名可省略）' },
      { syntax: '---', desc: '分割线' },
    ],
    note: '表格：把光标放在目标位置，点击工具栏“表格”插入 3×3 表格（首行为表头）。任务项：点击左侧复选框可切换完成状态，完成项文字会置灰并加删除线；再次点击取消完成。',
  },
  {
    title: '图片、音频、视频与视觉工具',
    items: [
      { syntax: '图片 / 音频 / 视频', desc: '点击工具栏对应按钮选择文件，也可直接粘贴或拖入媒体文件' },
      { syntax: '图片处理', desc: '插入图片时自动压缩（长边 ≤ 2048，转 WebP；GIF / SVG 保留原格式）；点击选中图片后，拖动右下角圆点可调整宽度，双击圆点恢复原始大小' },
      { syntax: '裁剪图片', desc: '先点击选中图片，再点工具栏“裁剪”，拖动滑块设置四周裁剪比例后应用（生成新图片；GIF 动图仅保留当前帧）' },
      { syntax: '视频封面', desc: '插入视频时自动截取首帧作为封面' },
      { syntax: '文本打码', desc: '选中要隐藏的文字后点工具栏“打码”，默认显示为灰色颗粒遮挡，点击遮挡处可显示/隐藏原文；选中打码文字不会显示原文；导出后在阅读页同样支持点击查看' },
      { syntax: '块级涂鸦', desc: '点工具栏“涂鸦”，在画布上按住拖动绘制（可选颜色、撤销一笔、清空），点“插入涂鸦”后插入内联 SVG 块，可缩放、可导出保留' },
      { syntax: '粘贴网页图片', desc: '从网页复制图文直接粘贴时，自动下载外链图片并内嵌保存；跨域失败时保留外链并加虚线标记' },
    ],
    note: '复制包含图片/音视频的选区时，剪贴板里会还原为内嵌 data URI，粘到其他文档或聊天窗口不会丢图。',
  },
  {
    title: '文件操作与快捷键',
    items: [
      { syntax: 'Ctrl + S', desc: '保存到当前文件（首次保存或网页版不支持原地写入时弹出保存对话框 / 下载）' },
      { syntax: 'Ctrl + Shift + S', desc: '另存为新文件' },
      { syntax: 'Ctrl + O', desc: '打开本地 .html / .md 文档' },
      { syntax: '拖入 .html / .md', desc: '直接打开该文档；拖入 .md 时可按文件名解析同批拖入的配图' },
      { syntax: '导出MD', desc: '顶栏按钮，导出 Markdown 文本（图片/音视频以 data URI 内嵌，自定义语法降级为对应 HTML 标签）' },
      { syntax: '导出PDF', desc: '顶栏按钮，导出 A4 PDF（桌面版选择保存位置后直接生成；网页版打开打印窗口，在打印对话框选择“另存为 PDF”）；打印时强制浅色排版并保留高亮等背景色' },
      { syntax: '保存格式', desc: '保存为单个自包含 .html 文件：图片、音频、视频全部内嵌，发给别人双击即可用浏览器打开' },
      { syntax: '自动草稿', desc: '编辑后约 1.5 秒自动写入浏览器 IndexedDB；再次打开软件会自动加载上次草稿；顶部“草稿”按钮可另存为独立草稿、打开其它草稿或删除草稿；保存 / 新建 / 打开新文件后清除当前草稿' },
      { syntax: '暗色主题', desc: '顶栏“暗色 / 浅色”按钮一键切换界面主题并记住选择；首次打开默认跟随系统设置' },
    ],
    note: '标题可直接在顶栏输入框修改；顶栏会显示当前文件名或“● 未保存”。有未保存修改时，新建 / 打开其他文件前会先确认。',
  },
  {
    title: '桌面版与 Web 版',
    items: [
      { syntax: '桌面版（主要形态）', desc: '系统原生打开/保存对话框；打开或拖入 .md 时自动读取同目录相对路径图片并内嵌；关闭窗口默认最小化到托盘，托盘右键可退出' },
      { syntax: '桌面版内置服务', desc: '顶栏“服务”按钮打开服务管理面板：启动/停止/重启本地静态服务、改端口（默认 43117）、允许局域网访问、开机自启、关闭到托盘' },
      { syntax: '桌面版外链', desc: '文档里的 http(s) 链接在应用内浏览窗口打开，工具条可切换用系统默认浏览器打开' },
      { syntax: 'Web 极简服务版', desc: '在项目目录执行 npm run build 后 npm run serve，浏览器打开 http://127.0.0.1:43117/ 使用；加 --lan 允许局域网访问' },
      { syntax: '浏览器兼容', desc: '推荐 Chrome / Edge（支持 File System Access API，可直接保存回原 .html 文件）；其他浏览器降级为“选择文件 + 下载保存”' },
    ],
    note: '草稿保存在浏览器本地 IndexedDB 中，按访问地址（含端口）隔离：换端口或换浏览器看不到之前的草稿。',
  },
]

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/** 生成独立帮助窗口的完整 HTML（自包含样式，不依赖外部资源） */
export function buildSyntaxHelpHtml(): string {
  const sections = SYNTAX_SECTIONS.map((sec) => {
    const items = sec.items
      .map((it) => `<li><code>${esc(it.syntax)}</code><span>${esc(it.desc)}</span></li>`)
      .join('')
    return `<section class="card">
      <h2>${esc(sec.title)}</h2>
      ${sec.intro ? `<p class="intro">${esc(sec.intro)}</p>` : ''}
      <ul>${items}</ul>
      ${sec.note ? `<p class="note">${esc(sec.note)}</p>` : ''}
    </section>`
  }).join('\n')

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>轻文档 LiteDoc · 语法说明</title>
<style>
:root{color-scheme:light;--bg:#f5f6f8;--card:#fff;--text:#1f2328;--muted:#6b7280;--line:#e5e5e0;--code-bg:#f2f2ef;--accent:#d97706}
@media (prefers-color-scheme:dark){:root{color-scheme:dark;--bg:#16181c;--card:#1f2228;--text:#e6e8eb;--muted:#9aa1ab;--line:#363c46;--code-bg:#2c323b;--accent:#f59e0b}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font-family:-apple-system,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;font-size:14px;line-height:1.6}
.wrap{max-width:820px;margin:0 auto;padding:26px 20px 48px}
header h1{margin:0 0 4px;font-size:21px}
header p{margin:0 0 18px;color:var(--muted);font-size:13px}
.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px 20px;margin:14px 0}
.card h2{margin:0 0 8px;font-size:16px}
.intro{margin:0 0 10px;color:var(--muted)}
ul{list-style:none;margin:0;padding:0}
li{display:grid;grid-template-columns:minmax(150px,auto) 1fr;gap:6px 14px;align-items:start;padding:6px 0;border-top:1px dashed var(--line)}
li:first-child{border-top:none}
code{display:inline-block;background:var(--code-bg);border-radius:6px;padding:2px 7px;font-family:Consolas,"SFMono-Regular",Menlo,monospace;font-size:12.5px;color:var(--text);white-space:pre-wrap;word-break:break-word}
li>span{padding-top:1px}
.note{margin:10px 0 0;color:var(--muted);font-size:12.5px;line-height:1.65}
footer{margin-top:18px;color:var(--muted);font-size:12px;text-align:center}
@media (max-width:560px){li{grid-template-columns:1fr;gap:3px}}
</style>
</head>
<body>
<div class="wrap">
  <header>
    <h1>轻文档 LiteDoc · 语法与使用说明</h1>
    <p>编辑器中输入以下语法即可即时生效；更多功能可在工具栏使用。关闭本窗口返回编辑器。</p>
  </header>
  ${sections}
  <footer>轻文档 LiteDoc</footer>
</div>
</body>
</html>`
}