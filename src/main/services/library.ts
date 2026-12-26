import { randomUUID } from 'node:crypto'
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm'
import { z } from 'zod'
import { getDb } from '../database'
import {
  artifacts,
  chatMessages,
  learningSessions,
  sessionArtifacts,
} from '../database/schema'
import type {
  ArtifactDetailDTO,
  ArtifactDTO,
  ChatMessageDTO,
  LearningSessionDTO,
  LearningSessionDetailDTO,
} from '@shared/schemas/ipc'
import type { SaveQuizUiInput } from '@shared/schemas/progress.schema'
import type { LessonBlock } from '@shared/schemas/lesson.schema'
import { requireAccountId } from './auth'
import { removeArtifactAudioCache } from './audioPrebuild'
import { accuracyFromQuizState, buildSessionQuizDetail, saveQuizUi } from './sessionProgress'
import { parseBlocks, parseNarration } from './lessonJson'
import { TraceItemSchema } from '@shared/schemas/agent.schema'
import type { TraceItem } from '@shared/schemas/agent.schema'
import { deleteRuntime } from './lessonState'
import { disposeChatSession, truncateChatSession } from '../agent/chatSession'

const SessionStatusSchema = z.enum(['IN_PROGRESS', 'MASTERED'])

export function listSessions(): LearningSessionDTO[] {
  const ownerId = requireAccountId()
  const rows = getDb()
    .select()
    .from(learningSessions)
    .where(eq(learningSessions.ownerId, ownerId))
    .orderBy(desc(learningSessions.updatedAt))
    .all()
  return rows.map((row) => ({
    id: row.id,
    subject: row.subject,
    chapter: row.chapter,
    status: SessionStatusSchema.catch('IN_PROGRESS').parse(row.status),
    artifact_id: row.artifactId,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
    accuracy: accuracyFromQuizState(row.quizStateJson),
    modelId: row.modelId ?? '',
  }))
}

// 课程目录卡片只作导航，不计入“N 张卡片”的正文卡片数量
function countContentBlocks(blocks: LessonBlock[]): number {
  return blocks.filter((block) => block.type !== 'COURSE_OUTLINE').length
}

function toArtifactDTO(row: typeof artifacts.$inferSelect): ArtifactDTO {
  return {
    id: row.id,
    // 源对话被删除后 session_id 为空串，对外统一为 null
    session_id: row.sessionId || null,
    title: row.title,
    kind: row.kind === 'document' ? 'document' : 'lesson',
    format: row.format || 'lesson',
    path: row.path,
    block_count: countContentBlocks(parseBlocks(row.blocksJson)),
    created_at: row.createdAt,
    updated_at: row.updatedAt,
  }
}

