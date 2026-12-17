import Image from '@tiptap/extension-image'

/** 文档图片节点：在 TipTap Image 基础上增加 width，允许 data: 源，行内排版 */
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
}).configure({ allowBase64: true, inline: true })