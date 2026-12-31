import { isAbsolute } from 'node:path'
import { WebSocketServer, WebSocket } from 'ws'
import {
  AGENT_WS_DEFAULT_PORT,
  AGENT_WS_PROTOCOL,
  AgentClientMessage,
  AgentEnvelopeSchema,
  AgentServerEvent,
  BtwListQuerySchema,
  BtwSendPayloadSchema,
  CompactPayloadSchema,
  ConversationQueueAddPayloadSchema,
  ConversationQueueClearPayloadSchema,
  ConversationQueueRemovePayloadSchema,
  ConversationSendPayloadSchema,
  SessionStateQuerySchema,
  type BtwDeltaPayload,
  type BtwMessage,
  type ChatDeltaPayload,
  type ConversationReply,
} from '@shared/schemas/agent.schema'
import { LessonError } from './client'
import { buildModelPromptText, chatReply } from '../services/conversation'
import {
  clearChatSessionQueue,
  compactChatSession,
  enqueueChatSessionMessage,
  getChatSessionQueue,
  isCompacting,
  removeQueuedChatSessionMessage,
  setCompactingListener,
  setCompactionListener,
  setQueueListener,
  setRetryListener,
  getActiveRetry,
  type ReplyMetrics,
} from './chatSession'
import { loadChatConfigForSession } from '../services/models'
import {
  appendChatMessage,
  assertSessionOwned,
  createChatSession,
  getArtifactByPath,
  saveMessageImages,
  truncateChatHistoryFromAssistantMessage,
  truncateChatHistoryFromMessage,
} from '../services/library'
import { verifyWsToken } from '../services/auth'
import {
  decPendingConversation,
  getPendingConversations,
  incPendingConversation,
  isGenerating,
} from '../services/sessionActivity'
import { setSessionAbortRegistry } from './sessionAbort'
import { setSessionRunStateBroadcaster } from './sessionRunState'
import { getSessionRunState, setSessionRunState } from '../services/sessionRunState'
import { logger } from '../logger'
import { TraceRecorder, type TraceSnapshot } from '../services/trace'
import { buildAttachmentManifest, formatSizeLabel, stripAttachmentBlock } from '../services/chatAttachments'
import { getSessionTokenUsage } from '../services/sessionUsage'
import {
  listBtwMessages,
  resetPendingBtwMessages,
  startBtwQuestion,
} from '../services/btw'

// Agent WebSocket 服务：页面与 Agent 服务的统一通信通道（流式输出、打断）
// 只监听本机回环地址，端口可用环境变量 AI_TUTOR_WS_PORT 覆盖

// 附件路径直传：绝对路径保留本机原路径，相对路径为资料库 SQLite 虚拟路径，不读正文、不落盘
type AttachmentPayload = { name: string; data_base64?: string; path?: string; size?: number }
function resolveAttachmentPayloads(attachments: AttachmentPayload[]): {
  name: string
  path: string
  sizeLabel: string
  isLibrary: boolean
}[] {
  const resolved: { name: string; path: string; sizeLabel: string; isLibrary: boolean }[] = []
  for (const item of attachments) {
    if (!item.path) continue
    if (isAbsolute(item.path)) {
      // 本机文件直接用原路径，大小按前端传来的字节数展示
      resolved.push({
        name: item.name,
        path: item.path,
        sizeLabel: typeof item.size === 'number' ? formatSizeLabel(item.size) : '0 KB',
        isLibrary: false,
      })
      continue
    }
    // 资料库虚拟路径：按路径查元数据取正文长度，不落盘
    const detail = getArtifactByPath(item.path)
    resolved.push({
      name: item.name || (detail ? `${detail.title}.${detail.format}` : item.path),
      path: item.path,
      sizeLabel: detail ? formatSizeLabel(detail.content.length) : '0 KB',
      isLibrary: true,
    })
  }
  return resolved
}

let wss: WebSocketServer | null = null
// 页面刷新会短暂断开所有连接：给一段时间宽限再取消挂起请求，避免误中断正在进行的生成
let disconnectTimer: ReturnType<typeof setTimeout> | null = null
const DISCONNECT_GRACE_MS = 10000
const clients = new Set<WebSocket>()
// 每个连接对应的访问令牌：消息处理时再校验一次，退出登录后旧连接立即失效
const clientTokens = new Map<WebSocket, string>()
// 进行中的模型调用：按会话记录 AbortController，interrupt 时统一取消
const activeControllers = new Map<string, Set<AbortController>>()
// 运行中的思考过程最近一次快照：页面切回运行中会话或刷新后可通过 sessionState 立即恢复实时面板
const activeTraces = new Map<string, TraceSnapshot>()