// 文件名去掉路径分隔符等非法字符，避免虚拟路径出现 ../ 或空名
function safeFileName(title: string, fallback: string): string {
  const cleaned = title
    .trim()
    .replace(/[\\/:*?"<>|\r\n]+/g, '_')
    .replace(/\s+/g, ' ')
    .slice(0, 60)
  return cleaned || fallback
}

// 产物库内虚拟路径：讲义固定 lesson.json，文档用「标题.格式」
export function artifactPathFor(
  id: string,
  kind: 'lesson' | 'document',
  format: string,
  title: string
): string {
  if (kind === 'lesson') return `artifacts/${id}/lesson.json`
  return `artifacts/${id}/${safeFileName(title, 'document')}.${format || 'txt'}`
}

// 会话是否属于当前登录账户（所有按会话 id 的读写入口都要校验，防止跨账户访问）
export function isSessionOwned(sessionId: string): boolean {
  const ownerId = requireAccountId()
  const row = getDb()
    .select({ ownerId: learningSessions.ownerId })
    .from(learningSessions)
    .where(eq(learningSessions.id, sessionId))
    .get()
  return Boolean(row && row.ownerId === ownerId)
}

export function assertSessionOwned(sessionId: string): void {
  if (!isSessionOwned(sessionId)) {
    throw new Error('会话不存在或无权访问')
  }
}

// 会话关联的产物列表（按加入时间升序）；兼容仅 learning_sessions.artifact_id 绑定的旧数据
export function listSessionArtifacts(sessionId: string): ArtifactDTO[] {
  const ownerId = requireAccountId()
  const sessionRow = getDb()
    .select({ ownerId: learningSessions.ownerId, artifactId: learningSessions.artifactId })
    .from(learningSessions)
    .where(eq(learningSessions.id, sessionId))
    .get()
  if (!sessionRow || sessionRow.ownerId !== ownerId) return []
  const rows = getDb()
    .select({ artifact: artifacts })
    .from(sessionArtifacts)
    .innerJoin(artifacts, eq(artifacts.id, sessionArtifacts.artifactId))
    .where(and(eq(sessionArtifacts.sessionId, sessionId), eq(artifacts.ownerId, ownerId)))
    .orderBy(asc(sessionArtifacts.createdAt))
    .all()
  const list = rows.map((item) => toArtifactDTO(item.artifact))
  if (sessionRow.artifactId && !list.some((item) => item.id === sessionRow.artifactId)) {
    const extra = getDb()
      .select()
      .from(artifacts)
      .where(and(eq(artifacts.id, sessionRow.artifactId), eq(artifacts.ownerId, ownerId)))
      .get()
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
  const ownerId = requireAccountId()
  const artifact = getDb()
    .select({ ownerId: artifacts.ownerId })
    .from(artifacts)
    .where(eq(artifacts.id, artifactId))
    .get()
  if (!artifact || artifact.ownerId !== ownerId) {
    throw new Error('产物不存在或无权访问')
  }
  const exists = getDb()
    .select()
    .from(sessionArtifacts)
    .where(and(eq(sessionArtifacts.sessionId, sessionId), eq(sessionArtifacts.artifactId, artifactId)))
    .get()
  if (exists) return
  getDb().insert(sessionArtifacts).values({ sessionId, artifactId, createdAt }).run()
}

export function getSession(id: string): LearningSessionDetailDTO | null {
  const ownerId = requireAccountId()
  const row = getDb().select().from(learningSessions).where(eq(learningSessions.id, id)).get()
  if (!row || row.ownerId !== ownerId) return null
  const sessionArtifactList = listSessionArtifacts(id)
  // 默认产物：会话当前产物 id 有效时用它，否则取最后加入的产物
  const defaultArtifactId =
    row.artifactId && sessionArtifactList.some((item) => item.id === row.artifactId)
      ? row.artifactId
      : (sessionArtifactList[sessionArtifactList.length - 1]?.id ?? '')
  const artifact = defaultArtifactId
    ? getDb()
        .select()
        .from(artifacts)
        .where(and(eq(artifacts.id, defaultArtifactId), eq(artifacts.ownerId, ownerId)))
        .get()
    : undefined
  // 会话不保存卡片副本：按绑定的产物 id 查询产物表，产物已删除（或解绑）时查不到卡片与念白
  const blocks: LessonBlock[] = artifact ? parseBlocks(artifact.blocksJson) : []
  const quizDetail = buildSessionQuizDetail(id)
  return {
    id: row.id,
    subject: row.subject,
    chapter: row.chapter,
    status: SessionStatusSchema.catch('IN_PROGRESS').parse(row.status),
    artifact_id: defaultArtifactId,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
    accuracy: accuracyFromQuizState(row.quizStateJson),
    modelId: row.modelId ?? '',
    blocks,
    narration: artifact ? parseNarration(artifact.narrationJson) : [],
    artifacts: sessionArtifactList,
    ...quizDetail,
  }
}

// 创建纯聊天会话（普通对话，不含产物）：章节列暂存首条消息用于列表展示
export function createChatSession(title: string): string {
  const ownerId = requireAccountId()
  const id = randomUUID()
  const now = Date.now()
  getDb()
    .insert(learningSessions)
    .values({
      id,
      ownerId,
      subject: '',
      chapter: title.slice(0, 60),
      status: 'IN_PROGRESS',
      artifactId: '',
      createdAt: now,
      updatedAt: now,
    })
    .run()
  return id
}

// 从已有产物创建新会话并绑定产物 id：会话只存产物 id，卡片/念白/音频都按 id 读产物
export function createSessionFromArtifact(artifactId: string): { sessionId: string } {
  const ownerId = requireAccountId()
  const artifact = getDb()
    .select()
    .from(artifacts)
    .where(and(eq(artifacts.id, artifactId), eq(artifacts.ownerId, ownerId)))
    .get()
  if (!artifact) {
    throw new Error('产物不存在，无法开始对话')
  }
  const id = randomUUID()
  const now = Date.now()
  getDb()
    .insert(learningSessions)
    .values({
      id,
      ownerId,
      subject: '',
      chapter: artifact.title || '继续对话',
      status: 'IN_PROGRESS',
      artifactId: artifact.id,
      artifactPath: artifact.path,
      createdAt: now,
      updatedAt: now,
    })
    .run()
  linkArtifactToSession(id, artifact.id, now)
  return { sessionId: id }
}

// AI 回复的思考过程（落库在 chat_messages.trace_json / trace_ms）
export interface ChatTraceSnapshot {
  items: TraceItem[]
  duration_ms: number
}

function parseTrace(traceJson: string): TraceItem[] {
  if (!traceJson) return []
  try {
    const parsed = z.array(TraceItemSchema).safeParse(JSON.parse(traceJson))
    return parsed.success ? parsed.data : []
  } catch {
    return []
  }
}

// 写入一条聊天消息并刷新会话最近学习时间（教学服务与普通对话共用）
export function appendChatMessage(
  sessionId: string,
  role: 'user' | 'assistant',
  content: string,
  artifactId: string | null = null,
  kind: 'text' | 'artifact' = 'text',
  trace?: ChatTraceSnapshot | null,
  artifactPath = ''
): string {
  if (!content.trim()) return ''
  const now = Date.now()
  const traceItems = trace?.items ?? []
  const id = randomUUID()
  getDb()
    .insert(chatMessages)
    .values({
      id,
      sessionId,
      role,
      kind,
      content,
      artifactId,
      artifactPath,
      traceJson: traceItems.length > 0 ? JSON.stringify(traceItems) : '',
      traceMs: trace && traceItems.length > 0 ? Math.max(0, Math.round(trace.duration_ms)) : 0,
      createdAt: now,
    })
    .run()
  getDb()
    .update(learningSessions)
    .set({ updatedAt: now })
    .where(eq(learningSessions.id, sessionId))
    .run()
  return id
}

// 编辑历史用户消息后重发：校验目标消息属于当前会话且为 user，
// 再按数据库行顺序原子截断该条及其后所有消息，并重置该会话的 Pi 上下文。
// 校验失败时不删除任何消息或 Pi 会话状态。
export function truncateChatHistoryFromMessage(sessionId: string, targetMessageId: string): void {
  assertSessionOwned(sessionId)
  const db = getDb()
  const target = db.transaction((tx) => {
    const row = tx
      .select({
        id: chatMessages.id,
        role: chatMessages.role,
        content: chatMessages.content,
        createdAt: chatMessages.createdAt,
      })
      .from(chatMessages)
      .where(and(eq(chatMessages.id, targetMessageId), eq(chatMessages.sessionId, sessionId)))
      .get()
    if (!row) throw new Error('目标消息不存在或不属于当前会话')
    if (row.role !== 'user') throw new Error('只能编辑自己发送的用户消息')
    // 按 rowid 确定插入顺序：目标消息及其后（含同一毫秒写入的消息）全部删除
    tx.delete(chatMessages)
      .where(
        and(
          eq(chatMessages.sessionId, sessionId),
          sql`rowid >= (SELECT rowid FROM chat_messages WHERE id = ${targetMessageId})`
        )
      )
      .run()
    tx.update(learningSessions)
      .set({ updatedAt: Date.now() })
      .where(eq(learningSessions.id, sessionId))
      .run()
    return row
  })
  // 数据库截断完成后同步截断 Pi 会话上下文：保留目标消息之前的历史，丢弃目标及其后的全部内容，
  // 下一轮 ensureChatSession 会以截断后的上下文重建，再只追加本次修改后的新消息
  truncateChatSession(sessionId, { content: target.content, createdAt: target.createdAt })
}

// 只删除属于当前账户的会话，返回实际删除的会话 id
function deleteOwnedSessions(ids: string[]): string[] {
  if (ids.length === 0) return []
  const ownerId = requireAccountId()
  const db = getDb()
  const owned = db
    .select({ id: learningSessions.id })
    .from(learningSessions)
    .where(and(inArray(learningSessions.id, ids), eq(learningSessions.ownerId, ownerId)))
    .all()
    .map((row) => row.id)
  if (owned.length === 0) return []
  db.delete(sessionArtifacts).where(inArray(sessionArtifacts.sessionId, owned)).run()
  db.delete(chatMessages).where(inArray(chatMessages.sessionId, owned)).run()
  // 产物保留但解除源会话绑定，资料库据此显示「源对话已删除」
  db.update(artifacts).set({ sessionId: '' }).where(inArray(artifacts.sessionId, owned)).run()
  db.delete(learningSessions).where(inArray(learningSessions.id, owned)).run()
  // 一并销毁常驻 Pi 会话并清掉持久化的 Pi 会话 JSONL
  for (const sid of owned) disposeChatSession(sid)
  return owned
}

// 删除会话只删除对话历史，产物内容保留在 artifacts 表中
export function deleteSession(id: string): void {
  deleteOwnedSessions([id])
}

// 批量删除会话（对话历史与会话记录），产物保留
export function deleteSessions(ids: string[]): void {
  deleteOwnedSessions(ids)
}

export function listSessionMessages(sessionId: string): ChatMessageDTO[] {
  if (!isSessionOwned(sessionId)) return []
  const rows = getDb()
    .select()
    .from(chatMessages)
    .where(eq(chatMessages.sessionId, sessionId))
    .orderBy(asc(chatMessages.createdAt))
    .all()
  return rows.map((row) => {
    const trace = parseTrace(row.traceJson)
    return {
      id: row.id,
      session_id: row.sessionId,
      role: row.role === 'assistant' ? 'assistant' : 'user',
      kind: row.kind === 'artifact' ? 'artifact' : 'text',
      content: row.content,
      artifact_id: row.artifactId ?? null,
      artifact_path: row.artifactPath || undefined,
      created_at: row.createdAt,
      ...(trace.length > 0
        ? { trace, trace_ms: row.traceMs > 0 ? row.traceMs : undefined }
        : {}),
    }
  })
}

// 保存答题页 UI 进度（题号/队列/是否完成），供刷新后恢复
export function saveSessionQuizUi(input: SaveQuizUiInput): void {
  assertSessionOwned(input.sessionId)
  saveQuizUi(input.sessionId, {
    quiz_queue: input.quizQueue,
    quiz_index: input.quizIndex,
    quiz_finished: input.quizFinished,
  })
}

export function listArtifacts(): ArtifactDTO[] {
  const ownerId = requireAccountId()
  const rows = getDb()
    .select()
    .from(artifacts)
    .where(eq(artifacts.ownerId, ownerId))
    .orderBy(desc(artifacts.updatedAt))
    .all()
  return rows.map((row) => toArtifactDTO(row))
}

export function getArtifact(id: string): ArtifactDetailDTO | null {
  const ownerId = requireAccountId()
  const row = getDb()
    .select()
    .from(artifacts)
    .where(and(eq(artifacts.id, id), eq(artifacts.ownerId, ownerId)))
    .get()
  if (!row) return null
  return toArtifactDetailDTO(row)
}

// 产物详情 DTO：讲义带卡片与讲稿，文档带正文
function toArtifactDetailDTO(row: typeof artifacts.$inferSelect): ArtifactDetailDTO {
  const blocks = parseBlocks(row.blocksJson)
  return {
    id: row.id,
    session_id: row.sessionId || null,
    title: row.title,
    kind: row.kind === 'document' ? 'document' : 'lesson',
    format: row.format || 'lesson',
    path: row.path,
    block_count: countContentBlocks(blocks),
    created_at: row.createdAt,
    updated_at: row.updatedAt,
    blocks,
    narration: parseNarration(row.narrationJson),
    audio_ready: row.audioReady === 1,
    content: row.content,
  }
}

// 按库内虚拟路径读取产物内容（打开文件统一走路径）
export function getArtifactByPath(path: string): ArtifactDetailDTO | null {
  const ownerId = requireAccountId()
  if (!path) return null
  const row = getDb()
    .select()
    .from(artifacts)
    .where(and(eq(artifacts.path, path), eq(artifacts.ownerId, ownerId)))
    .get()
  if (!row) return null
  return toArtifactDetailDTO(row)
}

// Agent 工具生成文档产物：正文存 SQLite，绑定当前会话并写入一条产物卡片消息
export function createDocumentArtifact(input: {
  sessionId: string
  name: string
  format: string
  content: string
}): { id: string; path: string; title: string } {
  const ownerId = requireAccountId()
  const sessionId = input.sessionId
  assertSessionOwned(sessionId)
  const format = input.format === 'html' ? 'html' : 'md'
  const title = input.name.trim().slice(0, 100) || '未命名文档'
  const content = input.content
  if (!content.trim()) {
    throw new Error('文档内容不能为空')
  }
  const id = randomUUID()
  const now = Date.now()
  const path = artifactPathFor(id, 'document', format, title)
  getDb()
    .insert(artifacts)
    .values({
      id,
      ownerId,
      sessionId,
      title,
      kind: 'document',
      format,
      path,
      content,
      blocksJson: '[]',
      narrationJson: '[]',
      createdAt: now,
      updatedAt: now,
    })
    .run()
  linkArtifactToSession(sessionId, id, now)
  appendChatMessage(sessionId, 'assistant', title, id, 'artifact', null, path)
  return { id, path, title }
}

export function renameArtifact(id: string, title: string): void {
  const ownerId = requireAccountId()
  getDb()
    .update(artifacts)
    .set({ title, updatedAt: Date.now() })
    .where(and(eq(artifacts.id, id), eq(artifacts.ownerId, ownerId)))
    .run()
}

export function deleteArtifact(id: string): void {
  deleteArtifacts([id])
}

// 批量删除产物（同步清理会话关联与本地音频缓存，并把绑定了该产物的会话默认产物置空）
export function deleteArtifacts(ids: string[]): void {
  if (ids.length === 0) return
  const ownerId = requireAccountId()
  const db = getDb()
  const owned = db
    .select({ id: artifacts.id })
    .from(artifacts)
    .where(and(inArray(artifacts.id, ids), eq(artifacts.ownerId, ownerId)))
    .all()
    .map((row) => row.id)
  if (owned.length === 0) return
  // 绑定这些产物作为默认产物的会话：删除产物后清空默认产物 id 与内存运行时，会话再查询时按 id 查不到产物
  const boundSessions = db
    .select({ id: learningSessions.id })
    .from(learningSessions)
    .where(inArray(learningSessions.artifactId, owned))
    .all()
  db.delete(sessionArtifacts).where(inArray(sessionArtifacts.artifactId, owned)).run()
  db.update(learningSessions)
    .set({ artifactId: '', artifactPath: '', updatedAt: Date.now() })
    .where(inArray(learningSessions.artifactId, owned))
    .run()
  for (const session of boundSessions) {
    deleteRuntime(session.id)
  }
  db.delete(artifacts).where(inArray(artifacts.id, owned)).run()
  for (const artifactId of owned) {
    removeArtifactAudioCache(artifactId)
  }
}

