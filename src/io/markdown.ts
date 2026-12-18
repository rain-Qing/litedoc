/**
 * Markdown 互通：
 * - markdownToHtml：markdown-it 解析 + DOM 清洗（去脚本/事件属性/危险协议）+ GFM 任务列表转换 + 相对路径图片解析
 * - htmlToMarkdown：把编辑器 HTML 序列化为 Markdown（GFM 表格/任务列表，媒体以 data URI 的 HTML 标签内嵌）
 */
import MarkdownIt from 'markdown-it'
import type { AssetPool } from '../core/assetPool'

export interface MarkdownToHtmlOptions {
  /** 解析相对路径图片：返回替换后的 src（通常是资源池 blob URL），返回 null 保持原样 */
  resolveImage?: (src: string) => Promise<string | null> | string | null
}

interface ExtMarker {
  name: string
  marker: string
  tag: string
  attrs?: Array<[string, string]>
}

/** 自定义扩展语法标记：==高亮== / ++下划线++ / %%波浪线%% / !!闪烁!!（~~删除线~~ 由 markdown-it 内置规则处理） */
const EXT_MARKERS: ExtMarker[] = [
  { name: 'ld_mark', marker: '==', tag: 'mark' },
  { name: 'ld_underline', marker: '++', tag: 'u' },
  { name: 'ld_wave', marker: '%%', tag: 'span', attrs: [['class', 'ld-wave']] },
  { name: 'ld_blink', marker: '!!', tag: 'span', attrs: [['class', 'ld-blink']] },
]

/**
 * 为 markdown-it 注册双字符包裹标记（沿用内置删除线同款的 delimiter 配对机制）：
 * 词法阶段把成对标记记为普通文本占位符并挂到 state.delimiters，postProcess 阶段再把配对的占位符改写成 mark/u/span 标签。
 * 这样可与内置的强调、链接、删除线等规则正常嵌套，不会打乱 token 与 tokens_meta 的对应关系。
 */
function registerMarkerRules(md: InstanceType<typeof MarkdownIt>): void {
  for (const def of EXT_MARKERS) {
    const ch = def.marker.charCodeAt(0)

    md.inline.ruler.before('emphasis', def.name, (state: any, silent: boolean) => {
      if (silent) return false
      const start: number = state.pos
      if (state.src.charCodeAt(start) !== ch) return false
      const scanned = state.scanDelims(state.pos, true)
      let len = scanned.length
      if (len < 2) return false
      let token
      if (len % 2) {
        token = state.push('text', '', 0)
        token.content = def.marker[0]
        len--
      }
      for (let i = 0; i < len; i += 2) {
        token = state.push('text', '', 0)
        token.content = def.marker
        state.delimiters.push({
          marker: ch,
          length: 0,
          token: state.tokens.length - 1,
          end: -1,
          open: scanned.can_open,
          close: scanned.can_close,
        })
      }
      state.pos += scanned.length
      return true
    })

    const postProcess = (state: any, delimiters: any[]) => {
      for (let i = 0; i < delimiters.length; i++) {
        const startDelim = delimiters[i]
        if (startDelim.marker !== ch || startDelim.end === -1) continue
        const endDelim = delimiters[startDelim.end]
        const open = state.tokens[startDelim.token]
        open.type = `${def.name}_open`
        open.tag = def.tag
        open.nesting = 1
        open.markup = def.marker
        open.content = ''
        if (def.attrs) open.attrs = def.attrs.map(([k, v]) => [k, v])
        const close = state.tokens[endDelim.token]
        close.type = `${def.name}_close`
        close.tag = def.tag
        close.nesting = -1
        close.markup = def.marker
        close.content = ''
      }
    }

    md.inline.ruler2.before('emphasis', def.name, (state: any) => {
      postProcess(state, state.delimiters)
      for (let curr = 0; curr < state.tokens_meta.length; curr++) {
        const delimiters = state.tokens_meta[curr]?.delimiters
        if (delimiters) postProcess(state, delimiters)
      }
    })
  }
}

function createMd() {
  const md = new MarkdownIt({ html: true, linkify: true, breaks: false })
  registerMarkerRules(md)
  return md
}

const DROP_TAGS = 'script,style,iframe,object,embed,link,meta,base,form,noscript,template'
const TASK_RE = /^\[([ xX])\]\s+/

