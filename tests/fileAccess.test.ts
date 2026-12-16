import { afterEach, describe, expect, it } from 'vitest'
import { ensureHtmlName, saveDocumentFile } from '../src/io/fileAccess'

const w = window as unknown as Record<string, unknown>

afterEach(() => {
  delete w.showSaveFilePicker
  delete w.showOpenFilePicker
})

describe('ensureHtmlName', () => {
  it('补全 .html 后缀，已带后缀则保留', () => {
    expect(ensureHtmlName('我的文档')).toBe('我的文档.html')
    expect(ensureHtmlName('a.html')).toBe('a.html')
    expect(ensureHtmlName('a.HTM')).toBe('a.HTM')
    expect(ensureHtmlName('   ')).toBe('未命名文档.html')
  })
})

describe('saveDocumentFile', () => {
  it('不支持 File System Access API 时降级为下载', async () => {
    const res = await saveDocumentFile('<html></html>', { suggestedName: '测试', handle: null, forceDialog: false })
    expect(res).not.toBeNull()
    expect(res!.method).toBe('download')
    expect(res!.filename).toBe('测试.html')
    expect(res!.handle).toBeNull()
  })

  it('支持时弹出保存框并写入内容；已有句柄且非另存为时直接覆盖', async () => {
    let written = ''
    let pickerCalls = 0
    const fakeHandle = {
      name: 'doc.html',
      createWritable: async () => ({
        write: async (c: string) => {
          written = c
        },
        close: async () => {},
      }),
    }
    w.showSaveFilePicker = async () => {
      pickerCalls++
      return fakeHandle
    }

    const first = await saveDocumentFile('<html>1</html>', { suggestedName: 'doc', handle: null, forceDialog: false })
    expect(first?.method).toBe('fs')
    expect(first?.filename).toBe('doc.html')
    expect(written).toBe('<html>1</html>')
    expect(pickerCalls).toBe(1)

    const second = await saveDocumentFile('<html>2</html>', {
      suggestedName: 'doc.html',
      handle: fakeHandle as unknown as FileSystemFileHandle,
      forceDialog: false,
    })
    expect(second?.method).toBe('fs')
    expect(written).toBe('<html>2</html>')
    expect(pickerCalls).toBe(1)

    await saveDocumentFile('<html>3</html>', {
      suggestedName: 'doc.html',
      handle: fakeHandle as unknown as FileSystemFileHandle,
      forceDialog: true,
    })
    expect(pickerCalls).toBe(2)
  })

  it('用户取消保存框时返回 null，且不产生下载', async () => {
    w.showSaveFilePicker = async () => {
      const err = new Error('abort')
      err.name = 'AbortError'
      throw err
    }
    const res = await saveDocumentFile('<html></html>', { suggestedName: 'x', handle: null, forceDialog: false })
    expect(res).toBeNull()
  })
})