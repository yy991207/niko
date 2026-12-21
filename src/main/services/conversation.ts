import { z } from 'zod'
import { completeText, extractJson, LessonError } from '../agent/client'
import { loadChatConfig } from './teaching'
import { buildConversationMessages, type ConversationHistoryItem } from '../teaching/prompt'
import { logger } from '../logger'

// 普通对话入口的意图判定：由 Pi Agent 判断是开课（LESSON）还是普通对话（CHAT）并同时给出回复
export type ConversationJudgement =
  | { intent: 'LESSON' }
  | { intent: 'CHAT'; reply: string }

const JudgementSchema = z.union([
  z.object({ intent: z.literal('LESSON') }),
  z.object({ intent: z.literal('CHAT'), reply: z.string().trim().min(1) }),
])

export async function judgeConversation(
  history: ConversationHistoryItem[],
  message: string,
  signal?: AbortSignal
): Promise<ConversationJudgement> {
  const config = await loadChatConfig()
  const raw = await completeText(config, buildConversationMessages(history, message), { signal })
  try {
    const parsed = JudgementSchema.parse(JSON.parse(extractJson(raw)))
    if (parsed.intent === 'LESSON') {
      return { intent: 'LESSON' }
    }
    return { intent: 'CHAT', reply: parsed.reply }
  } catch (err) {
    logger.error('Conversation', '意图判定结果解析失败', err)
    throw new LessonError('PARSE_ERROR', '没太明白你的意思，请换种说法再试一次')
  }
}
