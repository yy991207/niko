import { and, asc, eq } from 'drizzle-orm'
import { randomUUID } from 'node:crypto'
import { getDb } from '../database'
import { btwMessages, chatMessages } from '../database/schema'
import { completeText, LessonError } from '../agent/client'
import { loadChatConfigForSession } from './models'
import { isSessionOwned } from './library'
import type { BtwMessage } from '@shared/schemas/agent.schema'

// 旁路问答（/btw）：与主会话绑定、独立于主对话历史，仅做纯文本回答（不加载工具与 MCP）
// 主会话上下文只取最近 3 轮（3 条用户消息及其后的助手回复）

// 主会话最近 3 轮历史中参与旁路上下文的条数上限
const BTW_CONTEXT_TURNS = 3

// 流式正文增量合并间隔（毫秒），避免高频广播
const BTW_DELTA_THROTTLE_MS = 50

// 同一会话同一时间只允许一个旁路提问进行中：sessionId -> 当前进行中的消息 id
const activeBtwBySession = new Map<string, string>()

// 组装旁路系统提示：明确只基于主会话上下文做文本回答，禁止工具调用与标记输出
const BTW_SYSTEM_PROMPT =
  '你是旁路问答助手。请基于给出的主会话最近对话上下文和旁路问答历史，用简洁的中文纯文本回答问题。' +
  '你没有任何可用工具，禁止尝试调用工具或执行命令，禁止输出任何工具调用、思考标记（如 <tool_calls>、<arg_key>、<think>）。' +
  '只输出最终回答正文，不要寒暄，不要描述你的操作过程。'

// 旁路回答需要整块丢弃的标记：模型误把思考或工具调用当成正文输出时不能展示给用户
const BTW_BLOCK_TAGS = new Set(['think', 'thinking', 'tool_calls', 'tool_call'])
// 其余需要直接丢弃的散落标记
const BTW_MARKUP_TAGS = new Set(['arg_key', 'arg_value', 'parameter'])

// 旁路回答流式过滤器：逐段去除模型误输出的思考/工具调用标记，兼容带 :hash 后缀的标签
class BtwMarkupFilter {
  private buffer = ''
  private skipTag: string | null = null

  // 输入增量，返回可安全展示的正文
  push(chunk: string): string {
    this.buffer += chunk
    let out = ''
    while (this.buffer) {
      if (this.skipTag) {
        const close = new RegExp(`</\\s*${this.skipTag}(?::[0-9a-fA-F]+)?\\s*>`).exec(this.buffer)
        if (!close) {
          // 未闭合前只保留末尾可能是半个闭合标签的部分，其余内容丢弃
          this.buffer = this.buffer.slice(-64)
          break
        }
        this.buffer = this.buffer.slice(close.index + close[0].length)
        this.skipTag = null
        continue
      }
      const lt = this.buffer.indexOf('<')
      if (lt < 0) {
        out += this.buffer
        this.buffer = ''
        break
      }
      out += this.buffer.slice(0, lt)
      this.buffer = this.buffer.slice(lt)
      const gt = this.buffer.indexOf('>')
      if (gt < 0) {
        // 一直等不到 '>' 时按普通文本输出，避免卡住正文
        if (this.buffer.length > 96) {
          out += this.buffer
          this.buffer = ''
        }
        break
      }
      const raw = this.buffer.slice(0, gt + 1)
      const tag = /^<\s*(\/?)\s*([A-Za-z_][\w-]*)(?::[0-9a-fA-F]+)?\s*>$/.exec(raw)
      if (!tag) {
        // 不是标记（例如正文里的比较符号），按普通文本输出
        out += raw
        this.buffer = this.buffer.slice(gt + 1)
        continue
      }
      const closing = tag[1] === '/'
      const name = tag[2].toLowerCase()
      this.buffer = this.buffer.slice(gt + 1)
      if (BTW_BLOCK_TAGS.has(name)) {
        if (!closing) this.skipTag = name
        continue
      }
      if (BTW_MARKUP_TAGS.has(name)) continue
      out += raw
    }
    return out
  }

  // 结束前丢弃残留的未闭合标记片段
  flush(): string {
    const rest = this.skipTag ? '' : this.buffer
    this.buffer = ''
    this.skipTag = null
    return rest
  }
}

interface RawMessageRow {
  id: string
  role: string
  content: string
  createdAt: number
}