function sendJson(ws: WebSocket, message: unknown): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(message))
  }
}

function broadcast(message: unknown): void {
  const text = JSON.stringify(message)
  for (const ws of clients) {
    if (ws.readyState === WebSocket.OPEN) ws.send(text)
  }
}

// 通知页面刷新会话消息（刷新后等待中的回复已完成，前端据此从数据库同步消息与状态）
function broadcastSessionUpdated(sessionId: string): void {
  // payload 里也要带 session_id：前端按 payload.session_id 判断是否当前会话
  broadcast({
    type: AgentServerEvent.sessionUpdated,
    session_id: sessionId,
    payload: { session_id: sessionId },
  })
}

// 新会话首条消息：会话与用户消息已落库，立即通知页面刷新会话列表并切换到该会话
function broadcastSessionCreated(sessionId: string): void {
  broadcast({
    type: AgentServerEvent.sessionCreated,
    session_id: sessionId,
    payload: { session_id: sessionId },
  })
}

// 为一次 AI 回复创建“思考过程”记录器：步骤/思考内容变化时把快照推给页面（chat:trace）
function createTrace(sessionId: string): TraceRecorder {
  return new TraceRecorder((snapshot, running) => {
    // 运行中缓存最新快照，结束后移除（已落库的消息自带完整 trace）
    if (running) activeTraces.set(sessionId, snapshot)
    else activeTraces.delete(sessionId)
    broadcast({
      type: AgentServerEvent.chatTrace,
      session_id: sessionId,
      payload: {
        session_id: sessionId,
        items: snapshot.items,
        duration_ms: snapshot.duration_ms,
        running,
      },
    })
  })
}

// 推送会话 token 用量：页面收到后实时刷新底部统计
async function broadcastSessionUsage(sessionId: string): Promise<void> {
  try {
    const usage = await getSessionTokenUsage(sessionId)
    broadcast({
      type: AgentServerEvent.sessionUsage,
      session_id: sessionId,
      payload: { session_id: sessionId, usage },
    })
  } catch (err) {
    logger.error('WS', '广播会话 token 用量失败', err)
  }
}

// 向所有页面广播旁路问答消息新增或状态变更
function broadcastBtwUpdated(message: BtwMessage): void {
  broadcast({
    type: AgentServerEvent.btwUpdated,
    session_id: message.session_id,
    payload: message,
  })
}

// 向所有页面广播旁路问答流式正文增量
function broadcastBtwDelta(payload: BtwDeltaPayload): void {
  broadcast({
    type: AgentServerEvent.btwDelta,
    session_id: payload.session_id,
    payload,
  })
}

// 向所有页面广播主对话流式正文增量（已按约 50ms 合并）
function broadcastChatDelta(payload: ChatDeltaPayload): void {
  broadcast({
    type: AgentServerEvent.chatDelta,
    session_id: payload.session_id,
    payload,
  })
}

function trackController(sessionId: string, controller: AbortController): () => void {
  let set = activeControllers.get(sessionId)
  if (!set) {
    set = new Set()
    activeControllers.set(sessionId, set)
  }
  set.add(controller)
  const currentSet = set
  return () => {
    currentSet.delete(controller)
    if (currentSet.size === 0) {
      activeControllers.delete(sessionId)
    }
  }
}

function abortControllers(sessionId: string | null): number {
  let count = 0
  for (const [sid, set] of activeControllers) {
    if (sessionId && sid !== sessionId) continue
    for (const controller of set) {
      controller.abort()
      count++
    }
    activeControllers.delete(sid)
  }
  return count
}

function toErrorPayload(err: unknown): { code: string; message: string } {
  if (err instanceof LessonError) {
    return { code: err.code, message: err.message }
  }
  if (err instanceof Error) {
    return { code: 'UNKNOWN', message: err.message || '操作失败，请重试' }
  }
  return { code: 'UNKNOWN', message: '操作失败，请重试' }
}

