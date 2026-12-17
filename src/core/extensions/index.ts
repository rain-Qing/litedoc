export { DocImage } from './image'
export { Audio } from './audio'
export { Video } from './video'
export { Wave, Blink, TextMask, SyntaxUnderline } from './syntax'
export { Sketch } from './sketch'

import { DocImage } from './image'
import { Audio } from './audio'
import { Video } from './video'

/** 文档媒体节点扩展集合 */
export const mediaExtensions = [DocImage, Audio, Video]