function sanitizeDom(body: HTMLElement): void {
  body.querySelectorAll(DROP_TAGS).forEach((n) => n.remove())
  for (const el of Array.from(body.querySelectorAll('*'))) {
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase()
      const value = attr.value.trim().toLowerCase()
      if (name.startsWith('on')) el.removeAttribute(attr.name)
      else if (
        (name === 'href' || name === 'src' || name === 'xlink:href' || name === 'poster') &&
        value.startsWith('javascript:')
      ) {
        el.removeAttribute(attr.name)
      }
    }
  }
}

function firstTextNode(node: Node): Text | null {
  for (const child of Array.from(node.childNodes)) {
    if (child.nodeType === 3) return child as Text
    if (child.nodeType === 1) {
      const t = firstTextNode(child)
      if (t) return t
    }
  }
  return null
}

/** 把 markdown-it 渲染出的 `[ ]` / `[x]` 列表项转成 TipTap TaskList 结构 */
function convertTaskLists(body: HTMLElement): void {
  for (const li of Array.from(body.querySelectorAll('li'))) {
    if (li.getAttribute('data-type') === 'taskItem') continue
    const textNode = firstTextNode(li)
    if (!textNode || !TASK_RE.test(textNode.data)) continue
    const m = TASK_RE.exec(textNode.data)
    if (!m) continue
    textNode.data = textNode.data.replace(TASK_RE, '')
    const checked = m[1].toLowerCase() === 'x'
    const list = li.parentElement
    if (list && (list.tagName === 'UL' || list.tagName === 'OL')) list.setAttribute('data-type', 'taskList')
    li.setAttribute('data-type', 'taskItem')
    li.setAttribute('data-checked', checked ? 'true' : 'false')
  }
}

/** Markdown 文本 → 可直接 setContent 的 HTML */
export async function markdownToHtml(md: string, opts: MarkdownToHtmlOptions = {}): Promise<string> {
  const raw = createMd().render(md)
  const dom = new DOMParser().parseFromString(raw, 'text/html')
  const body = dom.body

  convertTaskLists(body)
  sanitizeDom(body)

  if (opts.resolveImage) {
    for (const img of Array.from(body.querySelectorAll('img[src]'))) {
      const src = img.getAttribute('src') ?? ''
      if (!src || /^(?:data:|blob:|https?:)/i.test(src)) continue
      const resolved = await opts.resolveImage(src)
      if (resolved) img.setAttribute('src', resolved)
    }
  }

  return body.innerHTML
}

/* ------------------------- HTML → Markdown ------------------------- */

function escapeAttr(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
}

const BLOCK_TAGS = new Set([
  'P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'PRE', 'TABLE',
  'HR', 'DIV', 'SECTION', 'ARTICLE', 'FIGURE', 'FIGCAPTION', 'AUDIO', 'VIDEO', 'TR', 'TD', 'TH', 'SVG',
])

function isBlockElement(el: Element): boolean {
  return BLOCK_TAGS.has(el.tagName.toUpperCase())
}

function wrapMarker(marker: string, inner: string): string {
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(inner)
  if (!m || !m[2]) return inner
  return `${m[1]}${marker}${m[2]}${marker}${m[3]}`
}

function renderImage(el: Element, pool: AssetPool): string {
  const src = el.getAttribute('src') ?? ''
  const dataUri = pool.srcToDataUri(src) ?? src
  const alt = el.getAttribute('alt') ?? ''
  return `![${alt}](${dataUri})`
}

function renderMedia(tag: 'audio' | 'video', el: Element, pool: AssetPool): string {
  const rawSrc = el.getAttribute('src') ?? ''
  const src = pool.srcToDataUri(rawSrc) ?? rawSrc
  if (tag === 'audio') return `<audio controls src="${src}"></audio>`
  const rawPoster = el.getAttribute('poster') ?? ''
  const poster = rawPoster ? (pool.srcToDataUri(rawPoster) ?? rawPoster) : ''
  return `<video controls playsinline src="${src}"${poster ? ` poster="${poster}"` : ''}></video>`
}

