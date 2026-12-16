# 轻文档 LiteDoc

一个**纯静态**的所见即所得富文本编辑器：本地打开、编辑、保存文档，没有后端和账号。文档本身是**单个自包含的 `.html` 文件**，图片、音频、视频全部内嵌其中，发给别人一个文件双击即可在任意浏览器阅读，不存在图片裂开或资源失效。

## 规划特性

- **轻量富文本**：段落、标题、列表、任务列表、引用、代码块、表格、链接、分割线；不提供 Word 式繁杂排版
- **单文件自包含**：图片/音频/视频以 `data:` URI 内嵌在 `.html` 中，离线可看、可复制
- **Markdown 友好**：输入快捷语法（`# `、`**粗体**`、`- ` 等），支持导入/导出 `.md`
- **自定义扩展语法**：高亮 `==文字==`、下划线 `++文字++`、波浪线、闪烁等（规划中，存储为语义 HTML + 内联 CSS）
- **本地文档模式**：Chromium 下直接读写本地文件，草稿存 IndexedDB
- **v2 规划**：图片缩放裁剪、块级涂鸦（内联 SVG）、图片打码、查找替换、暗色主题、PWA

## 当前状态

v0.0.1 开发中（MVP 已完成）：Vue 3 + Vite + TypeScript + TipTap 3。已完成编辑器工具栏（标题/文字样式/列表/引用/代码块/表格/链接/高亮）、资源池与单文件 HTML 序列化（图片/音频/视频内嵌 data URI）、媒体插入（按钮/粘贴/拖拽，图片自动压缩转 WebP、视频首帧封面）、单文件新建/打开/保存/另存为（File System Access API + 下载降级）与快捷键（Ctrl+S / Ctrl+Shift+S / Ctrl+O）、IndexedDB 草稿自动保存与恢复、Markdown 导入/导出（打开或拖入 `.md`、顶栏“导出MD”、复制含媒体内容自动内嵌）。下一步进入 v2 功能规划。

## 快速开始

需要 Node.js（LTS）及 npm。

```bash
npm install
npm run dev      # 开发服务，默认 http://localhost:5173
npm run build    # 类型检查 + 生产构建，产物在 dist/
npm run preview  # 预览构建产物
```

## 技术栈

Vue 3 · Vite · TypeScript · TipTap（ProseMirror）· markdown-it

## 设计文档

见 [docs/设计文档.md](docs/设计文档.md)：定位与边界、核心决策、单文件 HTML 格式规范、功能分期、媒体管线与已知限制。

## 许可证

[MIT](LICENSE)