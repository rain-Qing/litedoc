import { mergeAttributes, Node } from '@tiptap/core'

export interface SketchPath {
  d: string
  color?: string
  width?: number
}

export const SKETCH_VIEWBOX = '0 0 400 240'

function decodePaths(raw: string): SketchPath[] {
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((p): p is SketchPath => !!p && typeof (p as SketchPath).d === 'string' && !!(p as SketchPath).d)
      .map((p) => ({
        d: p.d,
        color: typeof p.color === 'string' ? p.color : '#1f2328',
        width: typeof p.width === 'number' && p.width > 0 ? p.width : 3,
      }))
  } catch {
    return []
  }
}

function parseSvgPaths(el: Element): string {
  const paths: SketchPath[] = []
  el.querySelectorAll('path').forEach((p) => {
    const d = p.getAttribute('d') ?? ''
    if (!d) return
    const width = Number(p.getAttribute('stroke-width') ?? '3')
    paths.push({
      d,
      color: p.getAttribute('stroke') ?? '#1f2328',
      width: Number.isFinite(width) && width > 0 ? width : 3,
    })
  })
  return JSON.stringify(paths)
}

/**
 * 块级涂鸦节点：内联 `<svg class="ld-sketch">`，落盘直接是页面内可渲染的矢量图。
 * paths 属性存 JSON（`d`/`color`/`width`），序列化为 SVG `<path>` 子元素。
 */
export const Sketch = Node.create({
  name: 'sketch',
  group: 'block',
  atom: true,
  draggable: true,

  addAttributes() {
    return {
      viewBox: {
        default: SKETCH_VIEWBOX,
        parseHTML: (el) => el.getAttribute('viewBox') || el.getAttribute('viewbox') || SKETCH_VIEWBOX,
        renderHTML: (attrs) => ({ viewBox: attrs.viewBox || SKETCH_VIEWBOX }),
      },
      paths: {
        default: '[]',
        parseHTML: (el) => parseSvgPaths(el),
        renderHTML: () => ({}),
      },
    }
  },

  parseHTML() {
    return [{ tag: 'svg.ld-sketch' }]
  },

  addNodeView() {
    return ({ node }) => {
      const attrs = node.attrs as { viewBox?: string; paths?: string }
      const viewBox = attrs.viewBox || SKETCH_VIEWBOX
      const parts = viewBox.split(/\s+/).map(Number)
      const width = Number.isFinite(parts[2]) && parts[2] > 0 ? parts[2] : 400
      const height = Number.isFinite(parts[3]) && parts[3] > 0 ? parts[3] : 240
      const ns = 'http://www.w3.org/2000/svg'
      const svg = document.createElementNS(ns, 'svg')
      svg.setAttribute('class', 'ld-sketch')
      svg.setAttribute('xmlns', ns)
      svg.setAttribute('viewBox', viewBox)
      svg.setAttribute('width', String(width))
      svg.setAttribute('height', String(height))
      svg.setAttribute('preserveAspectRatio', 'xMidYMid meet')
      svg.setAttribute('contenteditable', 'false')
      for (const p of decodePaths(attrs.paths ?? '[]')) {
        const path = document.createElementNS(ns, 'path')
        path.setAttribute('d', p.d)
        path.setAttribute('fill', 'none')
        path.setAttribute('stroke', p.color ?? '#1f2328')
        path.setAttribute('stroke-width', String(p.width ?? 3))
        path.setAttribute('stroke-linecap', 'round')
        path.setAttribute('stroke-linejoin', 'round')
        svg.appendChild(path)
      }
      const wrap = document.createElement('div')
      wrap.className = 'ld-sketch-wrap'
      wrap.setAttribute('contenteditable', 'false')
      wrap.appendChild(svg)
      return { dom: wrap }
    }
  },

  renderHTML({ node, HTMLAttributes }) {
    const attrs = node.attrs as { viewBox?: string; paths?: string }
    const { paths } = attrs
    const viewBox = attrs.viewBox || SKETCH_VIEWBOX
    const parts = viewBox.split(/\s+/).map(Number)
    const width = Number.isFinite(parts[2]) && parts[2] > 0 ? parts[2] : 400
    const height = Number.isFinite(parts[3]) && parts[3] > 0 ? parts[3] : 240
    const list = decodePaths(paths ?? '[]')
    const children = list.map((p) => [
      'path',
      {
        d: p.d,
        fill: 'none',
        stroke: p.color ?? '#1f2328',
        'stroke-width': String(p.width ?? 3),
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
      },
    ])
    return [
      'svg',
      mergeAttributes(HTMLAttributes, {
        class: 'ld-sketch',
        xmlns: 'http://www.w3.org/2000/svg',
        width: String(width),
        height: String(height),
        preserveAspectRatio: 'xMidYMid meet',
        contenteditable: 'false',
      }),
      ...children,
    ]
  },
})