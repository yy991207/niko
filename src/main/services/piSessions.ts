import { eq, inArray } from 'drizzle-orm'
import { getDb } from '../database'
import { piSessions } from '../database/schema'

// Pi 会话持久化：Pi 的 SessionManager 只读写 JSONL 文件，这里把会话全文存进 SQLite。
// 每次回复结束同步一次；恢复会话时再把库里的内容写回运行时文件交给 SessionManager.open()。
export function getPiSessionContent(sessionId: string): string {
  return getDb().select().from(piSessions).where(eq(piSessions.sessionId, sessionId)).get()?.content ?? ''
}

export function savePiSessionContent(sessionId: string, content: string): void {
  const db = getDb()
  const existing = db.select().from(piSessions).where(eq(piSessions.sessionId, sessionId)).get()
  if (existing) {
    db.update(piSessions)
      .set({ content, updatedAt: Date.now() })
      .where(eq(piSessions.sessionId, sessionId))
      .run()
    return
  }
  db.insert(piSessions).values({ sessionId, content, updatedAt: Date.now() }).run()
}

export function deletePiSessions(sessionIds: string[]): void {
  if (sessionIds.length === 0) return
  getDb().delete(piSessions).where(inArray(piSessions.sessionId, sessionIds)).run()
}
