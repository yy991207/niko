// 聊天正文分段：识别 ```a2ui 代码块（含流式未闭合情况），其余内容按 markdown 处理
export type ChatSegment =
  | { type: 'markdown'; content: string }
  | { type: 'a2ui'; content: string; closed: boolean }

const FENCE_OPEN = /```a2ui[^\n]*\n/g

// 按顺序扫描 a2ui 围栏，避免正则跨块匹配出错
export function splitA2uiSegments(text: string): ChatSegment[] {
  const segments: ChatSegment[] = []
  let cursor = 0
  while (cursor < text.length) {
    FENCE_OPEN.lastIndex = cursor
    const match = FENCE_OPEN.exec(text)
    if (!match) {
      segments.push({ type: 'markdown', content: text.slice(cursor) })
      break
    }
    const fenceStart = match.index
    const bodyStart = match.index + match[0].length
    if (fenceStart > cursor) {
      segments.push({ type: 'markdown', content: text.slice(cursor, fenceStart) })
    }
    const closeIndex = text.indexOf('\n```', bodyStart)
    if (closeIndex === -1) {
      segments.push({ type: 'a2ui', content: text.slice(bodyStart), closed: false })
      break
    }
    segments.push({ type: 'a2ui', content: text.slice(bodyStart, closeIndex), closed: true })
    cursor = closeIndex + 4
  }
  return segments
}