async function routeMessage(ws: WebSocket, raw: string): Promise<void> {
  const token = clientTokens.get(ws) ?? ''
  if (!verifyWsToken(token)) {
    sendJson(ws, {
      type: AgentServerEvent.response,
      id: null,
      ok: false,
      error: { code: 'UNAUTHORIZED', message: '登录已失效，请重新登录' },
    })
    ws.close(4001, 'UNAUTHORIZED')
    return
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return
  }
  const env = AgentEnvelopeSchema.safeParse(parsed)
  if (!env.success) return
  const { type, id, session_id, payload } = env.data
  const reply = (result: unknown): void => {
    if (id) sendJson(ws, { type: AgentServerEvent.response, id, ok: true, result: result ?? null })
  }
  const fail = (err: unknown): void => {
    if (id) sendJson(ws, { type: AgentServerEvent.response, id, ok: false, error: toErrorPayload(err) })
  }
  try {
    switch (type) {
      case AgentClientMessage.ping:
        reply({ pong: true })
        return
      case AgentClientMessage.conversationSend: {
        // 普通对话入口：用户消息直接交给模型回复
        const input = ConversationSendPayloadSchema.parse(payload)
        const controller = new AbortController()
        let untrack = trackController(input.session_id ?? '__new__', controller)
        let trackedSessionId = input.session_id ?? null
        if (trackedSessionId) {
          incPendingConversation(trackedSessionId)
          setSessionRunState(trackedSessionId, 'ing')
        }
        // 本轮 AI 回复的思考过程（步骤 / 思考内容），变化时实时推给页面
        let trace: TraceRecorder | null = null
        let sid: string | null = null
        // 本轮 assistant 消息是否已落库（正常完成或中断兜底），避免重复写入
        let assistantSaved = false
        // 本轮回复性能统计：首字延迟、输出 token 数与生成耗时
        let replyMetrics: ReplyMetrics | undefined
        // 本轮正文流式增量：先累积到缓冲，与旁路问答一致的约 50ms 合并广播一次，避免每个 token 一次推送
        let deltaBuffer = ''
        let deltaTimer: ReturnType<typeof setTimeout> | null = null
        // 已广播的正文增量序号：每 flush 一次自增，随 payload 下发供前端去重
        let deltaSeq = 0
        // 本轮回复所用模型的显示名：随助手消息落库，页面在回复下方标注模型
        let replyModelName = ''
        let replyThinkingLevel = ''
        // 立即广播缓冲中的正文增量：整轮结束、分段落库、异常落库前都要先 flush，保证不丢字、不乱序
        const flushChatDelta = (): void => {
          if (deltaTimer) {
            clearTimeout(deltaTimer)
            deltaTimer = null
          }
          if (!deltaBuffer || !sid) return
          // 先取出并清空缓冲再广播，防止 flush 重入把同一段增量广播两次
          const delta = deltaBuffer
          deltaBuffer = ''
          deltaSeq += 1
          broadcastChatDelta({ session_id: sid, delta, seq: deltaSeq })
        }
        const queueChatDelta = (delta: string): void => {
          if (!delta || !sid) return
          deltaBuffer += delta
          if (deltaTimer) return
          deltaTimer = setTimeout(() => {
            deltaTimer = null
            flushChatDelta()
          }, 50)
          deltaTimer.unref?.()
        }
        try {
          const sessionId = input.session_id ?? null
          // 只能继续自己账户下的会话
          if (sessionId) assertSessionOwned(sessionId)
          // 重新生成/重试指定 AI 回复：删除目标 assistant 及其后消息，不落库新用户消息，
          // 直接用目标之前的用户消息文本重新调用模型（与 edit_target_message_id 互斥，同时传入时以 regenerate 为准）
          let promptText = input.message
          let regenerating = false
          if (input.regenerate_from_message_id) {
            if (!sessionId) throw new LessonError('UNKNOWN', '重新生成回复需要指定会话 ID')
            promptText = truncateChatHistoryFromAssistantMessage(
              sessionId,
              input.regenerate_from_message_id
            )
            regenerating = true
          } else if (input.edit_target_message_id) {
            // 编辑历史用户消息重发：先校验并截断该条及其后所有历史、重置 Pi 会话上下文，
            // 再按原有流程写入新消息并调用 chatReply（校验失败会直接抛出，不删除任何数据）
            if (!sessionId) throw new LessonError('UNKNOWN', '编辑历史消息需要指定会话 ID')
            truncateChatHistoryFromMessage(sessionId, input.edit_target_message_id)
          }
          // 已有会话：把本轮用户消息落库；新会话：先建会话并落库用户消息，立即通知页面刷新列表
          // 历史上下文由常驻 Pi 会话自己维护，这里不再拼接历史消息
          const titleText = stripAttachmentBlock(input.message).trim()
          sid = sessionId ?? createChatSession(input.hidden ? '界面操作' : titleText || '新对话', input.workspace_id ?? '')
          // 附件路径直传：把含原路径/虚拟路径与读取方式的清单拼回消息末尾（重新生成不重复拼清单）
          let messageText = input.message
          if (!regenerating && input.attachments?.length) {
            const resolvedAttachments = resolveAttachmentPayloads(input.attachments)
            messageText = `${stripAttachmentBlock(input.message)}${
              resolvedAttachments.length
                ? buildAttachmentManifest(resolvedAttachments)
                : ''
            }`
          }
          if (!regenerating) promptText = messageText
          // 新会话创建后把中止控制器改挂到真实会话 id 下，页面拿到会话 id 后点停止才能命中本轮请求
          if (sid !== sessionId) {
            untrack()
            untrack = trackController(sid, controller)
          }
          const replyConfig = await loadChatConfigForSession(sid)
          replyModelName = replyConfig.displayName ?? ''
          replyThinkingLevel = replyConfig.thinkingLevel ?? ''
          let userMessageId = ''
          if (regenerating) {
            // 重新生成不新增用户消息，userMessageId 保持为空
          } else if (input.hidden && sessionId) {
            // 内部消息不落库为用户消息，避免刷新后仍出现操作气泡
          } else if (sessionId) {
            userMessageId = appendChatMessage(sessionId, 'user', messageText)
          } else {
            userMessageId = appendChatMessage(sid, 'user', messageText)
            trackedSessionId = sid
            incPendingConversation(sid)
            setSessionRunState(sid, 'ing')
            broadcastSessionCreated(sid)
          }
          // 用户消息图片随消息一并落库，失败只记日志（不打印 base64），不影响对话主流程
          if (userMessageId && input.images?.length) {
            try {
              saveMessageImages(userMessageId, input.images)
            } catch (err) {
              logger.error('LLM', '保存用户消息图片失败', err)
            }
          }
          trace = createTrace(sid)
          trace.step('组织回复内容')
          const replyText = await chatReply(
            sid,
            promptText,
            controller.signal,
            (delta) => trace?.thinking(delta),
            trace,
            input.images,
            () => {
              if (sid) void broadcastSessionUsage(sid)
            },
            (metrics) => {
              replyMetrics = {
                ...metrics,
                modelName: replyModelName,
                thinkingLevel: replyThinkingLevel,
              }
            },
            // 排队消息在下一次模型调用前注入：之前已生成的助手内容作为独立一段先落库
            // （不带思考过程、不提前广播，本轮结束后统一 broadcastSessionUpdated 回拉）
            (segment) => {
              // 分段落库前先把待广播的增量推完，保证流式气泡内容先于分段落库
              flushChatDelta()
              if (sid) {
                appendChatMessage(sid, 'assistant', segment.text, null, 'text', null, '', {
                  ...segment.metrics,
                  modelName: replyModelName,
                  thinkingLevel: replyThinkingLevel,
                })
              }
            },
            // 正文流式增量：合并后广播给页面实时渲染
            queueChatDelta
          )
          // 整轮结束：先把剩余增量推完，再由落库消息接管流式气泡
          flushChatDelta()
          const assistantMessageId = appendChatMessage(
            sid,
            'assistant',
            replyText,
            null,
            'text',
            trace.snapshot(),
            '',
            replyMetrics
          )
          assistantSaved = true
          trace.finish()
          const response: ConversationReply = {
            intent: 'CHAT',
            sessionId: sid,
            reply: replyText,
            // 返回落库后的消息 id，页面用它替换本地临时 id，后续编辑历史消息才能定位到库内记录
            ...(userMessageId ? { user_message_id: userMessageId } : {}),
            ...(assistantMessageId ? { assistant_message_id: assistantMessageId } : {}),
          }
          reply(response)
          setSessionRunState(sid, 'success')
          broadcastSessionUpdated(sid)
        } catch (err) {
          // 停止/报错/超时/强制打断：把已生成的部分正文与思考过程快照落库为一条 assistant 消息
          // （正文可为空，只有思考过程也保存）；落库完成后才广播 session:updated，页面此时回拉消息即可
          if (sid && !assistantSaved) {
            // 异常落库前先推完待广播的增量，避免落库后还有增量迟到
            flushChatDelta()
            const partialText = err instanceof LessonError ? err.partialText : ''
            const snapshot = trace ? trace.finish() : { items: [], duration_ms: 0 }
            const messageId = appendChatMessage(
              sid,
              'assistant',
              partialText,
              null,
              'text',
              snapshot,
              '',
              {
                ...(replyMetrics ?? {}),
                modelName: replyModelName,
                thinkingLevel: replyThinkingLevel,
              }
            )
            if (messageId) {
              assistantSaved = true
              broadcastSessionUpdated(sid)
            }
          }
          throw err
        } finally {
          if (trackedSessionId) {
            decPendingConversation(trackedSessionId)
            if (getPendingConversations(trackedSessionId) === 0 && getSessionRunState(trackedSessionId) === 'ing') {
              setSessionRunState(trackedSessionId, 'error')
            }
          }
          if (trace) trace.finish()
          // 清理节流定时器，避免本轮结束后再触发广播
          if (deltaTimer) {
            clearTimeout(deltaTimer)
            deltaTimer = null
          }
          deltaBuffer = ''
          untrack()
        }
        return
      }
      case AgentClientMessage.btwList: {
        // 查询当前会话的旁路问答历史（/btw）
        const input = BtwListQuerySchema.parse(payload)
        reply({ messages: listBtwMessages(input.session_id) })
        return
      }
      case AgentClientMessage.btwSend: {
        // 发起旁路提问（/btw）：立即落库并返回 pending 消息，回答完成后通过 btw:updated 推送
        const input = BtwSendPayloadSchema.parse(payload)
        const message = startBtwQuestion({
          sessionId: input.session_id,
          question: input.question,
          onUpdated: broadcastBtwUpdated,
          onDelta: (id, delta) =>
            broadcastBtwDelta({ id, session_id: input.session_id, delta }),
        })
        reply({ message })
        return
      }
      case AgentClientMessage.sessionState: {
        // 页面刷新后查询会话进行中状态，用于恢复回复生成中状态
        const input = SessionStateQuerySchema.parse(payload)
        assertSessionOwned(input.session_id)
        const activeTrace = activeTraces.get(input.session_id)
        reply({
          session_id: input.session_id,
          streaming: isGenerating(input.session_id),
          pendingConversations: getPendingConversations(input.session_id),
          active_trace: activeTrace
            ? { items: activeTrace.items, duration_ms: activeTrace.duration_ms, running: true }
            : null,
          compacting: isCompacting(input.session_id),
          queue: getChatSessionQueue(input.session_id),
          autoRetry: getActiveRetry(input.session_id),
        })
        return
      }
      case AgentClientMessage.compact: {
        // 手动上下文压缩（/compact）：不产生聊天消息，也不占用主对话上下文；
        // 回复进行中时先由 compactChatSession 走 stop/abort 逻辑，再执行 Pi 原生压缩。
        const input = CompactPayloadSchema.parse(payload)
        assertSessionOwned(input.session_id)
        if (isCompacting(input.session_id)) {
          throw new LessonError('UNKNOWN', '上下文压缩正在进行中，不可中断')
        }
        const config = await loadChatConfigForSession(input.session_id)
        // 回复进行中时由 compactChatSession 先触发 stop 逻辑（abort 控制器）再压缩
        const result = await compactChatSession(input.session_id, config, () => {
          abortControllers(input.session_id)
          broadcastSessionInterrupted(input.session_id)
        })
        // 压缩记录由 setCompactionListener 统一落库（手动与自动压缩共用），这里只刷新用量与会话
        await broadcastSessionUsage(input.session_id)
        broadcastSessionUpdated(input.session_id)
        reply({ session_id: input.session_id, ...result })
        return
      }
      case AgentClientMessage.interrupt: {
        // 压缩进行中禁止 stop / interrupt 打断，避免 Pi 内部 abortCompaction 取消压缩
        if (session_id && isCompacting(session_id)) {
          reply({ interrupted: 0, compacting: true })
          return
        }
        // 打断只负责触发 abort 并立即应答；conversationSend 的 catch 分支会异步完成部分正文落库，
        // 落库后广播 session:updated（随后 conversationSend 的 response 也会返回），页面据此回拉消息
        if (session_id) assertSessionOwned(session_id)
        const count = abortControllers(session_id ?? null)
        if (session_id && count > 0) broadcastSessionInterrupted(session_id)
        reply({ interrupted: count })
        return
      }
      case AgentClientMessage.conversationQueueAdd: {
        // 回复进行中排队发言：把消息交给 Pi 原生 steer 队列，等下一次模型/工具调用前注入
        const input = ConversationQueueAddPayloadSchema.parse(payload)
        assertSessionOwned(input.session_id)
        const config = await loadChatConfigForSession(input.session_id)
        // 附件路径直传，与正常发送一致拼清单文本；图片与消息在真正送达模型时才落库
        let messageText = input.message
        if (input.attachments?.length) {
          const resolvedAttachments = resolveAttachmentPayloads(input.attachments)
          messageText = `${stripAttachmentBlock(input.message)}${
            resolvedAttachments.length
              ? buildAttachmentManifest(resolvedAttachments)
              : ''
          }`
        }
        const piText = buildModelPromptText(messageText, input.images?.length ?? 0)
        // 排队消息在用户提交时就确定落库时间；送达时按该时间落库，避免排在前面已生成的回复之后
        const queuedCreatedAt = Date.now()
        const items = await enqueueChatSessionMessage(input.session_id, config, {
          text: messageText,
          piText,
          ...(input.images?.length ? { images: input.images } : {}),
          onDelivered: () => {
            const userMessageId = appendChatMessage(
              input.session_id,
              'user',
              messageText,
              null,
              'text',
              null,
              '',
              undefined,
              queuedCreatedAt
            )
            if (userMessageId && input.images?.length) {
              try {
                saveMessageImages(userMessageId, input.images)
              } catch (err) {
                logger.error('LLM', '保存用户消息图片失败', err)
              }
            }
          },
        })
        reply({ session_id: input.session_id, items })
        return
      }
      case AgentClientMessage.conversationQueueRemove: {
        // 删除单条排队发言（未送达的消息不落库）
        const input = ConversationQueueRemovePayloadSchema.parse(payload)
        assertSessionOwned(input.session_id)
        const items = await removeQueuedChatSessionMessage(input.session_id, input.item_id)
        reply({ session_id: input.session_id, items })
        return
      }
      case AgentClientMessage.conversationQueueClear: {
        // 清空全部排队发言
        const input = ConversationQueueClearPayloadSchema.parse(payload)
        assertSessionOwned(input.session_id)
        const items = clearChatSessionQueue(input.session_id)
        reply({ session_id: input.session_id, items })
        return
      }
      default:
        throw new LessonError('UNKNOWN', `未知的请求类型：${type}`)
    }
  } catch (err) {
    logger.error('WS', `处理 ${type} 失败`, err)
    fail(err)
  }
}

