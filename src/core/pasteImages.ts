export interface PasteImageResult {
  html: string
  totalImages: number
  embedded: number
  failed: number
}

function parseTemplate(html: string): HTMLTemplateElement {
  const tpl = document.createElement('template')
  tpl.innerHTML = html
  return tpl
}

/** 剪贴板 HTML 中是否含有 http(s) 外链图片 */
export function hasExternalImage(html: string): boolean {
  if (!html) return false
  const tpl = parseTemplate(html)
  return Array.from(tpl.content.querySelectorAll('img')).some((img) =>
    /^https?:\/\//i.test((img.getAttribute('src') ?? '').trim()),
  )
}

/**
 * 把剪贴板 HTML 里的外链图片逐个交给 embed 处理：
 * - embed 返回 blobUrl 时替换 src（转为内嵌资源）；
 * - 返回 null（如跨域失败）时保留外链，并写入 data-ld-external="1" 标记。
 */
export async function embedExternalImages(
  html: string,
  embed: (url: string) => Promise<string | null>,
): Promise<PasteImageResult> {
  const tpl = parseTemplate(html)
  let totalImages = 0
  let embedded = 0
  let failed = 0
  const imgs = Array.from(tpl.content.querySelectorAll('img'))
  for (const img of imgs) {
    const src = (img.getAttribute('src') ?? '').trim()
    if (!/^https?:\/\//i.test(src)) continue
    totalImages++
    const embeddedUrl = await embed(src)
    if (embeddedUrl) {
      img.setAttribute('src', embeddedUrl)
      img.removeAttribute('data-ld-external')
      embedded++
    } else {
      img.setAttribute('data-ld-external', '1')
      if (!img.getAttribute('title')) img.setAttribute('title', '外链图片（未能内嵌）')
      failed++
    }
  }
  return { html: tpl.innerHTML, totalImages, embedded, failed }
}