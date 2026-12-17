import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import {
  AUTOSAVE_KEY,
  clearDraft,
  listDraftAssetIds,
  loadDraft,
  loadDraftAsset,
  pruneDraftAssets,
  saveDraft,
  saveDraftAssets,
} from '../src/io/draftStore'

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

  it('草稿资源按 id 增量保存、读取、裁剪与清空', async () => {
    const idA = 'a'.repeat(24)
    const idB = 'b'.repeat(24)
    await saveDraftAssets([
      { id: idA, mime: 'image/png', base64: 'AAAA' },
      { id: idB, mime: 'video/mp4', base64: 'BBBB' },
    ])
    expect((await loadDraftAsset(idA))?.base64).toBe('AAAA')
    expect((await loadDraftAsset(idB))?.mime).toBe('video/mp4')
    expect((await listDraftAssetIds()).sort()).toEqual([idA, idB])

    // 只保留仍被草稿引用的资源，其余删除
    await pruneDraftAssets([idB])
    expect(await loadDraftAsset(idA)).toBeNull()
    expect(await loadDraftAsset(idB)).not.toBeNull()
    expect(await listDraftAssetIds()).toEqual([idB])

    // 清空草稿时一并清空资源
    await clearDraft()
    expect(await loadDraftAsset(idB)).toBeNull()
    expect(await listDraftAssetIds()).toEqual([])
  })
})