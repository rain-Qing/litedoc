import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { AUTOSAVE_KEY, clearDraft, loadDraft, saveDraft } from '../src/io/draftStore'

describe('draftStore', () => {
  it('保存、覆盖、读取、清空草稿', async () => {
    expect(await loadDraft()).toBeNull()

    await saveDraft({
      id: AUTOSAVE_KEY,
      html: '<html>draft-1</html>',
      title: '草稿',
      fileName: 'a.html',
      updatedAt: 123,
    })
    const got = await loadDraft()
    expect(got?.html).toBe('<html>draft-1</html>')
    expect(got?.title).toBe('草稿')
    expect(got?.fileName).toBe('a.html')
    expect(got?.updatedAt).toBe(123)

    await saveDraft({
      id: AUTOSAVE_KEY,
      html: '<html>draft-2</html>',
      title: '草稿2',
      fileName: 'a.html',
      updatedAt: 456,
    })
    expect((await loadDraft())?.title).toBe('草稿2')

    await clearDraft()
    expect(await loadDraft()).toBeNull()
  })
})