export function startAgentWsServer(): void {
  // 注册会话删除时的运行中请求中止入口，避免删除后旧回复继续广播
  setSessionAbortRegistry({ abort: abortControllers })
  // 注册会话运行状态广播：页面左侧列表实时显示 ing / success / error
  setSessionRunStateBroadcaster((sessionId, state) => {
    broadcast({
      type: AgentServerEvent.sessionRunState,
      session_id: sessionId,
      payload: { session_id: sessionId, state },
    })
  })
  setQueueListener((payload) => {
    broadcast({
      type: AgentServerEvent.conversationQueue,
      session_id: payload.session_id,
      payload,
    })
  })
  setCompactingListener((payload) => {
    broadcast({
      type: AgentServerEvent.compacting,
      session_id: payload.session_id,
      payload,
    })
  })
  setRetryListener((payload) => {
    broadcast({
      type: AgentServerEvent.autoRetry,
      session_id: payload.session_id,
      payload,
    })
  })
  // 所有压缩（手动 /compact 与 Pi 自动压缩）完成后落库：user 气泡标注触发方式，assistant 消息存压缩数据 JSON
  setCompactionListener((sessionId, record) => {
    appendChatMessage(
      sessionId,
      'user',
      record.reason === 'manual' ? '/compact' : '自动压缩上下文',
      null,
      'compact'
    )
    appendChatMessage(
      sessionId,
      'assistant',
      JSON.stringify({
        tokensBefore: record.tokensBefore,
        tokensAfter: record.tokensAfter,
        summary: record.summary,
        usage: record.usage,
        durationMs: record.durationMs,
      }),
      null,
      'compact'
    )
  })
  const port = Number(process.env.AI_TUTOR_WS_PORT) || AGENT_WS_DEFAULT_PORT
  // 应用重启后把上次遗留的 pending 旁路消息标记为中断，避免界面一直转圈
  try {
    resetPendingBtwMessages()
  } catch (err) {
    logger.error('WS', '重置旁路问答状态失败', err)
  }
  wss = new WebSocketServer({ host: '127.0.0.1', port })
  wss.on('connection', (ws, req) => {
    // 连接必须带登录时签发的访问令牌，未登录或令牌失效直接拒绝
    let token = ''
    try {
      token = new URL(req.url ?? '', `http://127.0.0.1:${port}`).searchParams.get('token') ?? ''
    } catch {
      token = ''
    }
    if (!verifyWsToken(token)) {
      ws.close(4001, 'UNAUTHORIZED')
      return
    }
    clientTokens.set(ws, token)
    clients.add(ws)
    // 页面重新连上则取消断开宽限计时
    if (disconnectTimer) {
      clearTimeout(disconnectTimer)
      disconnectTimer = null
    }
    sendJson(ws, {
      type: AgentServerEvent.hello,
      payload: { protocol: AGENT_WS_PROTOCOL, server: 'ai-tutor' },
    })
    logger.info('WS', '页面已连接 Agent 服务', { clients: clients.size })

    ws.on('message', (data, isBinary) => {
      if (isBinary) {
        // 二进制帧预留给后续语音输入（电话模式），当前协议暂不处理
        sendJson(ws, {
          type: AgentServerEvent.response,
          id: null,
          ok: false,
          error: { code: 'UNKNOWN', message: '暂不支持二进制帧' },
        })
        return
      }
      void routeMessage(ws, data.toString())
    })

    ws.on('close', () => {
      clients.delete(ws)
      clientTokens.delete(ws)
      logger.info('WS', '页面连接已断开', { clients: clients.size })
      if (clients.size === 0) {
        // 页面刷新会短暂断开：宽限一段时间再取消挂起请求，避免误中断正在生成的课程/回复
        if (disconnectTimer) clearTimeout(disconnectTimer)
        disconnectTimer = setTimeout(() => {
          disconnectTimer = null
          if (clients.size > 0) return
          abortControllers(null)
        }, DISCONNECT_GRACE_MS)
      }
    })

    ws.on('error', (err) => {
      logger.error('WS', '连接异常', err)
    })
  })
  wss.on('listening', () => {
    logger.info('WS', `Agent WebSocket 服务已启动：ws://127.0.0.1:${port}`)
  })
  wss.on('error', (err) => {
    logger.error('WS', 'Agent WebSocket 服务异常', err)
  })
}

