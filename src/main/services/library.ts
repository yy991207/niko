import { randomUUID } from 'node:crypto'
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm'
import { z } from 'zod'
import { getDb } from '../database'
import {
  artifactFolders,
  artifacts,
  chatImages,
  chatMessages,
  learningSessions,
  sessionArtifacts,
} from '../database/schema'
import type {
  ArtifactDetailDTO,
  ArtifactDTO,
  ArtifactFolderDTO,
  ChatImageMeta,
  ChatMessageDTO,
  LearningSessionDTO,
  LearningSessionDetailDTO,
} from '@shared/schemas/ipc'
import type { ChatImage } from '@shared/schemas/event.schema'
import { requireAccountId } from './auth'
import { ChatTimelineItemSchema, TraceItemSchema } from '@shared/schemas/agent.schema'
import type { ChatTimelineItem, TraceItem } from '@shared/schemas/agent.schema'
import { disposeChatSession, truncateChatSession } from '../agent/chatSession'
import { abortSessionControllers } from '../agent/sessionAbort'
import { setSessionRunState } from './sessionRunState'
import { getNewSessionModelDefaults } from './models'
import { isWorkspaceOwned } from './workspaces'

const SessionStatusSchema = z.enum(['IN_PROGRESS', 'MASTERED'])

export function listSessions(): LearningSessionDTO[] {
  const ownerId = requireAccountId()
  const rows = getDb()
    .select()
    .from(learningSessions)
    .where(eq(learningSessions.ownerId, ownerId))
    // 置顶会话排最前（按置顶时间倒序），其余按最近活动倒序
    .orderBy(
      desc(sql`${learningSessions.pinnedAt} > 0`),
      desc(learningSessions.pinnedAt),
      desc(learningSessions.updatedAt)
    )
    .all()
  return rows.map((row) => ({
    id: row.id,
    subject: row.subject,
    chapter: row.chapter,
    status: SessionStatusSchema.catch('IN_PROGRESS').parse(row.status),
    artifact_id: row.artifactId,
    workspace_id: row.workspaceId ?? '',
    created_at: row.createdAt,
    updated_at: row.updatedAt,
    accuracy: null,
    modelId: row.modelId ?? '',
    replyState: (['idle', 'ing', 'success', 'error'].includes(row.replyState)
      ? row.replyState
      : 'idle') as LearningSessionDTO['replyState'],
    parent_session_id: row.parentSessionId ?? '',
    branch_from_message_id: row.branchFromMessageId ?? '',
    pinned_at: row.pinnedAt ?? 0,
    unread_at: row.unreadAt ?? 0,
  }))
}

// 解析产物旧卡片 JSON（仅用于计算卡片数量，兼容旧数据）
function parseBlocksLoose(blocksJson: string): { type?: string }[] {
  if (!blocksJson) return []
  try {
    const parsed: unknown = JSON.parse(blocksJson)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((item): item is { type?: string } => !!item && typeof item === 'object')
  } catch {
    return []
  }
}

// 课程目录卡片只作导航，不计入“N 张卡片”的正文卡片数量
function countContentBlocks(blocks: { type?: string }[]): number {
  return blocks.filter((block) => block.type !== 'COURSE_OUTLINE').length
}

// 仅依赖元数据列，分页查询可不读 content
const ARTIFACT_META_COLUMNS = {
  id: artifacts.id,
  sessionId: artifacts.sessionId,
  title: artifacts.title,
  kind: artifacts.kind,
  format: artifacts.format,
  path: artifacts.path,
  folderId: artifacts.folderId,
  blocksJson: artifacts.blocksJson,
  pinnedAt: artifacts.pinnedAt,
  createdAt: artifacts.createdAt,
  updatedAt: artifacts.updatedAt,
}
type ArtifactMetaRow = {
  [K in keyof typeof ARTIFACT_META_COLUMNS]: typeof artifacts.$inferSelect[K]
}

