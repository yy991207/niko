import { randomUUID } from 'node:crypto'
import { and, asc, desc, eq, inArray } from 'drizzle-orm'
import { z } from 'zod'
import { getDb } from '../database'
import {
  artifacts,
  chatMessages,
  learningSessions,
  mistakeRecords,
  sessionArtifacts,
} from '../database/schema'
import type {
  AnswerMistakeResult,
  ArtifactDetailDTO,
  ArtifactDTO,
  ChatMessageDTO,
  LearningSessionDTO,
  LearningSessionDetailDTO,
  MistakeRecordDTO,
} from '@shared/schemas/ipc'
import {
  InteractiveQuizBlockSchema,
  LessonBlockSchema,
  NarrationSchema,
  type InteractiveQuizBlock,
  type LessonBlock,
} from '@shared/schemas/lesson.schema'
import { getRuntime } from './lessonState'

const SessionStatusSchema = z.enum(['IN_PROGRESS', 'MASTERED'])

function parseBlocks(json: string): LessonBlock[] {
  try {
    return z.array(LessonBlockSchema).parse(JSON.parse(json))
  } catch {
    return []
  }
}

function parseNarration(json: string) {
  try {
    return NarrationSchema.parse(JSON.parse(json))
  } catch {
    return []
  }
}

export function listSessions(): LearningSessionDTO[] {
  const rows = getDb()
    .select()
    .from(learningSessions)
    .orderBy(desc(learningSessions.updatedAt))
    .all()
  return rows.map((row) => {
    const runtime = getRuntime(row.id)
    const accuracy =
      runtime && runtime.answeredCount > 0 ? runtime.correctCount / runtime.answeredCount : null
    return {
      id: row.id,
      subject: row.subject,
      chapter: row.chapter,
      status: SessionStatusSchema.catch('IN_PROGRESS').parse(row.status),
      artifact_id: row.artifactId,
      created_at: row.createdAt,
      updated_at: row.updatedAt,
      accuracy,
    }
  })
}

function toArtifactDTO(row: typeof artifacts.$inferSelect): ArtifactDTO {
  return {
    id: row.id,
    session_id: row.sessionId,
    title: row.title,
    block_count: parseBlocks(row.blocksJson).length,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
  }
}

// 会话关联的产物列表（按加入时间升序）；兼容仅 learning_sessions.artifact_id 绑定的旧数据
export function listSessionArtifacts(sessionId: string): ArtifactDTO[] {
  const rows = getDb()
    .select({ artifact: artifacts })
    .from(sessionArtifacts)
    .innerJoin(artifacts, eq(artifacts.id, sessionArtifacts.artifactId))
    .where(eq(sessionArtifacts.sessionId, sessionId))
    .orderBy(asc(sessionArtifacts.createdAt))
    .all()
  const list = rows.map((item) => toArtifactDTO(item.artifact))
  const row = getDb().select().from(learningSessions).where(eq(learningSessions.id, sessionId)).get()
  if (row?.artifactId && !list.some((item) => item.id === row.artifactId)) {
    const extra = getDb().select().from(artifacts).where(eq(artifacts.id, row.artifactId)).get()
    if (extra) list.push(toArtifactDTO(extra))
  }
  return list
}

// 将产物关联到会话（多对多，不改变原产物归属；幂等）
export function linkArtifactToSession(
  sessionId: string,
  artifactId: string,
  createdAt = Date.now()
): void {
  const exists = getDb()
    .select()
    .from(sessionArtifacts)
    .where(and(eq(sessionArtifacts.sessionId, sessionId), eq(sessionArtifacts.artifactId, artifactId)))
    .get()
  if (exists) return
  getDb().insert(sessionArtifacts).values({ sessionId, artifactId, createdAt }).run()
}

// 把已有产物添加到当前对话（会话无默认产物时同时设为当前产物，并写入一条产物消息）
export function attachArtifactToSession(sessionId: string, artifactId: string): void {
  const session = getDb().select().from(learningSessions).where(eq(learningSessions.id, sessionId)).get()
  if (!session) {
    throw new Error('当前对话不存在，请先打开或新建一个对话')
  }
  const artifact = getDb().select().from(artifacts).where(eq(artifacts.id, artifactId)).get()
  if (!artifact) {
    throw new Error('产物不存在或已被删除')
  }
  const already = getDb()
    .select()
    .from(sessionArtifacts)
    .where(and(eq(sessionArtifacts.sessionId, sessionId), eq(sessionArtifacts.artifactId, artifactId)))
    .get()
  const now = Date.now()
  linkArtifactToSession(sessionId, artifactId, now)
  if (!session.artifactId) {
    getDb()
      .update(learningSessions)
      .set({ artifactId, blocksJson: artifact.blocksJson, updatedAt: now })
      .where(eq(learningSessions.id, sessionId))
      .run()
  } else {
    getDb()
      .update(learningSessions)
      .set({ updatedAt: now })
      .where(eq(learningSessions.id, sessionId))
      .run()
  }
  if (!already) {
    appendChatMessage(sessionId, 'assistant', artifact.title || '已添加产物', artifactId, 'artifact')
  }
}