// 校验会话归属（不通过直接抛出）并返回该会话的旁路消息（按创建时间升序）
export function listBtwMessages(sessionId: string): BtwMessage[] {
  if (!isSessionOwned(sessionId)) throw new Error('会话不存在或无权访问')
  return getDb()
    .select()
    .from(btwMessages)
    .where(eq(btwMessages.sessionId, sessionId))
    .orderBy(asc(btwMessages.createdAt))
    .all()
    .map(toBtwDTO)
}

function toBtwDTO(row: typeof btwMessages.$inferSelect): BtwMessage {
  return {
    id: row.id,
    session_id: row.sessionId,
    question: row.question,
    answer: row.answer,
    status: row.status === 'done' || row.status === 'error' ? row.status : 'pending',
    created_at: row.createdAt,
  }
}

// 取主会话最近 3 轮对话（以用户消息为轮次边界），用于旁路回答的上下文
function loadRecentTurns(sessionId: string): { role: string; content: string }[] {
  const rows = getDb()
    .select({
      id: chatMessages.id,
      role: chatMessages.role,
      content: chatMessages.content,
      createdAt: chatMessages.createdAt,
    })
    .from(chatMessages)
    .where(eq(chatMessages.sessionId, sessionId))
    .orderBy(asc(chatMessages.createdAt))
    .all() as RawMessageRow[]
  // 只保留真实对话文本（跳过产物卡片消息与空内容）
  const dialog = rows.filter(
    (row) => row.role === 'user' || row.role === 'assistant'
  ).filter((row) => row.content.trim() !== '')
  // 找到最近 3 条用户消息的起点，只截取从该起点往后的内容
  const userIndexes: number[] = []
  dialog.forEach((row, index) => {
    if (row.role === 'user') userIndexes.push(index)
  })
  const startIndex =
    userIndexes.length > BTW_CONTEXT_TURNS
      ? userIndexes[userIndexes.length - BTW_CONTEXT_TURNS]
      : 0
  return dialog.slice(startIndex).map((row) => ({ role: row.role, content: row.content }))
}

// 组装一次旁路回答的请求：系统提示（单独传给模型）+ 旁路历史（最多 3 轮）+ 本次问题
function buildBtwRequest(
  recentTurns: { role: string; content: string }[],
  history: BtwMessage[],
  question: string
): {
  systemPrompt: string
  messages: { role: 'user' | 'assistant'; content: string }[]
} {
  const contextLines = recentTurns.map(
    (row) => `${row.role === 'user' ? '用户' : '助手'}：${row.content}`
  )
  const contextText =
    contextLines.length > 0 ? `主会话最近对话：\n${contextLines.join('\n')}` : '主会话暂无历史对话。'
  const messages: { role: 'user' | 'assistant'; content: string }[] = []
  // 旁路历史只取最近 3 轮已成功回答的问答，保持旁路追问的连续性
  const doneHistory = history.filter((item) => item.status === 'done').slice(-BTW_CONTEXT_TURNS)
  for (const item of doneHistory) {
    messages.push({ role: 'user', content: item.question })
    messages.push({ role: 'assistant', content: item.answer })
  }
  messages.push({ role: 'user', content: question })
  return { systemPrompt: `${BTW_SYSTEM_PROMPT}\n\n${contextText}`, messages }
}

// 发起旁路提问：先落库 pending 消息并立即返回，后台调用纯文本模型后更新为 done/error
// 同一会话同一时间只允许一个旁路提问进行中
export function startBtwQuestion(params: {
  sessionId: string
  question: string
  onUpdated: (message: BtwMessage) => void
  onDelta?: (id: string, delta: string) => void
}): BtwMessage {
  const { sessionId, question, onUpdated, onDelta } = params
  if (!isSessionOwned(sessionId)) throw new Error('会话不存在或无权访问')
  const db = getDb()
  // 内存占用或数据库遗留的 pending 记录都视为进行中
  const hasPendingInDb = Boolean(
    db
      .select({ id: btwMessages.id })
      .from(btwMessages)
      .where(and(eq(btwMessages.sessionId, sessionId), eq(btwMessages.status, 'pending')))
      .get()
  )
  if (activeBtwBySession.has(sessionId) || hasPendingInDb) {
    throw new Error('当前会话已有旁路提问正在进行，请等待回答完成')
  }
  const id = randomUUID()
  const now = Date.now()
  db.insert(btwMessages)
    .values({ id, sessionId, question, answer: '', status: 'pending', createdAt: now })
    .run()
  // 占位成功后再启动后台回答，避免并发请求同时通过检查
  activeBtwBySession.set(sessionId, id)
  const pending: BtwMessage = {
    id,
    session_id: sessionId,
    question,
    answer: '',
    status: 'pending',
    created_at: now,
  }
  onUpdated(pending)
  // 后台执行：不阻塞当前请求，完成后通过 onUpdated 推送状态
  void answerBtwQuestion({ id, sessionId, question, onUpdated, onDelta })
  return pending
}

