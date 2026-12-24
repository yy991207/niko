import { z } from 'zod'
import { eq } from 'drizzle-orm'
import { StudentProfileSchema, type StudentProfile } from '@shared/schemas/agent.schema'
import { getDb } from '../database'
import { learningSessions } from '../database/schema'
import { completeText, extractJson, LessonError } from '../agent/client'
import { loadChatConfig, loadChatConfigForSession } from './teaching'
import { buildDiagnosticMessages, type ConversationHistoryItem } from '../teaching/prompt'
import { promptChatSession } from '../agent/chatSession'
import { logger } from '../logger'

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

// ========== 开课前学情摸底（diagnostic-assessment 技能） ==========

export type DiagnosticTurn =
  | { ready: false; reply: string }
  | { ready: true; profile: StudentProfile; reply: string }

const DiagnosticTurnSchema = z.union([
  z.object({ ready: z.literal(false), reply: z.string().trim().min(1) }),
  z.object({
    ready: z.literal(true),
    profile: StudentProfileSchema,
    reply: z.string().trim().optional().default(''),
  }),
])

export interface PendingDiagnostic {
  // 学生想学的章节/主题（摸底完成后用于开课）
  topic: string
  // 已经追问过的次数（达到 2 次必须产出档案）
  rounds: number
}

// 进行中的摸底会话保存在 learning_sessions.diagnostic_json，随会话删除；
// 刷新页面、重启应用或切换会话后都能接着摸底，不会把学生的回答当成新消息重判意图
const PendingDiagnosticSchema = z.object({
  topic: z.string(),
  rounds: z.number().int(),
})

export function getPendingDiagnostic(sessionId: string): PendingDiagnostic | undefined {
  const row = getDb()
    .select({ diagnosticJson: learningSessions.diagnosticJson })
    .from(learningSessions)
    .where(eq(learningSessions.id, sessionId))
    .get()
  if (!row || !row.diagnosticJson) return undefined
  try {
    return PendingDiagnosticSchema.parse(JSON.parse(row.diagnosticJson))
  } catch {
    return undefined
  }
}

export function setPendingDiagnostic(sessionId: string, value: PendingDiagnostic): void {
  getDb()
    .update(learningSessions)
    .set({ diagnosticJson: JSON.stringify(value) })
    .where(eq(learningSessions.id, sessionId))
    .run()
}

export function clearPendingDiagnostic(sessionId: string): void {
  getDb()
    .update(learningSessions)
    .set({ diagnosticJson: '' })
    .where(eq(learningSessions.id, sessionId))
    .run()
}

// 单轮摸底：强制注入 diagnostic-assessment 技能，返回追问或学情档案
export async function runDiagnosticTurn(
  topic: string,
  history: ConversationHistoryItem[],
  round: number,
  signal?: AbortSignal,
  onThinking?: (delta: string) => void
): Promise<DiagnosticTurn> {
  const config = await loadChatConfig()
  const raw = await completeText(config, buildDiagnosticMessages(topic, history, round), {
    signal,
    skills: ['diagnostic-assessment'],
    onThinking,
  })
  try {
    const parsed = DiagnosticTurnSchema.parse(JSON.parse(extractJson(raw)))
    if (!parsed.ready) {
      return { ready: false, reply: parsed.reply }
    }
    return { ready: true, profile: parsed.profile, reply: parsed.reply }
  } catch (err) {
    logger.error('Conversation', '摸底结果解析失败', err)
    throw new LessonError('PARSE_ERROR', '摸底内容解析失败，请再试一次')
  }
}
