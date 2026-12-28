// 会话最近一次 AI 回复的运行状态（ing / success / error），保存在 learning_sessions.reply_state，
// 供左侧会话列表在未悬停时展示；运行中状态由 WebSocket 实时广播，不依赖数据库轮询。
import { eq } from 'drizzle-orm'
import { getDb } from '../database'
import { learningSessions } from '../database/schema'
import { broadcastSessionRunState } from '../agent/sessionRunState'

export type SessionRunState = 'idle' | 'ing' | 'success' | 'error'

// 更新会话运行状态并广播给页面（含当前会话与后台会话）
export function setSessionRunState(sessionId: string, state: SessionRunState): void {
  getDb()
    .update(learningSessions)
    .set({ replyState: state })
    .where(eq(learningSessions.id, sessionId))
    .run()
  broadcastSessionRunState(sessionId, state)
}

// 查询会话运行状态（未记录时为 idle）
export function getSessionRunState(sessionId: string): SessionRunState {
  const row = getDb()
    .select({ state: learningSessions.replyState })
    .from(learningSessions)
    .where(eq(learningSessions.id, sessionId))
    .get()
  return (row?.state as SessionRunState | undefined) ?? 'idle'
}