export function stopAgentWsServer(): void {
  setQueueListener(null)
  setCompactingListener(null)
  setRetryListener(null)
  setCompactionListener(null)
  if (disconnectTimer) {
    clearTimeout(disconnectTimer)
    disconnectTimer = null
  }
  abortControllers(null)
  setSessionAbortRegistry(null)
  setSessionRunStateBroadcaster(null)
  for (const ws of clients) {
    ws.close()
  }
  clients.clear()
  clientTokens.clear()
  wss?.close()
  wss = null
}

// 退出登录时主动断开所有页面连接（旧令牌随即失效）
export function disconnectAllClients(): void {
  for (const ws of clients) {
    try {
      ws.close(4001, 'UNAUTHORIZED')
    } catch {
      // 单个连接关闭失败不影响其余连接
    }
  }
  clients.clear()
  clientTokens.clear()
}

// 用户主动停止 / 手动压缩（/compact）时中止会话请求：单独的 interrupt 消息没有 response，
// 由本广播直接把运行状态改为 idle，避免随后 conversationSend 的 catch 把用户主动停止误标为「失败」
export function broadcastSessionInterrupted(sessionId: string): void {
  broadcast({
    type: AgentServerEvent.sessionRunState,
    session_id: sessionId,
    payload: { session_id: sessionId, state: 'idle' },
  })
}
