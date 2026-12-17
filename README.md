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

v0.1.0：Vue 3 + Vite + TypeScript + TipTap 3，**两种形态共用同一份编辑器代码**：

- **Electron 桌面版**：独立软件，双击即用；单实例（重复启动会提示已在运行）；关闭窗口默认最小化到托盘，托盘右键可退出；内置服务默认关闭，可随时在顶栏「服务」或托盘菜单开启，默认端口 43117（冲突自动递增，可自定义），开启后顶栏显示站点地址，点击用默认浏览器打开；文档里的外链在应用内浏览窗口打开（顶部有“用默认浏览器打开”按钮）；文件读写走系统原生对话框；支持开机自启。
- **Web 极简服务版**：`npm run serve` 托管 `dist/`，用浏览器打开使用（默认 43117，冲突递增，`--port` 指定端口，`--lan` 允许局域网访问）。

编辑器功能：工具栏（标题/文字样式/列表/引用/代码块/表格/链接/高亮/图片/音频/视频）、资源池与单文件 HTML 序列化（媒体内嵌 data URI）、粘贴/拖拽插入媒体（图片自动压缩 WebP、视频首帧封面）、新建/打开/保存/另存为与快捷键（Ctrl+S / Ctrl+Shift+S / Ctrl+O）、IndexedDB 草稿自动保存与恢复、Markdown 导入/导出（含复制时媒体内嵌）。

## 快速开始

需要 Node.js（LTS）及 npm。

```bash
npm install
npm run dev            # 开发服务，默认 http://localhost:5173
npm run build          # 类型检查 + 生产构建，产物在 dist/
npm test               # 单元测试
npm run serve          # Web 极简服务版：托管 dist/，默认 http://127.0.0.1:43117/
npm run electron:dev   # 桌面版开发运行（先编译 dist-electron 再启动 Electron）
npm run electron:pack  # 桌面版免安装目录 → release/win-unpacked/
npm run electron:build # 桌面版安装包 → release/LiteDoc-Setup-<version>.exe
```

## 技术栈

Vue 3 · Vite · TypeScript · TipTap（ProseMirror）· markdown-it · Electron（桌面版）· electron-builder

## 设计文档

见 [docs/设计文档.md](docs/设计文档.md)：定位与边界、核心决策、单文件 HTML 格式规范、功能分期、媒体管线与已知限制；以及 [docs/进度与交接.md](docs/进度与交接.md)：当前进度、代码地图、已验证项、后续计划与交接注意事项。

## 许可证

[MIT](LICENSE)