export function getSession(id: string): LearningSessionDetailDTO | null {
  const row = getDb().select().from(learningSessions).where(eq(learningSessions.id, id)).get()
  if (!row) return null
  const sessionArtifactList = listSessionArtifacts(id)
  // 默认产物：会话当前产物 id 有效时用它，否则取最后加入的产物
  const defaultArtifactId =
    row.artifactId && sessionArtifactList.some((item) => item.id === row.artifactId)
      ? row.artifactId
      : (sessionArtifactList[sessionArtifactList.length - 1]?.id ?? '')
  const artifact = defaultArtifactId
    ? getDb().select().from(artifacts).where(eq(artifacts.id, defaultArtifactId)).get()
    : undefined
  const blocks: LessonBlock[] = artifact ? parseBlocks(artifact.blocksJson) : parseBlocks(row.blocksJson)
  return {
    id: row.id,
    subject: row.subject,
    chapter: row.chapter,
    status: SessionStatusSchema.catch('IN_PROGRESS').parse(row.status),
    artifact_id: defaultArtifactId,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
    accuracy: null,
    blocks,
    narration: artifact ? parseNarration(artifact.narrationJson) : [],
    artifacts: sessionArtifactList,
  }
}

// 创建纯聊天会话（普通对话，不含产物）：章节列暂存首条消息用于列表展示
export function createChatSession(title: string): string {
  const id = randomUUID()
  const now = Date.now()
  getDb()
    .insert(learningSessions)
    .values({
      id,
      subject: '',
      chapter: title.slice(0, 60),
      status: 'IN_PROGRESS',
      artifactId: '',
      blocksJson: '[]',
      createdAt: now,
      updatedAt: now,
    })
    .run()
  return id
}

// 从已有产物创建新会话并绑定产物 id：复制卡片供运行时恢复，讲稿与音频仍读产物缓存
export function createSessionFromArtifact(artifactId: string): { sessionId: string } {
  const artifact = getDb().select().from(artifacts).where(eq(artifacts.id, artifactId)).get()
  if (!artifact) {
    throw new Error('产物不存在，无法开始学习')
  }
  const id = randomUUID()
  const now = Date.now()
  getDb()
    .insert(learningSessions)
    .values({
      id,
      subject: '',
      chapter: artifact.title || '继续学习',
      status: 'IN_PROGRESS',
      artifactId: artifact.id,
      blocksJson: artifact.blocksJson,
      createdAt: now,
      updatedAt: now,
    })
    .run()
  linkArtifactToSession(id, artifact.id, now)
  return { sessionId: id }
}

// 写入一条聊天消息并刷新会话最近学习时间（教学服务与普通对话共用）
export function appendChatMessage(
  sessionId: string,
  role: 'user' | 'assistant',
  content: string,
  artifactId: string | null = null,
  kind: 'text' | 'artifact' = 'text'
): void {
  if (!content.trim()) return
  const now = Date.now()
  getDb()
    .insert(chatMessages)
    .values({
      id: randomUUID(),
      sessionId,
      role,
      kind,
      content,
      artifactId,
      createdAt: now,
    })
    .run()
  getDb()
    .update(learningSessions)
    .set({ updatedAt: now })
    .where(eq(learningSessions.id, sessionId))
    .run()
}

// 删除会话只删除对话历史，产物内容保留在 artifacts 表中
export function deleteSession(id: string): void {
  getDb().delete(sessionArtifacts).where(eq(sessionArtifacts.sessionId, id)).run()
  getDb().delete(chatMessages).where(eq(chatMessages.sessionId, id)).run()
  getDb().delete(learningSessions).where(eq(learningSessions.id, id)).run()
}

