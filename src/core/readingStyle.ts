/** 导出文档时内联的阅读样式（导出为单文件 HTML，不依赖外部资源） */
export const READING_CSS = `
:root{color-scheme:light dark;--ld-bg:#ffffff;--ld-text:#1f2328;--ld-muted:#6b7280;--ld-line:#e5e5e0;--ld-code-bg:#f2f2ef;--ld-quote:#d97706;--ld-sand:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='72' height='72'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.62' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix type='matrix' values='0.33 0.33 0.33 0 0 0.33 0.33 0.33 0 0 0.33 0.33 0.33 0 0 0 0 0 0 1'/%3E%3C/filter%3E%3Crect width='72' height='72' filter='url(%23n)' opacity='0.62'/%3E%3C/svg%3E")}
@media (prefers-color-scheme:dark){:root{--ld-bg:#16181c;--ld-text:#e6e6e6;--ld-muted:#9ca3af;--ld-line:#30343b;--ld-code-bg:#23272e;--ld-quote:#f0a93b}}
*{box-sizing:border-box}
body{margin:0;background:var(--ld-bg);color:var(--ld-text);font-family:-apple-system,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;line-height:1.75;font-size:16px}
.ld-doc{max-width:780px;margin:0 auto;padding:40px 20px 64px;word-wrap:break-word}
.ld-doc h1{font-size:28px;margin:.6em 0 .4em}
.ld-doc h2{font-size:22px;margin:.8em 0 .4em}
.ld-doc h3{font-size:18px;margin:.8em 0 .4em}
.ld-doc h4,.ld-doc h5,.ld-doc h6{font-size:16px;margin:.8em 0 .4em}
.ld-doc p{margin:.5em 0}
.ld-doc a{color:#2563eb}
.ld-doc img{max-width:100%;height:auto;border-radius:4px}
.ld-doc img[data-ld-external]{outline:2px dashed #d97706;outline-offset:1px}
.ld-doc video{max-width:100%;height:auto;border-radius:6px;display:block;margin:.6em 0;background:#000}
.ld-doc audio{width:100%;margin:.6em 0}
.ld-doc svg.ld-sketch{width:400px;max-width:100%;height:auto;display:block;margin:.6em 0}
.ld-doc svg.ld-sketch path{fill:none;stroke-linecap:round;stroke-linejoin:round}
.ld-doc blockquote{margin:.8em 0;padding:2px 14px;border-left:3px solid var(--ld-quote);color:var(--ld-muted)}
.ld-doc code{background:var(--ld-code-bg);padding:1px 5px;border-radius:4px;font-size:.9em}
.ld-doc pre{background:#1f2328;color:#e6e6e6;padding:12px 14px;border-radius:8px;overflow-x:auto}
.ld-doc pre code{background:none;padding:0;color:inherit}
.ld-doc mark{background:#ffe58a;color:#1f2328;padding:0 2px;border-radius:2px}
.ld-doc hr{border:none;border-top:1px solid var(--ld-line);margin:1.2em 0}
.ld-doc table{border-collapse:collapse;width:100%;margin:.8em 0}
.ld-doc td,.ld-doc th{border:1px solid var(--ld-line);padding:6px 8px;vertical-align:top}
.ld-doc th{background:rgba(127,127,127,.08);font-weight:600}
.ld-doc ul[data-type="taskList"]{list-style:none;padding-left:0;margin:.5em 0}
.ld-doc ul[data-type="taskList"] li{display:flex;gap:8px;align-items:flex-start}
.ld-doc ul[data-type="taskList"] li>label{flex:0 0 auto;display:flex;align-items:center;height:1.75em}
.ld-doc ul[data-type="taskList"] li>label input[type="checkbox"]{margin:0;width:15px;height:15px}
.ld-doc ul[data-type="taskList"] li>div{flex:1 1 auto;min-width:0}
.ld-doc ul[data-type="taskList"] li>div>p{margin:0}
.ld-doc ul[data-type="taskList"] li[data-checked="true"]>div>p{color:var(--ld-muted);text-decoration:line-through}
.ld-doc .ld-wave{text-decoration:underline wavy #e5484d;text-underline-offset:3px}
.ld-doc .ld-mask{background-color:#aeaca4;background-image:var(--ld-sand),radial-gradient(circle at 2px 3px,rgba(255,255,255,.42) 0 .7px,transparent 1.3px),radial-gradient(circle at 6px 5px,rgba(50,48,42,.32) 0 .8px,transparent 1.4px);background-size:72px 72px,7px 7px,11px 11px;background-position:0 0,0 0,3px 4px;box-shadow:inset 0 0 0 1px rgba(120,118,110,.28);color:transparent;border-radius:3px;padding:0 3px;cursor:pointer;box-decoration-break:clone;-webkit-box-decoration-break:clone}
.ld-doc .ld-mask.revealed,.ld-doc .ld-mask[data-revealed="true"]{background:transparent;color:inherit}
.ld-doc .ld-mask:not(.revealed)::selection{background:rgba(37,99,235,.22);color:transparent;-webkit-text-fill-color:transparent;text-shadow:none}
.ld-doc .ld-blink{color:#e5484d;animation:ld-blink 1s ease-in-out infinite}
@keyframes ld-blink{0%,100%{opacity:1}50%{opacity:.2}}
@media print{:root{color-scheme:light;--ld-bg:#ffffff;--ld-text:#111111;--ld-muted:#444444;--ld-line:#cfd2d6;--ld-code-bg:#f2f2ef;--ld-quote:#d97706}body{background:#fff;color:#111;-webkit-print-color-adjust:exact;print-color-adjust:exact}.ld-doc{max-width:none;padding:0}.ld-doc a{color:#1d4ed8;text-decoration:underline}.ld-doc pre{white-space:pre-wrap;word-break:break-word}.ld-doc img,.ld-doc svg.ld-sketch,.ld-doc tr{break-inside:avoid}}
`.trim()