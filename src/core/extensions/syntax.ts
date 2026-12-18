/**
 * 自定义扩展语法（输入/粘贴层的语法糖）：
 * - `==文字==` 高亮（复用 Highlight 内置规则）
 * - `++文字++` 下划线（给内置 Underline 补输入/粘贴规则）
 * - `~~文字~~` 删除线（复用 Strike 内置规则）
 * - `%%文字%%` 波浪线 → `<span class="ld-wave">`
 * - `!!文字!!` 闪烁 → `<span class="ld-blink">`
 */
import { Mark, markInputRule, markPasteRule, mergeAttributes } from '@tiptap/core'
import Underline from '@tiptap/extension-underline'

const WAVE_INPUT_RE = /(?:^|\s)(%%(?!\s+%%)((?:[^%]+))%%(?!\s+%%))$/
const WAVE_PASTE_RE = /(?:^|\s)(%%(?!\s+%%)((?:[^%]+))%%(?!\s+%%))/g
const BLINK_INPUT_RE = /(?:^|\s)(!!(?!\s+!!)((?:[^!]+))!!(?!\s+!!))$/
const BLINK_PASTE_RE = /(?:^|\s)(!!(?!\s+!!)((?:[^!]+))!!(?!\s+!!))/g
const UNDERLINE_INPUT_RE = /(?:^|\s)(\+\+(?!\s+\+\+)((?:[^+]+))\+\+(?!\s+\+\+))$/
const UNDERLINE_PASTE_RE = /(?:^|\s)(\+\+(?!\s+\+\+)((?:[^+]+))\+\+(?!\s+\+\+))/g

function createDelimitedMark(options: { name: string; className: string; inputRe: RegExp; pasteRe: RegExp }) {
  return Mark.create({
    name: options.name,

    parseHTML() {
      return [{ tag: `span.${options.className}` }]
    },

    renderHTML({ HTMLAttributes }) {
      return ['span', mergeAttributes(HTMLAttributes, { class: options.className }), 0]
    },

    addInputRules() {
      return [markInputRule({ find: options.inputRe, type: this.type })]
    },

    addPasteRules() {
      return [markPasteRule({ find: options.pasteRe, type: this.type })]
    },
  })
}

/** 波浪线：%%文字%% → <span class="ld-wave"> */
export const Wave = createDelimitedMark({
  name: 'wave',
  className: 'ld-wave',
  inputRe: WAVE_INPUT_RE,
  pasteRe: WAVE_PASTE_RE,
})

/** 闪烁：!!文字!! → <span class="ld-blink">，支持自定义文字颜色（color 属性，默认红色由样式提供） */
export const Blink = Mark.create({
  name: 'blink',

  addAttributes() {
    return {
      color: {
        default: null,
        parseHTML: (el) => {
          const attr = el.getAttribute('data-color')
          if (attr) return attr
          const styleColor = (el as HTMLElement).style?.color
          return styleColor || null
        },
        renderHTML: (attrs) => {
          const color = typeof attrs.color === 'string' ? attrs.color.trim() : ''
          if (!color) return {}
          return { 'data-color': color, style: `color: ${color}` }
        },
      },
    }
  },

  parseHTML() {
    return [{ tag: 'span.ld-blink' }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes, { class: 'ld-blink' }), 0]
  },

  addInputRules() {
    return [markInputRule({ find: BLINK_INPUT_RE, type: this.type })]
  },

  addPasteRules() {
    return [markPasteRule({ find: BLINK_PASTE_RE, type: this.type })]
  },
})

/** 文本打码：<span class="ld-mask">，默认隐藏文字，点击后在编辑/阅读中切换显示 */
export const TextMask = Mark.create({
  name: 'textMask',

  addAttributes() {
    return {
      revealed: {
        default: false,
        parseHTML: () => false,
        renderHTML: (attrs) => (attrs.revealed ? { 'data-revealed': 'true' } : {}),
      },
    }
  },

  parseHTML() {
    return [{ tag: 'span.ld-mask' }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes, { class: 'ld-mask' }), 0]
  },
})

/** 带 ++文字++ 输入/粘贴规则的下划线（替换 StarterKit 内置 Underline） */
export const SyntaxUnderline = Underline.extend({
  addInputRules() {
    return [markInputRule({ find: UNDERLINE_INPUT_RE, type: this.type })]
  },

  addPasteRules() {
    return [markPasteRule({ find: UNDERLINE_PASTE_RE, type: this.type })]
  },
})

/** 通用颜色标记：<span class="ld-fg" style="color: …"> / <span class="ld-bg" style="background-color: …"> */
function createColorMark(name: string, className: string, cssProp: 'color' | 'background-color') {
  return Mark.create({
    name,

    addAttributes() {
      return {
        color: {
          default: null,
          parseHTML: (el) => {
            const attr = el.getAttribute('data-color')
            if (attr) return attr
            const styleValue = (el as HTMLElement).style?.getPropertyValue(cssProp)
            return styleValue || null
          },
          renderHTML: (attrs) => {
            const color = typeof attrs.color === 'string' ? attrs.color.trim() : ''
            if (!color) return {}
            return { 'data-color': color, style: `${cssProp}: ${color}` }
          },
        },
      }
    },

    parseHTML() {
      return [{ tag: `span.${className}` }]
    },

    renderHTML({ HTMLAttributes }) {
      return ['span', mergeAttributes(HTMLAttributes, { class: className }), 0]
    },
  })
}

/** 字体颜色：<span class="ld-fg" style="color: #…"> */
export const TextColor = createColorMark('textColor', 'ld-fg', 'color')

/** 背景色：<span class="ld-bg" style="background-color: #…"> */
export const BgColor = createColorMark('bgColor', 'ld-bg', 'background-color')