// 后台调用纯文本模型回答旁路问题，成功/失败都更新消息状态并推送页面
async function answerBtwQuestion(params: {
  id: string
  sessionId: string
  question: string
  onUpdated: (message: BtwMessage) => void
  onDelta?: (id: string, delta: string) => void
}): Promise<void> {
  const { id, sessionId, question, onUpdated, onDelta } = params
  // 节流合并正文增量：约 50ms 回调一次，结束/失败时补发剩余内容
  let pendingDelta = ''
  let fullAnswer = ''
  let flushTimer: ReturnType<typeof setTimeout> | null = null
  const flushDelta = (): void => {
    if (flushTimer) {
      clearTimeout(flushTimer)
      flushTimer = null
    }
    if (!pendingDelta) return
    const delta = pendingDelta
    pendingDelta = ''
    onDelta?.(id, delta)
  }
  // 过滤模型误输出的思考/工具调用标记，流式与落库都用过滤后的正文
  const markupFilter = new BtwMarkupFilter()
  const pushAnswer = (raw: string): void => {
    const clean = markupFilter.push(raw)
    if (!clean) return
    fullAnswer += clean
    pendingDelta += clean
  }
  try {
    if (!isSessionOwned(sessionId)) throw new Error('会话不存在或无权访问')
    const config = await loadChatConfigForSession(sessionId)
    const recentTurns = loadRecentTurns(sessionId)
    const rows = getDb()
      .select()
      .from(btwMessages)
      .where(eq(btwMessages.sessionId, sessionId))
      .orderBy(asc(btwMessages.createdAt))
      .all()
      .map(toBtwDTO)
      .filter((item) => item.id !== id)
    const request = buildBtwRequest(recentTurns, rows, question)
    const rawAnswer = await completeText(config, request.messages, {
      // 旁路只做文本回答：禁用所有工具，不加载扩展与 MCP
      noTools: 'all',
      // 系统提示词通过 resourceLoader 注入（runPiAgent 会丢弃 messages 里的 system 消息）
      systemPrompt: request.systemPrompt,
      onDelta: (delta) => {
        pushAnswer(delta)
        if (!flushTimer) {
          flushTimer = setTimeout(() => {
            flushTimer = null
            flushDelta()
          }, BTW_DELTA_THROTTLE_MS)
        }
      },
    })
    // 兜底：过滤后的正文为空时用完整返回再过滤一次
    if (!fullAnswer.trim()) pushAnswer(rawAnswer)
    const rest = markupFilter.flush()
    if (rest) {
      fullAnswer += rest
      pendingDelta += rest
    }
    // 先补发剩余增量，再推送 done 状态，保证前端拼接顺序
    flushDelta()
    const answer = fullAnswer.trim()
    const updated = updateBtwMessage(id, { answer, status: 'done' })
    if (updated) onUpdated(updated)
  } catch (err) {
    flushDelta()
    // 只对业务错误回显文案，原始异常细节不暴露给页面
    const message = err instanceof LessonError ? err.message : '操作失败，请重试'
    const updated = updateBtwMessage(id, { answer: message, status: 'error' })
    if (updated) onUpdated(updated)
  } finally {
    // 兜底清理定时器与剩余增量，并释放该会话的旁路占用
    flushDelta()
    if (activeBtwBySession.get(sessionId) === id) activeBtwBySession.delete(sessionId)
  }
}

function updateBtwMessage(
  id: string,
  patch: { answer: string; status: 'done' | 'error' }
): BtwMessage | null {
  const db = getDb()
  db.update(btwMessages).set(patch).where(eq(btwMessages.id, id)).run()
  const row = db.select().from(btwMessages).where(eq(btwMessages.id, id)).get()
  return row ? toBtwDTO(row) : null
}

// 应用启动时把遗留的 pending 旁路消息标记为 error，避免页面显示永远加载中
export function resetPendingBtwMessages(): void {
  getDb().update(btwMessages).set({ status: 'error', answer: '上次询问已中断' }).where(eq(btwMessages.status, 'pending')).run()
}
