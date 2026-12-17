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

/** 闪烁：!!文字!! → <span class="ld-blink"> */
export const Blink = createDelimitedMark({
  name: 'blink',
  className: 'ld-blink',
  inputRe: BLINK_INPUT_RE,
  pasteRe: BLINK_PASTE_RE,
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