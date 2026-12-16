import { mergeAttributes, Node } from '@tiptap/core'

/** 视频块节点：<video controls playsinline src="..." poster="..."> */
export const Video = Node.create({
  name: 'video',
  group: 'block',
  atom: true,
  draggable: true,

  addAttributes() {
    return {
      src: { default: null },
      poster: { default: null },
    }
  },

  parseHTML() {
    return [{ tag: 'video[src]' }]
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'video',
      mergeAttributes(HTMLAttributes, { controls: '', playsinline: '', preload: 'metadata' }),
    ]
  },
})