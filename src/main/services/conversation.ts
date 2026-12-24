import { promptChatSession } from '../agent/chatSession'
import { loadChatConfigForSession } from './teaching'

// 普通对话：走 Pi 原生多轮会话（每个聊天会话一个常驻 Pi 会话，上下文与压缩由 Pi 自己维护）
export async function chatReply(
  sessionId: string,
  message: string,
  signal?: AbortSignal,
  onThinking?: (delta: string) => void
): Promise<string> {
  const config = await loadChatConfigForSession(sessionId)
  const raw = await promptChatSession(sessionId, message, config, { signal, onThinking })
  return raw.trim()
}
