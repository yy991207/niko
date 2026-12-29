import { promptChatSession, type AssistantSegment, type ReplyMetrics } from '../agent/chatSession'
import { loadChatConfigForSession } from './models'
import type { TraceRecorder } from './trace'
import type { ChatImage } from '@shared/schemas/event.schema'

// 图片扩展名：用于从附件清单里识别哪些条目是已内联传给模型的图片
const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'heic', 'avif']

function isImageAttachmentName(name: string): boolean {
  const ext = name.split('.').pop()?.toLowerCase() ?? ''
  return IMAGE_EXTENSIONS.includes(ext)
}

// 生成发给模型的提示词：图片已随消息内联提供，这里去掉图片附件条目并明确说明，
// 避免模型把文件名当成磁盘上的文件去查找（落库文本保持不变，气泡仍需展示附件名）
export function buildModelPromptText(text: string, imageCount: number): string {
  if (imageCount <= 0) return text
  const marker = '\n\n[附件]\n'
  const markerIndex = text.lastIndexOf(marker)
  let body = text
  let keptLines: string[] = []
  if (markerIndex >= 0) {
    const lines = text
      .slice(markerIndex + marker.length)
      .split('\n')
      .filter((line) => line.trim().length > 0)
    const parsed: { name: string; line: string }[] = []
    let valid = lines.length > 0
    for (const line of lines) {
      const match = line.match(/^- (.+?)（(\d+(?:\.\d+)? (?:KB|MB))） 路径：(.+?)；读取方式：.+$/)
      if (!match) {
        valid = false
        break
      }
      parsed.push({ name: match[1], line })
    }
    if (valid) {
      body = text.slice(0, markerIndex)
      keptLines = parsed.filter((entry) => !isImageAttachmentName(entry.name)).map((e) => e.line)
    }
  }
  const attachmentBlock = keptLines.length > 0 ? `${marker}${keptLines.join('\n')}` : ''
  const note = `（用户已随消息内联提供 ${imageCount} 张图片，可直接查看，无需在磁盘上查找文件）`
  return `${body}${attachmentBlock}\n\n${note}`
}

// 普通对话：走 Pi 原生多轮会话（每个聊天会话一个常驻 Pi 会话，上下文与压缩由 Pi 自己维护）
export async function chatReply(
  sessionId: string,
  message: string,
  signal?: AbortSignal,
  onThinking?: (delta: string) => void,
  trace?: TraceRecorder,
  images?: ChatImage[],
  onUsageChange?: () => void,
  onReplyMetrics?: (metrics: ReplyMetrics) => void,
  // 排队消息注入前的助手内容作为独立一段回调出去落库
  onSegmentComplete?: (segment: AssistantSegment) => void,
  // 本轮正文流式增量（不含思考过程）
  onDelta?: (delta: string) => void
): Promise<string> {
  const config = await loadChatConfigForSession(sessionId)
  // 带图片的一轮：提示词里去掉图片附件条目，图片本身随 images 参数内联传给模型
  const modelMessage = buildModelPromptText(message, images?.length ?? 0)
  const raw = await promptChatSession(sessionId, modelMessage, config, {
    signal,
    onThinking,
    trace,
    images,
    onUsageChange,
    onReplyMetrics,
    onSegmentComplete,
    onDelta,
  })
  return raw.trim()
}