function renderInlineNode(node: Node, pool: AssetPool): string {
  if (node.nodeType === 3) return node.textContent ?? ''
  if (node.nodeType !== 1) return ''
  const el = node as Element
  switch (el.tagName.toUpperCase()) {
    case 'BR':
      return '  \n'
    case 'STRONG':
    case 'B':
      return wrapMarker('**', renderInlineNodes(el, pool))
    case 'EM':
    case 'I':
      return wrapMarker('*', renderInlineNodes(el, pool))
    case 'U':
      return `<u>${renderInlineNodes(el, pool)}</u>`
    case 'S':
    case 'DEL':
    case 'STRIKE':
      return wrapMarker('~~', renderInlineNodes(el, pool))
    case 'MARK': {
      const inner = renderInlineNodes(el, pool)
      const color = el.getAttribute('data-color') || (el as HTMLElement).style?.backgroundColor || ''
      if (color) {
        const safe = escapeAttr(color)
        return `<mark data-color="${safe}" style="background-color: ${safe}; color: inherit">${inner}</mark>`
      }
      return `<mark>${inner}</mark>`
    }
    case 'CODE': {
      const t = el.textContent ?? ''
      if (!t) return ''
      const ticks = t.includes('`') ? '``' : '`'
      return `${ticks}${t}${ticks}`
    }
    case 'A': {
      const href = el.getAttribute('href') ?? ''
      const text = renderInlineNodes(el, pool)
      return href ? `[${text}](${href})` : text
    }
    case 'IMG':
      return renderImage(el, pool)
    case 'SPAN': {
      const classes = (el.getAttribute('class') ?? '').split(/\s+/)
      const inner = renderInlineNodes(el, pool)
      if (classes.includes('ld-wave')) return wrapMarker('%%', inner)
      if (classes.includes('ld-mask')) {
        return `<span class="ld-mask">${inner}</span>`
      }
      if (classes.includes('ld-blink')) {
        const color = el.getAttribute('data-color') || (el as HTMLElement).style?.color || ''
        if (color) {
          const safe = escapeAttr(color)
          return `<span class="ld-blink" data-color="${safe}" style="color: ${safe}">${inner}</span>`
        }
        return wrapMarker('!!', inner)
      }
      if (classes.includes('ld-fg')) {
        const color = el.getAttribute('data-color') || (el as HTMLElement).style?.color || ''
        if (color) {
          const safe = escapeAttr(color)
          return `<span class="ld-fg" data-color="${safe}" style="color: ${safe}">${inner}</span>`
        }
        return inner
      }
      if (classes.includes('ld-bg')) {
        const color = el.getAttribute('data-color') || (el as HTMLElement).style?.backgroundColor || ''
        if (color) {
          const safe = escapeAttr(color)
          return `<span class="ld-bg" data-color="${safe}" style="background-color: ${safe}">${inner}</span>`
        }
        return inner
      }
      return inner
    }
    case 'AUDIO':
      return renderMedia('audio', el, pool)
    case 'VIDEO':
      return renderMedia('video', el, pool)
    case 'SVG':
      return el.outerHTML
    default:
      return renderInlineNodes(el, pool)
  }
}

function renderInlineNodes(parent: Node, pool: AssetPool): string {
  let out = ''
  parent.childNodes.forEach((n) => {
    out += renderInlineNode(n, pool)
  })
  return out
}

function renderListItemContent(li: Element, pool: AssetPool): string {
  const parts: string[] = []
  let inline = ''
  li.childNodes.forEach((n) => {
    if (n.nodeType === 1) {
      const el = n as Element
      if (el.tagName === 'LABEL') return // 任务列表的复选框标签
      if (isBlockElement(el)) {
        if (inline.trim()) {
          parts.push(inline.trim())
          inline = ''
        }
        const s = renderBlock(el, pool)
        if (s.trim()) parts.push(s)
        return
      }
    }
    inline += n.nodeType === 3 ? (n.textContent ?? '') : renderInlineNode(n, pool)
  })
  if (inline.trim()) parts.push(inline.trim())
  return parts.join('\n')
}

