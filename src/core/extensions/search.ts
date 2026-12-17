import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import type { EditorView } from '@tiptap/pm/view'
import type { SearchMatch } from '../search'

interface SearchPluginState {
  matches: SearchMatch[]
  current: number
}

export const searchPluginKey = new PluginKey<SearchPluginState>('litedocSearch')

/** 更新查找高亮（只更新装饰，不进入撤销历史） */
export function setSearchHighlights(view: EditorView, matches: SearchMatch[], current: number): void {
  const tr = view.state.tr
    .setMeta(searchPluginKey, { matches, current } satisfies SearchPluginState)
    .setMeta('addToHistory', false)
  view.dispatch(tr)
}

export const SearchHighlight = Extension.create({
  name: 'searchHighlight',
  addProseMirrorPlugins() {
    return [
      new Plugin<SearchPluginState>({
        key: searchPluginKey,
        state: {
          init: () => ({ matches: [], current: -1 }),
          apply(tr, value) {
            const meta = tr.getMeta(searchPluginKey) as SearchPluginState | undefined
            if (meta) return meta
            if (tr.docChanged) return { matches: [], current: -1 }
            return value
          },
        },
        props: {
          decorations(state) {
            const pluginState = searchPluginKey.getState(state)
            if (!pluginState || !pluginState.matches.length) return null
            const decos = pluginState.matches.map((m, i) =>
              Decoration.inline(m.from, m.to, {
                class: i === pluginState.current ? 'ld-search-hit ld-search-current' : 'ld-search-hit',
              }),
            )
            return DecorationSet.create(state.doc, decos)
          },
        },
      }),
    ]
  },
})