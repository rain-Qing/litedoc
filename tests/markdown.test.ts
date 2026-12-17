import { describe, expect, it } from 'vitest'
import { generateJSON } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import TaskList from '@tiptap/extension-task-list'
import TaskItem from '@tiptap/extension-task-item'
import { AssetPool } from '../src/core/assetPool'
import { htmlToMarkdown, markdownToHtml } from '../src/io/markdown'

const taskExtensions = [StarterKit, TaskList, TaskItem]

describe('markdownToHtml', () => {
  it('带颜色的闪烁 span 在 markdown 往返中保留颜色', async () => {
    const html = await markdownToHtml(
      '<p><span class="ld-blink" data-color="#16a34a" style="color: #16a34a">闪</span></p>',
    )
    const pool = new AssetPool()
    const md = htmlToMarkdown(html, pool)
    expect(md).toContain('data-color="#16a34a"')
    expect(md).toContain('style="color: #16a34a"')
    const back = await markdownToHtml(md)
    expect(back).toContain('class="ld-blink"')
    expect(back).toContain('data-color="#16a34a"')
    pool.dispose()
  })

  it('解析标题、强调、列表、表格', async () => {
    const md = '# 标题\n\n**粗** *斜* ~~删~~ `code`\n\n- 甲\n- 乙\n\n| A | B |\n|---|---|\n| 1 | 2 |\n'
    const html = await markdownToHtml(md)
    expect(html).toContain('<h1>标题</h1>')
    expect(html).toContain('<strong>粗</strong>')
    expect(html).toContain('<em>斜</em>')
    expect(html).toContain('<s>删</s>')
    expect(html).toContain('<code>code</code>')
    expect(html).toContain('<li>甲</li>')
    expect(html).toContain('<table>')
  })

  it('GFM 任务列表转成 TipTap TaskList 结构并能被编辑器解析', async () => {
    const md = '- [ ] 待办\n- [x] 已完成\n'
    const html = await markdownToHtml(md)
    expect(html).toContain('data-type="taskList"')
    expect(html).toContain('data-checked="false"')
    expect(html).toContain('data-checked="true"')
    expect(html).not.toContain('[ ]')
    expect(html).not.toContain('[x]')

    const json = generateJSON(html, taskExtensions)
    const list = json.content[0] as {
      type: string
      content?: Array<{ type: string; attrs?: { checked?: boolean }; content?: unknown }>
    }
    expect(list.type).toBe('taskList')
    expect(list.content?.length).toBe(2)
    expect(list.content?.[0]?.type).toBe('taskItem')
    expect(list.content?.[0]?.attrs?.checked).toBe(false)
    expect(list.content?.[1]?.attrs?.checked).toBe(true)
  })

  it('自定义扩展语法：==高亮== / ++下划线++ / ~~删除线~~ / %%波浪线%% / !!闪烁!!', async () => {
    const md = [
      '==高亮== ++下划线++ ~~删除~~ %%波浪%% !!闪烁!!',
      '',
      '==**粗高**== 与 %%[链](https://e.com)%%',
      '',
      '不成立：== 空格 == 与 ++未闭合',
    ].join('\n')
    const html = await markdownToHtml(md)
    expect(html).toContain('<mark>高亮</mark>')
    expect(html).toContain('<u>下划线</u>')
    expect(html).toContain('<s>删除</s>')
    expect(html).toContain('<span class="ld-wave">波浪</span>')
    expect(html).toContain('<span class="ld-blink">闪烁</span>')
    expect(html).toContain('<mark><strong>粗高</strong></mark>')
    expect(html).toContain('<span class="ld-wave"><a href="https://e.com">链</a></span>')
    expect(html).toContain('== 空格 ==')
    expect(html).toContain('++未闭合')
  })

  it('清洗脚本、事件属性与 javascript: 链接', async () => {
    // 不用 <iframe> 作为样例：happy-dom 解析到 iframe 时会向控制台输出“iframe 加载被禁用”的错误（真实浏览器 DOMParser 为惰性解析，无此问题）
    const md =
      '<script>alert(1)</script>\n\n<a href="javascript:alert(1)" onclick="evil()">链接</a>\n\n<object data="https://x"></object><embed src="https://x">\n'
    const html = await markdownToHtml(md)
    expect(html).not.toContain('<script')
    expect(html).not.toContain('alert(1)')
    expect(html).not.toContain('onclick')
    expect(html).not.toContain('javascript:')
    expect(html).not.toContain('<object')
    expect(html).not.toContain('<embed')
    expect(html).toContain('链接')
  })

  it('相对路径图片通过 resolveImage 替换；外链与 data URI 不处理', async () => {
    const seen: string[] = []
    const md = '![a](images/a.png)\n\n![b](https://example.com/b.png)\n\n![c](data:image/png;base64,AAAA)\n'
    const html = await markdownToHtml(md, {
      resolveImage: (src) => {
        seen.push(src)
        return src === 'images/a.png' ? 'blob:resolved-a' : null
      },
    })
    expect(seen).toEqual(['images/a.png'])
    expect(html).toContain('src="blob:resolved-a"')
    expect(html).toContain('src="https://example.com/b.png"')
    expect(html).toContain('src="data:image/png;base64,AAAA"')
  })
})