function toArtifactDTO(row: ArtifactMetaRow): ArtifactDTO {
  return {
    id: row.id,
    // 源对话被删除后 session_id 为空串，对外统一为 null
    session_id: row.sessionId || null,
    title: row.title,
    kind: row.kind === 'document' ? 'document' : 'lesson',
    format: row.format || 'lesson',
    path: row.path,
    block_count: countContentBlocks(parseBlocksLoose(row.blocksJson)),
    folder_id: row.folderId,
    pinned_at: row.pinnedAt,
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
  return {
    id: row.id,
    subject: row.subject,
    chapter: row.chapter,
    status: SessionStatusSchema.catch('IN_PROGRESS').parse(row.status),
    artifact_id: defaultArtifactId,
    workspace_id: row.workspaceId ?? '',
    created_at: row.createdAt,
    updated_at: row.updatedAt,
    accuracy: null,
    modelId: row.modelId ?? '',
    replyState: (['idle', 'ing', 'success', 'error'].includes(row.replyState)
      ? row.replyState
      : 'idle') as LearningSessionDTO['replyState'],
    parent_session_id: row.parentSessionId ?? '',
    branch_from_message_id: row.branchFromMessageId ?? '',
    pinned_at: row.pinnedAt ?? 0,
    unread_at: row.unreadAt ?? 0,
    artifacts: sessionArtifactList,
  }
}

// 创建纯聊天会话（普通对话，不含产物）：章节列暂存首条消息用于列表展示
export function createChatSession(title: string, workspaceId = ''): string {
  const ownerId = requireAccountId()
  const id = randomUUID()
  // 只接受当前账户下真实存在的 workspace，非法 id 按「不在项目中工作」处理
  const validWorkspaceId = isWorkspaceOwned(workspaceId) ? workspaceId : ''
  const now = Date.now()
  // 开关打开时把当前全局模型与思考等级复制进新会话；开关关闭时为空，会话跟随全局
  const modelDefaults = getNewSessionModelDefaults()
  getDb()
    .insert(learningSessions)
    .values({
      id,
      ownerId,
      subject: '',
      chapter: title.slice(0, 60),
      workspaceId: validWorkspaceId,
      status: 'IN_PROGRESS',
      artifactId: '',
      modelId: modelDefaults.entryId,
      modelName: modelDefaults.modelName,
      thinkingLevel: modelDefaults.thinkingLevel,
      createdAt: now,
      updatedAt: now,
    })
    .run()
  return id
}

// 会话分支：以源会话的一条消息为界（该条及之前），复制消息、图片与产物绑定到新会话，
// 继承工作空间与模型/思考等级配置；产物只共享绑定不复制内容。返回新会话 id 与 Pi 上下文截断目标。
export function createBranchSession(
  sourceSessionId: string,
  messageId: string
): { sessionId: string; targetUser: { content: string; createdAt: number } | null } {
  assertSessionOwned(sourceSessionId)
  const db = getDb()
  return db.transaction((tx) => {
    const source = tx
      .select()
      .from(learningSessions)
      .where(eq(learningSessions.id, sourceSessionId))
      .get()
    if (!source) throw new Error('会话不存在或无权访问')
    const target = tx
      .select({
        id: chatMessages.id,
        role: chatMessages.role,
        content: chatMessages.content,
        createdAt: chatMessages.createdAt,
      })
      .from(chatMessages)
      .where(and(eq(chatMessages.id, messageId), eq(chatMessages.sessionId, sourceSessionId)))
      .get()
    if (!target) throw new Error('目标消息不存在或不属于当前会话')
    // 分叉点对应的用户消息（用于截断 Pi 上下文）：用户消息用自身，助手消息取它之前最近一条用户消息
    let targetUser: { content: string; createdAt: number } | null = null
    if (target.role === 'user') {
      targetUser = { content: target.content, createdAt: target.createdAt }
    } else {
      const userRow = tx
        .select({ content: chatMessages.content, createdAt: chatMessages.createdAt })
        .from(chatMessages)
        .where(
          and(
            eq(chatMessages.sessionId, sourceSessionId),
            eq(chatMessages.role, 'user'),
            sql`rowid < (SELECT rowid FROM chat_messages WHERE id = ${messageId})`
          )
        )
        .orderBy(desc(sql`rowid`))
        .get()
      if (userRow) targetUser = { content: userRow.content, createdAt: userRow.createdAt }
    }
    const newSessionId = randomUUID()
    const now = Date.now()
    // 新会话标题：旧标题加「（分支）」后缀，限制与标题列一致的 60 字
    const branchTitle = `${source.chapter}（分支）`.slice(0, 60)
    tx.insert(learningSessions)
      .values({
        id: newSessionId,
        ownerId: source.ownerId,
        subject: source.subject,
        chapter: branchTitle,
        status: 'IN_PROGRESS',
        artifactId: source.artifactId ?? '',
        workspaceId: source.workspaceId ?? '',
        artifactPath: source.artifactPath ?? '',
        modelId: source.modelId ?? '',
        modelName: source.modelName ?? '',
        thinkingLevel: source.thinkingLevel ?? '',
        parentSessionId: sourceSessionId,
        branchFromMessageId: messageId,
        replyState: 'idle',
        createdAt: now,
        updatedAt: now,
      })
      .run()
    // 复制该条及之前的消息（保留原 created_at，供时间线与后续 Pi 截断匹配）
    const sourceMessages = tx
      .select()
      .from(chatMessages)
      .where(
        and(
          eq(chatMessages.sessionId, sourceSessionId),
          sql`rowid <= (SELECT rowid FROM chat_messages WHERE id = ${messageId})`
        )
      )
      .orderBy(sql`rowid`)
      .all()
    const idMap = new Map<string, string>()
    for (const row of sourceMessages) {
      const newId = randomUUID()
      idMap.set(row.id, newId)
      tx.insert(chatMessages)
        .values({ ...row, id: newId, sessionId: newSessionId })
        .run()
    }
    // 复制被复制消息的图片原图（属于消息内容，避免删父会话后新会话图片失效）
    const sourceImages = tx
      .select()
      .from(chatImages)
      .where(eq(chatImages.sessionId, sourceSessionId))
      .all()
    for (const img of sourceImages) {
      const newMessageId = idMap.get(img.messageId)
      if (!newMessageId) continue
      tx.insert(chatImages)
        .values({ ...img, id: randomUUID(), sessionId: newSessionId, messageId: newMessageId })
        .run()
    }
    // 共享产物：只复制会话与产物的绑定，不复制 artifacts 表内容
    const bindings = tx
      .select()
      .from(sessionArtifacts)
      .where(eq(sessionArtifacts.sessionId, sourceSessionId))
      .all()
    for (const binding of bindings) {
      tx.insert(sessionArtifacts)
        .values({
          sessionId: newSessionId,
          artifactId: binding.artifactId,
          createdAt: binding.createdAt,
        })
        .run()
    }
    return { sessionId: newSessionId, targetUser }
  })
}

// 会话置顶/取消置顶：只改 pinned_at，不动 updated_at（不改变未置顶区的时间排序）
export function setSessionPinned(id: string, pinned: boolean): void {
  const ownerId = requireAccountId()
  getDb()
    .update(learningSessions)
    .set({ pinnedAt: pinned ? Date.now() : 0 })
    .where(and(eq(learningSessions.id, id), eq(learningSessions.ownerId, ownerId)))
    .run()
}

// 回复处理结束后标记会话未读（侧栏显示未读小点，重启后仍保留）
export function markSessionUnread(sessionId: string): void {
  const ownerId = requireAccountId()
  getDb()
    .update(learningSessions)
    .set({ unreadAt: Date.now() })
    .where(and(eq(learningSessions.id, sessionId), eq(learningSessions.ownerId, ownerId)))
    .run()
}

// 打开会话后清未读（未读小点消失）
export function markSessionRead(sessionId: string): void {
  const ownerId = requireAccountId()
  getDb()
    .update(learningSessions)
    .set({ unreadAt: 0 })
    .where(and(eq(learningSessions.id, sessionId), eq(learningSessions.ownerId, ownerId)))
    .run()
}

// 产物置顶/取消置顶：只改 pinned_at，不动 updated_at
export function setArtifactPinned(id: string, pinned: boolean): void {
  const ownerId = requireAccountId()
  getDb()
    .update(artifacts)
    .set({ pinnedAt: pinned ? Date.now() : 0 })
    .where(and(eq(artifacts.id, id), eq(artifacts.ownerId, ownerId)))
    .run()
}

// 重命名会话：只更新标题（chapter 列），不改 updatedAt，避免侧栏排序位置变化
export function renameChatSession(id: string, title: string): void {
  const ownerId = requireAccountId()
  const next = title.trim().slice(0, 60)
  if (!next) return
  getDb()
    .update(learningSessions)
    .set({ chapter: next })
    .where(and(eq(learningSessions.id, id), eq(learningSessions.ownerId, ownerId)))
    .run()
}

// 助手回复时间线快照（正文文本段与思考/工具项按发生顺序交错）
export interface ChatTimelineSnapshot {
  items: ChatTimelineItem[]
  duration_ms: number
}

function parseTimeline(timelineJson: string): ChatTimelineItem[] {
  if (!timelineJson) return []
  try {
    const parsed = z.array(ChatTimelineItemSchema).safeParse(JSON.parse(timelineJson))
    return parsed.success ? parsed.data : []
  } catch {
    return []
  }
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

const ChatImageMetaSchema = z.object({ id: z.string(), name: z.string() })

function parseImages(imagesJson: string): ChatImageMeta[] {
  if (!imagesJson) return []
  try {
    const parsed = z.array(ChatImageMetaSchema).safeParse(JSON.parse(imagesJson))
    return parsed.success ? parsed.data : []
  } catch {
    return []
  }
}

// 随用户消息一起保存图片原图：原图写入 chat_images，并把 { id, name } 追加到该消息的 images_json
// 主进程落库用户消息后调用，消息不存在或不是用户消息时静默跳过
export function saveMessageImages(messageId: string, images: ChatImage[]): void {
  const row = getDb()
    .select({ sessionId: chatMessages.sessionId, role: chatMessages.role })
    .from(chatMessages)
    .where(eq(chatMessages.id, messageId))
    .get()
  if (!row || row.role !== 'user') return
  const db = getDb()
  db.transaction((tx) => {
    const msg = tx
      .select({ imagesJson: chatMessages.imagesJson })
      .from(chatMessages)
      .where(eq(chatMessages.id, messageId))
      .get()
    const metas: ChatImageMeta[] = images.map((image, index) => {
      const id = randomUUID()
      const name = `图片 ${index + 1}`
      tx.insert(chatImages)
        .values({
          id,
          sessionId: row.sessionId,
          messageId,
          name,
          dataUrl: `data:${image.mimeType};base64,${image.data}`,
          createdAt: Date.now(),
        })
        .run()
      return { id, name }
    })
    const merged = [...parseImages(msg?.imagesJson ?? ''), ...metas]
    tx.update(chatMessages)
      .set({ imagesJson: JSON.stringify(merged) })
      .where(eq(chatMessages.id, messageId))
      .run()
  })
}

// 按图片 id 读取原图（需校验所属会话归属当前账户）
export function getChatImage(imageId: string): string | null {
  const row = getDb()
    .select({ sessionId: chatImages.sessionId, dataUrl: chatImages.dataUrl })
    .from(chatImages)
    .where(eq(chatImages.id, imageId))
    .get()
  if (!row || !isSessionOwned(row.sessionId)) return null
  return row.dataUrl
}

// 助手回复性能统计：首字延迟、输出 token 数、生成耗时（均由 Pi 回复事件测得）
export interface ChatReplyMetrics {
  ttftMs?: number
  outputTokens?: number
  durationMs?: number
  // 回复所用模型的显示名称，随助手消息一起落库
  modelName?: string
  // 回复所用思考等级，随助手消息一起落库
  thinkingLevel?: string
}

// 写入一条聊天消息并刷新会话最近学习时间（正文为空但有思考过程时也落库）
export function appendChatMessage(
  sessionId: string,
  role: 'user' | 'assistant',
  content: string,
  artifactId: string | null = null,
  kind: 'text' | 'artifact' | 'compact' = 'text',
  timeline?: ChatTimelineSnapshot | null,
  artifactPath = '',
  metrics?: ChatReplyMetrics
): string {
  const timelineItems = timeline?.items ?? []
  if (!content.trim() && timelineItems.length === 0) return ''
  // 兼容旧字段 trace_json：从时间线中过滤出思考/工具项，供旧版本与导出逻辑继续读取
  const traceItems = timelineItems.filter((item): item is TraceItem => item.kind !== 'text')
  const now = Date.now()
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
      timelineJson: timelineItems.length > 0 ? JSON.stringify(timelineItems) : '',
      traceMs: timeline && timelineItems.length > 0 ? Math.max(0, Math.round(timeline.duration_ms)) : 0,
      ttftMs: metrics?.ttftMs ? Math.max(0, Math.round(metrics.ttftMs)) : 0,
      outputTokens: metrics?.outputTokens ? Math.max(0, Math.round(metrics.outputTokens)) : 0,
      durationMs: metrics?.durationMs ? Math.max(0, Math.round(metrics.durationMs)) : 0,
      modelName: metrics?.modelName ?? '',
      thinkingLevel: metrics?.thinkingLevel ?? '',
      imagesJson: '[]',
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
    // 同步删除目标消息及其后用户消息的图片原图
    tx.delete(chatImages)
      .where(
        and(
          eq(chatImages.sessionId, sessionId),
          sql`chat_images.message_id IN (SELECT id FROM chat_messages WHERE session_id = ${sessionId} AND rowid >= (SELECT rowid FROM chat_messages WHERE id = ${targetMessageId}))`
        )
      )
      .run()
    return row
  })
  // 数据库截断完成后同步截断 Pi 会话上下文：保留目标消息之前的历史，丢弃目标及其后的全部内容，
  // 下一轮 ensureChatSession 会以截断后的上下文重建，再只追加本次修改后的新消息
  truncateChatSession(sessionId, { content: target.content, createdAt: target.createdAt })
}

