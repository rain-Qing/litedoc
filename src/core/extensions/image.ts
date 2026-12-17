import Image from '@tiptap/extension-image'
import { NodeSelection } from '@tiptap/pm/state'
import { computeResizedWidth, IMAGE_MIN_WIDTH } from '../imageCrop'

/** 文档图片节点：在 TipTap Image 基础上增加 width，允许 data: 源，行内排版，并带选中拖拽手柄 */
export const DocImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      width: {
        default: null,
        parseHTML: (el) => el.getAttribute('width'),
        renderHTML: (attrs) => (attrs.width ? { width: attrs.width } : {}),
      },
      external: {
        default: null,
        parseHTML: (el) => (el.getAttribute('data-ld-external') ? '1' : null),
        renderHTML: (attrs) => (attrs.external ? { 'data-ld-external': '1' } : {}),
      },
    }
  },

  addNodeView() {
    return ({ node, editor, getPos }) => {
      let currentNode = node
      let selected = false
      let previewWidth: number | null = null
      let cleanupDrag: (() => void) | null = null

      const dom = document.createElement('span')
      dom.className = 'ld-image-wrap'
      dom.draggable = true
      dom.contentEditable = 'false'

      const img = document.createElement('img')
      img.draggable = false
      dom.appendChild(img)

      const handle = document.createElement('span')
      handle.className = 'ld-image-resize'
      handle.title = '拖动调整宽度，双击恢复原始大小'
      handle.draggable = false
      handle.setAttribute('aria-label', '调整图片宽度')
      dom.appendChild(handle)

      const render = () => {
        const attrs = currentNode.attrs
        const src = typeof attrs.src === 'string' ? attrs.src : ''
        if (img.getAttribute('src') !== src) img.src = src
        img.alt = typeof attrs.alt === 'string' ? attrs.alt : ''
        if (attrs.external) img.setAttribute('data-ld-external', '1')
        else img.removeAttribute('data-ld-external')
        if (attrs.title) img.title = String(attrs.title)
        else if (attrs.external) img.title = '外链图片（未能内嵌）'
        else img.removeAttribute('title')

        if (previewWidth !== null) {
          img.style.width = `${previewWidth}px`
        } else if (attrs.width) {
          const w = parseInt(String(attrs.width), 10)
          img.style.width = Number.isFinite(w) && w > 0 ? `${w}px` : ''
        } else {
          img.style.width = ''
        }
        dom.classList.toggle('is-selected', selected)
      }

      const applyWidth = (width: number | null) => {
        const pos = getPos()
        if (typeof pos !== 'number') return
        try {
          const tr = editor.state.tr.setNodeMarkup(pos, undefined, {
            ...currentNode.attrs,
            width,
          })
          tr.setSelection(NodeSelection.create(tr.doc, pos))
          editor.view.dispatch(tr)
        } catch (err) {
          console.warn('[LiteDoc] 更新图片宽度失败：', err)
        }
      }

      const endDrag = (commit: boolean) => {
        cleanupDrag?.()
        cleanupDrag = null
        if (commit && previewWidth !== null) {
          const w = previewWidth
          previewWidth = null
          applyWidth(w)
        } else {
          previewWidth = null
          render()
        }
      }

      const onPointerDown = (event: PointerEvent) => {
        if (event.button !== 0) return
        event.preventDefault()
        event.stopPropagation()
        const startX = event.clientX
        const rect = img.getBoundingClientRect()
        const parsed = parseInt(String(currentNode.attrs.width ?? ''), 10)
        const startWidth = rect.width || (Number.isFinite(parsed) && parsed > 0 ? parsed : 0)
        if (!startWidth) return
        const pm = dom.closest('.ProseMirror') as HTMLElement | null
        const maxWidth = Math.max(IMAGE_MIN_WIDTH, pm?.clientWidth || 2000)
        let moved = false

        const onMove = (ev: PointerEvent) => {
          moved = true
          previewWidth = computeResizedWidth(startWidth, ev.clientX - startX, maxWidth)
          render()
        }
        const onUp = () => endDrag(moved)
        const onCancel = () => endDrag(false)

        window.addEventListener('pointermove', onMove)
        window.addEventListener('pointerup', onUp)
        window.addEventListener('pointercancel', onCancel)
        cleanupDrag = () => {
          window.removeEventListener('pointermove', onMove)
          window.removeEventListener('pointerup', onUp)
          window.removeEventListener('pointercancel', onCancel)
        }
      }

      const onDoubleClick = (event: MouseEvent) => {
        event.preventDefault()
        event.stopPropagation()
        previewWidth = null
        applyWidth(null)
      }

      handle.addEventListener('pointerdown', onPointerDown)
      handle.addEventListener('dblclick', onDoubleClick)

      render()

      return {
        dom,
        update(updated) {
          if (updated.type.name !== currentNode.type.name) return false
          currentNode = updated
          previewWidth = null
          render()
          return true
        },
        selectNode() {
          selected = true
          dom.classList.add('is-selected')
        },
        deselectNode() {
          selected = false
          dom.classList.remove('is-selected')
        },
        stopEvent(event: Event) {
          return !!event.target && handle.contains(event.target as Node)
        },
        ignoreMutation() {
          return true
        },
        destroy() {
          cleanupDrag?.()
          handle.removeEventListener('pointerdown', onPointerDown)
          handle.removeEventListener('dblclick', onDoubleClick)
        },
      }
    }
  },
}).configure({ allowBase64: true, inline: true })