describe('htmlToMarkdown', () => {
  it('行内样式、链接、高亮、下划线', async () => {
    const pool = new AssetPool()
    const html =
      '<h1>标题</h1><p>正文 <strong>粗</strong> <em>斜</em> <s>删</s> <code>x</code> <mark>高亮</mark> <u>下划线</u> <a href="https://e.com">链</a></p>'
    const md = htmlToMarkdown(html, pool)
    expect(md).toBe('# 标题\n\n正文 **粗** *斜* ~~删~~ `x` <mark>高亮</mark> <u>下划线</u> [链](https://e.com)\n')
  })

  it('自定义语法导出：波浪线/闪烁输出原标记，高亮/下划线降级为 HTML 标签，并可再导回', async () => {
    const pool = new AssetPool()
    const html =
      '<p><mark>高</mark> <u>下</u> <span class="ld-wave">波</span> <span class="ld-blink">闪</span></p>'
    const md = htmlToMarkdown(html, pool)
    expect(md).toBe('<mark>高</mark> <u>下</u> %%波%% !!闪!!\n')
    const back = await markdownToHtml(md)
    expect(back).toContain('<mark>高</mark>')
    expect(back).toContain('<u>下</u>')
    expect(back).toContain('<span class="ld-wave">波</span>')
    expect(back).toContain('<span class="ld-blink">闪</span>')
  })

  it('有序/无序/嵌套/任务列表', () => {
    const pool = new AssetPool()
    expect(htmlToMarkdown('<ul><li>甲</li><li>乙<ul><li>丙</li></ul></li></ul>', pool)).toBe('- 甲\n- 乙\n  - 丙\n')
    expect(htmlToMarkdown('<ol><li>a</li><li>b</li></ol>', pool)).toBe('1. a\n2. b\n')
    const tasks =
      '<ul data-type="taskList"><li data-type="taskItem" data-checked="true"><label><input type="checkbox" checked><span></span></label><div><p>做完了</p></div></li><li data-type="taskItem" data-checked="false"><label><input type="checkbox"><span></span></label><div><p>没做</p></div></li></ul>'
    expect(htmlToMarkdown(tasks, pool)).toBe('- [x] 做完了\n- [ ] 没做\n')
  })

  it('引用与代码块', () => {
    const pool = new AssetPool()
    const html = '<blockquote><p>引用一</p><p>引用二</p></blockquote><pre><code class="language-ts">const a = 1\n</code></pre>'
    expect(htmlToMarkdown(html, pool)).toBe('> 引用一\n>\n> 引用二\n\n```ts\nconst a = 1\n```\n')
  })

  it('GFM 表格并转义单元格里的竖线', () => {
    const pool = new AssetPool()
    const html =
      '<table><tbody><tr><th><p>A</p></th><th><p>B</p></th></tr><tr><td><p>1</p></td><td><p>2|x</p></td></tr></tbody></table>'
    expect(htmlToMarkdown(html, pool)).toBe('| A | B |\n| --- | --- |\n| 1 | 2\\|x |\n')
  })

  it('媒体以内嵌 data URI 输出：图片 Markdown 语法，音视频 HTML 标签', async () => {
    const pool = new AssetPool()
    const img = await pool.addBase64('image/png', 'aGVsbG8=')
    const video = await pool.addBase64('video/mp4', 'AAAAIGZ0eXA=')
    const poster = await pool.addBase64('image/webp', 'cG9zdGVy')
    const audio = await pool.addBase64('audio/mpeg', 'SUQzAAAA')
    const html = `<p>看图 <img src="${img.blobUrl}" alt="图"></p><video controls src="${video.blobUrl}" poster="${poster.blobUrl}"></video><audio controls src="${audio.blobUrl}"></audio>`
    const md = htmlToMarkdown(html, pool)
    expect(md).toContain('看图 ![图](data:image/png;base64,aGVsbG8=)')
    expect(md).toContain(
      '<video controls playsinline src="data:video/mp4;base64,AAAAIGZ0eXA=" poster="data:image/webp;base64,cG9zdGVy"></video>',
    )
    expect(md).toContain('<audio controls src="data:audio/mpeg;base64,SUQzAAAA"></audio>')
    expect(md).not.toContain('blob:')
  })

  it('导出后再导入：结构与媒体保留', async () => {
    const pool = new AssetPool()
    const img = await pool.addBase64('image/png', 'aGVsbG8=')
    const html = `<h2>小节</h2><ul data-type="taskList"><li data-type="taskItem" data-checked="false"><label><input type="checkbox"><span></span></label><div><p>任务 <img src="${img.blobUrl}" alt="图"></p></div></li></ul>`
    const md = htmlToMarkdown(html, pool)
    const back = await markdownToHtml(md)
    expect(back).toContain('<h2>小节</h2>')
    expect(back).toContain('data-type="taskList"')
    expect(back).toContain('data-checked="false"')
    expect(back).toContain('src="data:image/png;base64,aGVsbG8="')
    const json = generateJSON(back, taskExtensions)
    const list = json.content.find((n: { type: string }) => n.type === 'taskList') as
      | { content?: Array<{ attrs?: { checked?: boolean } }> }
      | undefined
    expect(list?.content?.[0]?.attrs?.checked).toBe(false)
  })
})