// 重新生成/重试 AI 回复：校验目标消息属于当前会话且为 assistant，
// 按数据库行顺序删除该条及其后所有消息，并用该 assistant 之前最近一条用户消息作为 Pi 上下文截断点
// （Pi 会话只保留该用户消息之前的历史，随后重发该用户文本时不会重复）。
// 返回被重试的用户消息文本，供调用方作为新的 prompt。校验失败时不删除任何数据。
export function truncateChatHistoryFromAssistantMessage(
  sessionId: string,
  targetMessageId: string
): string {
  assertSessionOwned(sessionId)
  const db = getDb()
  const result = db.transaction((tx) => {
    const row = tx
      .select({ id: chatMessages.id, role: chatMessages.role })
      .from(chatMessages)
      .where(and(eq(chatMessages.id, targetMessageId), eq(chatMessages.sessionId, sessionId)))
      .get()
    if (!row) throw new Error('目标消息不存在或不属于当前会话')
    if (row.role !== 'assistant') throw new Error('只能重新生成 AI 回复')
    // 找到目标 assistant 之前最近的一条用户消息，作为重发文本与 Pi 上下文截断点
    const userRow = tx
      .select({ content: chatMessages.content, createdAt: chatMessages.createdAt })
      .from(chatMessages)
      .where(
        and(
          eq(chatMessages.sessionId, sessionId),
          eq(chatMessages.role, 'user'),
          sql`rowid < (SELECT rowid FROM chat_messages WHERE id = ${targetMessageId})`
        )
      )
      .orderBy(desc(sql`rowid`))
      .get()
    if (!userRow) throw new Error('未找到可重新生成的用户消息')
    // 按 rowid 删除目标 assistant 及其后（含同一毫秒写入的消息）的全部消息
    tx.delete(chatMessages)
      .where(
        and(
          eq(chatMessages.sessionId, sessionId),
          sql`rowid >= (SELECT rowid FROM chat_messages WHERE id = ${targetMessageId})`
        )
      )
      .run()
    // 同步删除目标 assistant 及其后用户消息的图片原图
    tx.delete(chatImages)
      .where(
        and(
          eq(chatImages.sessionId, sessionId),
          sql`chat_images.message_id IN (SELECT id FROM chat_messages WHERE session_id = ${sessionId} AND rowid >= (SELECT rowid FROM chat_messages WHERE id = ${targetMessageId}))`
        )
      )
      .run()
    tx.update(learningSessions)
      .set({ updatedAt: Date.now() })
      .where(eq(learningSessions.id, sessionId))
      .run()
    return userRow
  })
  // Pi 会话截断语义为「保留目标用户消息之前的历史，丢弃目标及其后内容」，
  // 因此传入该用户消息即得到「不含该用户消息」的上下文，随后重发不会重复
  truncateChatSession(sessionId, { content: result.content, createdAt: result.createdAt })
  return result.content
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
  db.delete(chatImages).where(inArray(chatImages.sessionId, owned)).run()
  db.delete(chatMessages).where(inArray(chatMessages.sessionId, owned)).run()
  // 产物保留但解除源会话绑定，资料库据此显示「源对话已删除」
  db.update(artifacts).set({ sessionId: '' }).where(inArray(artifacts.sessionId, owned)).run()
  db.delete(learningSessions).where(inArray(learningSessions.id, owned)).run()
  // 一并销毁常驻 Pi 会话并清掉持久化的 Pi 会话 JSONL
  // 先中止运行中请求，避免删除后旧回复继续落库并广播 session:updated / chat:trace 抢占当前页面
  for (const sid of owned) {
    abortSessionControllers(sid)
    setSessionRunState(sid, 'idle')
    disposeChatSession(sid)
  }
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
    .orderBy(asc(chatMessages.createdAt), sql`rowid`)
    .all()
  return rows.map((row) => {
    const trace = parseTrace(row.traceJson)
    const timeline = parseTimeline(row.timelineJson)
    const images = parseImages(row.imagesJson)
    return {
      id: row.id,
      session_id: row.sessionId,
      role: row.role === 'assistant' ? 'assistant' : 'user',
      kind: row.kind === 'artifact' || row.kind === 'compact' ? row.kind : 'text',
      content: row.content,
      artifact_id: row.artifactId ?? null,
      artifact_path: row.artifactPath || undefined,
      created_at: row.createdAt,
      ...(trace.length > 0
        ? { trace, trace_ms: row.traceMs > 0 ? row.traceMs : undefined }
        : {}),
      ...(timeline.length > 0 ? { timeline } : {}),
      ...(row.ttftMs > 0 ? { ttft_ms: row.ttftMs } : {}),
      ...(row.outputTokens > 0 ? { output_tokens: row.outputTokens } : {}),
      ...(row.durationMs > 0 ? { duration_ms: row.durationMs } : {}),
      ...(row.modelName ? { model_name: row.modelName } : {}),
      ...(row.thinkingLevel ? { thinking_level: row.thinkingLevel } : {}),
      ...(images.length > 0 ? { images } : {}),
    }
  })
}