function renderList(el: Element, pool: AssetPool): string {
  const ordered = el.tagName === 'OL'
  const isTask =
    el.getAttribute('data-type') === 'taskList' || el.querySelector(':scope > li[data-type="taskItem"]') !== null
  let index = Number(el.getAttribute('start') ?? '1') || 1
  const lines: string[] = []
  for (const li of Array.from(el.children)) {
    if (li.tagName !== 'LI') continue
    let marker: string
    if (isTask) {
      const input = li.querySelector('input[type="checkbox"]')
      const checked = li.getAttribute('data-checked') === 'true' || Boolean(input && input.hasAttribute('checked'))
      marker = checked ? '- [x] ' : '- [ ] '
    } else if (ordered) {
      marker = `${index++}. `
    } else {
      marker = '- '
    }
    const content = renderListItemContent(li, pool)
    const indent = ' '.repeat(marker.length)
    const contentLines = content.split('\n')
    lines.push(marker + (contentLines[0] ?? ''))
    for (let i = 1; i < contentLines.length; i++) {
      lines.push(contentLines[i] ? indent + contentLines[i] : '')
    }
  }
  return lines.join('\n')
}

function renderTable(el: Element, pool: AssetPool): string {
  const rows = Array.from(el.querySelectorAll('tr'))
  if (!rows.length) return ''
  const cellsOf = (tr: Element) =>
    Array.from(tr.children)
      .filter((c) => c.tagName === 'TH' || c.tagName === 'TD')
      .map((c) =>
        renderInlineNodes(c, pool)
          .replace(/\|/g, '\\|')
          .replace(/\n+/g, ' ')
          .trim(),
      )
  const header = cellsOf(rows[0])
  if (!header.length) return ''
  const lines = [
    `| ${header.join(' | ')} |`,
    `| ${header.map(() => '---').join(' | ')} |`,
  ]
  for (const tr of rows.slice(1)) {
    const cells = cellsOf(tr)
    while (cells.length < header.length) cells.push('')
    lines.push(`| ${cells.slice(0, header.length).join(' | ')} |`)
  }
  return lines.join('\n')
}

function renderBlock(el: Element, pool: AssetPool): string {
  const tag = el.tagName.toUpperCase()
  const heading = /^H([1-6])$/.exec(tag)
  if (heading) return `${'#'.repeat(Number(heading[1]))} ${renderInlineNodes(el, pool).trim()}`
  switch (tag) {
    case 'P':
      return renderInlineNodes(el, pool).trim()
    case 'BLOCKQUOTE': {
      const inner = renderBlocks(el, pool)
      return inner
        .split('\n')
        .map((l) => (l ? `> ${l}` : '>'))
        .join('\n')
    }
    case 'PRE': {
      const code = el.querySelector('code')
      const cls = `${el.getAttribute('class') ?? ''} ${code?.getAttribute('class') ?? ''}`
      const langMatch = /language-([\w-]+)/.exec(cls)
      const text = (code ?? el).textContent ?? ''
      return '```' + (langMatch?.[1] ?? '') + '\n' + text.replace(/\n$/, '') + '\n```'
    }
    case 'HR':
      return '---'
    case 'UL':
    case 'OL':
      return renderList(el, pool)
    case 'TABLE':
      return renderTable(el, pool)
    case 'AUDIO':
      return renderMedia('audio', el, pool)
    case 'VIDEO':
      return renderMedia('video', el, pool)
    case 'IMG':
      return renderImage(el, pool)
    case 'SVG':
      // 块级涂鸦：原样保留内联 SVG
      return el.outerHTML
    default: {
      if (el.querySelector('p,h1,h2,h3,h4,h5,h6,ul,ol,blockquote,pre,table,hr,audio,video')) {
        return renderBlocks(el, pool)
      }
      return renderInlineNodes(el, pool).trim()
    }
  }
}

function renderBlocks(root: ParentNode, pool: AssetPool): string {
  const parts: string[] = []
  root.childNodes.forEach((node) => {
    if (node.nodeType === 3) {
      const t = (node.textContent ?? '').trim()
      if (t) parts.push(t)
    } else if (node.nodeType === 1) {
      const s = renderBlock(node as Element, pool)
      if (s.trim()) parts.push(s.trim())
    }
  })
  return parts.join('\n\n')
}

/** 编辑器 HTML → Markdown 文本（媒体内联为 data URI） */
export function htmlToMarkdown(html: string, pool: AssetPool): string {
  const tpl = document.createElement('template')
  tpl.innerHTML = html
  const md = renderBlocks(tpl.content, pool)
  return md.replace(/\n{3,}/g, '\n\n').trimEnd() + '\n'
}