// 批量删除会话（对话历史与会话记录），产物保留
export function deleteSessions(ids: string[]): void {
  if (ids.length === 0) return
  const db = getDb()
  db.delete(sessionArtifacts).where(inArray(sessionArtifacts.sessionId, ids)).run()
  db.delete(chatMessages).where(inArray(chatMessages.sessionId, ids)).run()
  db.delete(learningSessions).where(inArray(learningSessions.id, ids)).run()
}

export function listSessionMessages(sessionId: string): ChatMessageDTO[] {
  const rows = getDb()
    .select()
    .from(chatMessages)
    .where(eq(chatMessages.sessionId, sessionId))
    .orderBy(asc(chatMessages.createdAt))
    .all()
  return rows.map((row) => ({
    id: row.id,
    session_id: row.sessionId,
    role: row.role === 'assistant' ? 'assistant' : 'user',
    kind: row.kind === 'artifact' ? 'artifact' : 'text',
    content: row.content,
    artifact_id: row.artifactId ?? null,
    created_at: row.createdAt,
  }))
}

export function listArtifacts(): ArtifactDTO[] {
  const rows = getDb().select().from(artifacts).orderBy(desc(artifacts.updatedAt)).all()
  return rows.map((row) => ({
    id: row.id,
    session_id: row.sessionId,
    title: row.title,
    block_count: parseBlocks(row.blocksJson).length,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
  }))
}

export function getArtifact(id: string): ArtifactDetailDTO | null {
  const row = getDb().select().from(artifacts).where(eq(artifacts.id, id)).get()
  if (!row) return null
  const blocks = parseBlocks(row.blocksJson)
  return {
    id: row.id,
    session_id: row.sessionId,
    title: row.title,
    block_count: blocks.length,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
    blocks,
    narration: parseNarration(row.narrationJson),
    audio_ready: row.audioReady === 1,
  }
}

export function renameArtifact(id: string, title: string): void {
  getDb()
    .update(artifacts)
    .set({ title, updatedAt: Date.now() })
    .where(eq(artifacts.id, id))
    .run()
}

export function deleteArtifact(id: string): void {
  deleteArtifacts([id])
}

// 批量删除产物（同步清理会话关联，并把绑定了该产物的会话默认产物置空）
export function deleteArtifacts(ids: string[]): void {
  if (ids.length === 0) return
  const db = getDb()
  db.delete(sessionArtifacts).where(inArray(sessionArtifacts.artifactId, ids)).run()
  db.update(learningSessions)
    .set({ artifactId: '' })
    .where(inArray(learningSessions.artifactId, ids))
    .run()
  db.delete(artifacts).where(inArray(artifacts.id, ids)).run()
}

export function listMistakes(): MistakeRecordDTO[] {
  const rows = getDb()
    .select()
    .from(mistakeRecords)
    .orderBy(desc(mistakeRecords.createdAt))
    .all()
  const result: MistakeRecordDTO[] = []
  for (const row of rows) {
    try {
      const question = InteractiveQuizBlockSchema.parse(JSON.parse(row.questionJson))
      result.push({
        id: row.id,
        session_id: row.sessionId,
        chapter: row.chapter,
        question,
        wrong_key: row.wrongKey as 'A' | 'B' | 'C' | 'D',
        retry_count: row.retryCount,
        is_resolved: row.isResolved === 1,
        created_at: row.createdAt,
      })
    } catch {
      // 忽略损坏的错题记录
    }
  }
  return result
}

export function getMistakeQuiz(id: string): InteractiveQuizBlock | null {
  const row = getDb().select().from(mistakeRecords).where(eq(mistakeRecords.id, id)).get()
  if (!row) return null
  try {
    return InteractiveQuizBlockSchema.parse(JSON.parse(row.questionJson))
  } catch {
    return null
  }
}

export function answerMistake(
  id: string,
  selectedKey: 'A' | 'B' | 'C' | 'D'
): AnswerMistakeResult {
  const row = getDb().select().from(mistakeRecords).where(eq(mistakeRecords.id, id)).get()
  if (!row) {
    throw new Error('错题记录不存在')
  }
  const question = InteractiveQuizBlockSchema.parse(JSON.parse(row.questionJson))
  const correct = question.content.correct_answer === selectedKey
  const resolved = correct || row.isResolved === 1
  getDb()
    .update(mistakeRecords)
    .set({ retryCount: row.retryCount + 1, isResolved: resolved ? 1 : 0 })
    .where(eq(mistakeRecords.id, id))
    .run()
  return { correct, is_resolved: resolved, question }
}