export function listArtifacts(): ArtifactDTO[] {
  const ownerId = requireAccountId()
  const rows = getDb()
    .select()
    .from(artifacts)
    .where(eq(artifacts.ownerId, ownerId))
    // 置顶产物排最前（按置顶时间倒序），其余按最近更新倒序
    .orderBy(
      desc(sql`${artifacts.pinnedAt} > 0`),
      desc(artifacts.pinnedAt),
      desc(artifacts.updatedAt)
    )
    .all()
  return rows.map((row) => toArtifactDTO(row))
}

// 资料库产物分页列表（纯查询，显式列选择不读 content），供 read_artifact 工具列目录
export function listArtifactsPage(input: {
  page: number
  pageSize: number
}): { total: number; page: number; page_size: number; items: ArtifactDTO[] } {
  const ownerId = requireAccountId()
  const db = getDb()
  const totalRow = db
    .select({ count: sql<number>`count(*)` })
    .from(artifacts)
    .where(eq(artifacts.ownerId, ownerId))
    .get()
  const total = Number(totalRow?.count ?? 0)
  const rows = db
    .select(ARTIFACT_META_COLUMNS)
    .from(artifacts)
    .where(eq(artifacts.ownerId, ownerId))
    // 置顶产物排最前（按置顶时间倒序），其余按最近更新倒序
    .orderBy(
      desc(sql`${artifacts.pinnedAt} > 0`),
      desc(artifacts.pinnedAt),
      desc(artifacts.updatedAt)
    )
    .limit(input.pageSize)
    .offset((input.page - 1) * input.pageSize)
    .all()
  return {
    total,
    page: input.page,
    page_size: input.pageSize,
    items: rows.map(toArtifactDTO),
  }
}

