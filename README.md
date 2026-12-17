# 轻文档 LiteDoc

一个**纯静态**的所见即所得富文本编辑器：本地打开、编辑、保存文档，没有后端和账号。文档本身是**单个自包含的 `.html` 文件**，图片、音频、视频全部内嵌其中，发给别人一个文件双击即可在任意浏览器阅读，不存在图片裂开或资源失效。

轻量富文本排版、Markdown 导入/导出、自定义扩展语法、本地文件读写与自动草稿；提供 Electron 桌面版（主要形态）与 Web 极简服务版，两者共用同一份编辑器代码。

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

## 文档

- [docs/设计文档.md](docs/设计文档.md)：定位与边界、核心决策、单文件 HTML 格式规范、功能分期、媒体管线与已知限制
- [docs/进度与交接.md](docs/进度与交接.md)：当前进度、代码地图、已验证项、后续计划与交接注意事项

## 许可证

[MIT](LICENSE)