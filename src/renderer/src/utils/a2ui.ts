// 聊天正文分段：识别 ```a2ui 代码块（含流式未闭合情况），其余内容按 markdown 处理
export type ChatSegment =
  | { type: 'markdown'; content: string }
  | { type: 'a2ui'; content: string; closed: boolean }

// A2UI 交互动作：用户在界面上点击按钮（如“提交答案”）时由前端回传给模型的事件
// 对应协议里的 Action event：name 为动作名，context 为用户在界面上填写/选择的数据
export interface A2uiActionPayload {
  name: string
  surfaceId?: string
  sourceComponentId?: string
  timestamp?: string
  context?: Record<string, unknown>
  userMessage?: string
}

// 把 A2UI 交互动作拼成一条用户发言：模型据此判题/继续对话
// 格式与提示词里的约定一致：以「[A2UI 界面操作]」开头，后接包含 action.name / action.context 的 JSON
// userMessage 只是可读前缀，不能替代 JSON：否则模型只能看到一句提交通知，拿不到用户填写/选择的数据（context）
export function formatA2uiActionMessage(action: A2uiActionPayload): string {
  const userMessage = typeof action.userMessage === 'string' ? action.userMessage.trim() : ''
  const payload = {
    version: '1.0',
    action: {
      name: action.name,
      surfaceId: action.surfaceId,
      context: action.context ?? {},
    },
  }
  const jsonBlock = `[A2UI 界面操作]\n${JSON.stringify(payload)}`
  return userMessage ? `${userMessage}\n\n${jsonBlock}` : jsonBlock
}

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