// 按 id 或库内虚拟路径分段读取单个产物正文（纯查询，按账户隔离），供 read_artifact 工具按 offset/limit 读取
export function getArtifactContentSlice(input: {
  id?: string
  path?: string
  offset: number
  limit: number
}): {
  id: string
  session_id: string | null
  title: string
  kind: 'lesson' | 'document'
  format: string
  path: string
  block_count: number
  created_at: number
  updated_at: number
  total_chars: number
  offset: number
  limit: number
  content: string
  truncated: boolean
  next_offset: number | null
} | null {
  const ownerId = requireAccountId()
  const condition = input.id
    ? and(eq(artifacts.id, input.id), eq(artifacts.ownerId, ownerId))
    : input.path
      ? and(eq(artifacts.path, input.path), eq(artifacts.ownerId, ownerId))
      : null
  if (!condition) return null
  const row = getDb().select().from(artifacts).where(condition).get()
  if (!row) return null
  const dto = toArtifactDTO(row)
  const content = row.content.slice(input.offset, input.offset + input.limit)
  const next = input.offset + input.limit
  const truncated = next < row.content.length
  return {
    ...dto,
    total_chars: row.content.length,
    offset: input.offset,
    limit: input.limit,
    content,
    truncated,
    next_offset: truncated ? next : null,
  }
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

// 产物详情 DTO：正文 + 音频就绪标记
function toArtifactDetailDTO(row: typeof artifacts.$inferSelect): ArtifactDetailDTO {
  return {
    id: row.id,
    session_id: row.sessionId || null,
    title: row.title,
    kind: row.kind === 'document' ? 'document' : 'lesson',
    format: row.format || 'lesson',
    path: row.path,
    block_count: countContentBlocks(parseBlocksLoose(row.blocksJson)),
    folder_id: row.folderId,
    pinned_at: row.pinnedAt,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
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

// 批量删除产物（同步清理会话关联，并把绑定了该产物的会话默认产物置空）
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
  db.delete(sessionArtifacts).where(inArray(sessionArtifacts.artifactId, owned)).run()
  db.update(learningSessions)
    .set({ artifactId: '', artifactPath: '', updatedAt: Date.now() })
    .where(inArray(learningSessions.artifactId, owned))
    .run()
  db.delete(artifacts).where(inArray(artifacts.id, owned)).run()
}


// =========== 资料库自定义文件夹（按账户隔离，支持最多 5 层嵌套） ===========

export const ARTIFACT_FOLDER_MAX_DEPTH = 5

function toArtifactFolderDTO(row: typeof artifactFolders.$inferSelect): ArtifactFolderDTO {
  return {
    id: row.id,
    name: row.name,
    parent_id: row.parentId,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
  }
}

export function listArtifactFolders(): ArtifactFolderDTO[] {
  const ownerId = requireAccountId()
  return getDb()
    .select()
    .from(artifactFolders)
    .where(eq(artifactFolders.ownerId, ownerId))
    .orderBy(asc(artifactFolders.createdAt))
    .all()
    .map(toArtifactFolderDTO)
}

// 文件夹名去空格后校验非空、长度 1~30，且同一父级下不能重名（重命名时排除自身）
function normalizeFolderName(name: string, ownerId: string, parentId: string, excludeId = ''): string {
  const trimmed = name.trim()
  if (!trimmed) throw new Error('文件夹名称不能为空')
  if (trimmed.length > 30) throw new Error('文件夹名称不能超过 30 个字')
  const duplicated = getDb()
    .select({ id: artifactFolders.id })
    .from(artifactFolders)
    .where(
      and(
        eq(artifactFolders.ownerId, ownerId),
        eq(artifactFolders.name, trimmed),
        eq(artifactFolders.parentId, parentId)
      )
    )
    .all()
    .some((row) => row.id !== excludeId)
  if (duplicated) throw new Error('同级目录下已存在同名文件夹')
  return trimmed
}

// 读取当前账户下的文件夹行，不存在时抛出可读错误
function getOwnedFolder(id: string, ownerId: string): typeof artifactFolders.$inferSelect {
  const row = getDb()
    .select()
    .from(artifactFolders)
    .where(and(eq(artifactFolders.id, id), eq(artifactFolders.ownerId, ownerId)))
    .get()
  if (!row) throw new Error('文件夹不存在或无权访问')
  return row
}

// 计算文件夹层级（顶层为 1），遇到异常环时直接判为超限
function folderLevel(id: string, ownerId: string): number {
  const rows = getDb()
    .select({ id: artifactFolders.id, parentId: artifactFolders.parentId })
    .from(artifactFolders)
    .where(eq(artifactFolders.ownerId, ownerId))
    .all()
  const byId = new Map(rows.map((row) => [row.id, row.parentId]))
  let level = 0
  let current = id
  const seen = new Set<string>()
  while (current) {
    if (seen.has(current)) throw new Error('文件夹层级异常')
    seen.add(current)
    if (!byId.has(current)) throw new Error('父文件夹不存在或无权访问')
    level += 1
    if (level > ARTIFACT_FOLDER_MAX_DEPTH) break
    current = byId.get(current) ?? ''
  }
  return level
}

export function createArtifactFolder(name: string, parentId = ''): ArtifactFolderDTO {
  const ownerId = requireAccountId()
  const trimmedParentId = parentId.trim()
  if (trimmedParentId) {
    getOwnedFolder(trimmedParentId, ownerId)
    if (folderLevel(trimmedParentId, ownerId) >= ARTIFACT_FOLDER_MAX_DEPTH) {
      throw new Error(`文件夹最多支持 ${ARTIFACT_FOLDER_MAX_DEPTH} 层嵌套`)
    }
  }
  const folderName = normalizeFolderName(name, ownerId, trimmedParentId)
  const now = Date.now()
  const row = {
    id: randomUUID(),
    ownerId,
    name: folderName,
    parentId: trimmedParentId,
    createdAt: now,
    updatedAt: now,
  }
  getDb().insert(artifactFolders).values(row).run()
  return {
    id: row.id,
    name: row.name,
    parent_id: row.parentId,
    created_at: now,
    updated_at: now,
  }
}

export function renameArtifactFolder(id: string, name: string): void {
  const ownerId = requireAccountId()
  const folder = getOwnedFolder(id, ownerId)
  const folderName = normalizeFolderName(name, ownerId, folder.parentId, id)
  getDb()
    .update(artifactFolders)
    .set({ name: folderName, updatedAt: Date.now() })
    .where(and(eq(artifactFolders.id, id), eq(artifactFolders.ownerId, ownerId)))
    .run()
}

// 删除文件夹及其所有子文件夹，子树内产物统一解绑回「未归类」，产物本身保留
export function deleteArtifactFolder(id: string): void {
  const ownerId = requireAccountId()
  getOwnedFolder(id, ownerId)
  const db = getDb()
  const rows = db
    .select({ id: artifactFolders.id, parentId: artifactFolders.parentId })
    .from(artifactFolders)
    .where(eq(artifactFolders.ownerId, ownerId))
    .all()
  const childrenByParent = new Map<string, string[]>()
  for (const row of rows) {
    const list = childrenByParent.get(row.parentId) ?? []
    list.push(row.id)
    childrenByParent.set(row.parentId, list)
  }
  const ids: string[] = []
  const stack = [id]
  while (stack.length > 0) {
    const current = stack.pop() as string
    if (ids.includes(current)) continue
    ids.push(current)
    stack.push(...(childrenByParent.get(current) ?? []))
  }
  db.transaction((tx) => {
    tx.update(artifacts)
      .set({ folderId: '' })
      .where(and(eq(artifacts.ownerId, ownerId), inArray(artifacts.folderId, ids)))
      .run()
    tx.delete(artifactFolders)
      .where(and(eq(artifactFolders.ownerId, ownerId), inArray(artifactFolders.id, ids)))
      .run()
  })
}

// 把产物移入指定文件夹；folderId 为空串表示移回未归类
export function moveArtifactToFolder(artifactId: string, folderId: string): void {
  const ownerId = requireAccountId()
  const artifact = getDb()
    .select({ id: artifacts.id })
    .from(artifacts)
    .where(and(eq(artifacts.id, artifactId), eq(artifacts.ownerId, ownerId)))
    .get()
  if (!artifact) throw new Error('产物不存在或无权访问')
  if (folderId) getOwnedFolder(folderId, ownerId)
  getDb()
    .update(artifacts)
    .set({ folderId })
    .where(and(eq(artifacts.id, artifactId), eq(artifacts.ownerId, ownerId)))
    .run()
}

// 按 id、完整路径（父/子）或名称查找当前账户的文件夹，供 Agent 工具用
export function findArtifactFolder(ref: string): ArtifactFolderDTO | null {
  const key = ref.trim()
  if (!key) return null
  const rows = listArtifactFolders()
  const byId = new Map(rows.map((row) => [row.id, row]))
  const pathOf = (row: ArtifactFolderDTO): string => {
    const names: string[] = []
    let current: ArtifactFolderDTO | undefined = row
    const seen = new Set<string>()
    while (current) {
      if (seen.has(current.id)) break
      seen.add(current.id)
      names.unshift(current.name)
      current = current.parent_id ? byId.get(current.parent_id) : undefined
    }
    return names.join('/')
  }
  const byIdMatch = byId.get(key)
  if (byIdMatch) return byIdMatch
  const byPath = rows.find((row) => pathOf(row) === key)
  if (byPath) return byPath
  const byName = rows.filter((row) => row.name === key)
  if (byName.length > 1) throw new Error('存在多个同名文件夹，请改用文件夹 id 或完整路径（父/子）')
  return byName[0] ?? null
}
