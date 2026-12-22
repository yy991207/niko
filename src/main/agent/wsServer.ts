import { randomUUID } from 'node:crypto'
import { WebSocketServer, WebSocket } from 'ws'
import {
  AGENT_WS_DEFAULT_PORT,
  AGENT_WS_PROTOCOL,
  AgentClientMessage,
  AgentEnvelopeSchema,
  AgentServerEvent,
  CheckpointNotifyPayloadSchema,
  ConversationSendPayloadSchema,
  HumanResponsePayloadSchema,
  SessionStateQuerySchema,
  type ConversationReply,
  type HumanAnswer,
} from '@shared/schemas/agent.schema'
import { InteractionInputSchema, StartLessonInputSchema } from '@shared/schemas/ipc'
import type { UserEvent } from '@shared/schemas/event.schema'
import { LessonError } from './client'
import type { AgentSender } from './sender'
import { startLesson } from '../services/lesson'
import { handleInteraction } from '../services/teaching'
import {
  clearPendingDiagnostic,
  getPendingDiagnostic,
  judgeConversation,
  runDiagnosticTurn,
  setPendingDiagnostic,
} from '../services/conversation'
import { appendChatMessage, assertSessionOwned, createChatSession, listSessionMessages } from '../services/library'
import { verifyWsToken } from '../services/auth'
import { clearSessionCheckpoint, getSessionCheckpoint, setSessionCheckpoint } from '../services/sessionProgress'
import {
  decPendingConversation,
  decPendingInteraction,
  getPendingConversations,
  getPendingInteractions,
  incPendingConversation,
  incPendingInteraction,
  isGenerating,
} from '../services/sessionActivity'
import { logger } from '../logger'
import { emitSkills, TraceRecorder } from '../services/trace'

// Agent WebSocket 服务：页面与 Agent 服务的统一通信通道（流式输出、human-in-loop、打断）
// 只监听本机回环地址，端口可用环境变量 AI_TUTOR_WS_PORT 覆盖

let wss: WebSocketServer | null = null
// 页面刷新会短暂断开所有连接：给一段时间宽限再取消挂起请求，避免误中断正在进行的生成
let disconnectTimer: ReturnType<typeof setTimeout> | null = null
const DISCONNECT_GRACE_MS = 10000
const clients = new Set<WebSocket>()
// 每个连接对应的访问令牌：消息处理时再校验一次，退出登录后旧连接立即失效
const clientTokens = new Map<WebSocket, string>()
// 进行中的模型调用：按会话记录 AbortController，interrupt 时统一取消
const activeControllers = new Map<string, Set<AbortController>>()

interface HumanWaiter {
  sessionId: string
  resolve: (answer: HumanAnswer) => void
  reject: (err: Error) => void
}
// human-in-loop：Agent 挂起等待学生回答的请求
const humanWaiters = new Map<string, HumanWaiter>()

const CHECKPOINT_PROMPT = '这部分听懂了吗？有哪里没懂，可以直接打字问我。'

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
  broadcast({ type: AgentServerEvent.sessionUpdated, session_id: sessionId, payload: {} })
}

// 新会话首条消息：会话与用户消息已落库，立即通知页面刷新会话列表并切换到该会话
function broadcastSessionCreated(sessionId: string): void {
  broadcast({ type: AgentServerEvent.sessionCreated, session_id: sessionId, payload: {} })
}

// 为一次 AI 回复创建“思考过程”记录器：步骤/技能/思考内容变化时把快照推给页面（chat:trace）
function createTrace(sessionId: string): TraceRecorder {
  return new TraceRecorder((snapshot, running) => {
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

// 事件与流式输出广播给所有已连接页面，页面重连后仍能收到进行中的生成
function createSender(): AgentSender {
  return {
    send: (channel, payload, sessionId) => {
      broadcast({ type: channel, session_id: sessionId ?? null, payload })
    },
    isDestroyed: () => false,
  }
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

function cancelAllHumans(): void {
  for (const [requestId, waiter] of humanWaiters) {
    humanWaiters.delete(requestId)
    broadcast({
      type: AgentServerEvent.humanCancel,
      session_id: waiter.sessionId,
      payload: { request_id: requestId, reason: '连接已断开' },
    })
    waiter.reject(new Error('连接已断开'))
  }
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

// 取消某个会话已挂起的检查点（重新触发检查点或退出时避免重复挂起）
function cancelSessionHumans(sessionId: string): void {
  for (const [requestId, waiter] of humanWaiters) {
    if (waiter.sessionId !== sessionId) continue
    humanWaiters.delete(requestId)
    broadcast({
      type: AgentServerEvent.humanCancel,
      session_id: sessionId,
      payload: { request_id: requestId, reason: '检查点已重新开始' },
    })
    waiter.reject(new Error('检查点已重新开始'))
  }
}

// human-in-loop 检查点：下发 human:request 并挂起，收到 human:response 后继续
async function handleCheckpoint(sessionId: string, blockId: string): Promise<void> {
  cancelSessionHumans(sessionId)
  // 落库当前检查点卡片，页面刷新/重启后据此重新拉起检查点横幅
  setSessionCheckpoint(sessionId, blockId)
  const requestId = randomUUID()
  broadcast({
    type: AgentServerEvent.humanRequest,
    session_id: sessionId,
    payload: {
      request_id: requestId,
      kind: 'checkpoint',
      block_id: blockId,
      prompt: CHECKPOINT_PROMPT,
      options: [
        { key: 'CONTINUE', label: '听懂了，继续' },
        { key: 'RETRY', label: '没听懂，再讲讲' },
      ],
    },
  })
  let answer: HumanAnswer
  try {
    answer = await new Promise<HumanAnswer>((resolve, reject) => {
      humanWaiters.set(requestId, { sessionId, resolve, reject })
    })
  } catch {
    // 请求被取消（连接断开或服务关闭）
    return
  }
  if (answer === 'CONTINUE') {
    // 用户选择继续也写入会话记录，刷新后聊天历史完整
    appendChatMessage(sessionId, 'user', '听懂了，继续')
    broadcastSessionUpdated(sessionId)
    return
  }
  // RETRY：复用 CHECKPOINT_RETRY 交互（换说法重讲并写入聊天；语音由学生点消息下方喇叭按需播放）
  appendChatMessage(sessionId, 'user', '这部分没听懂，换个说法再讲讲')
  const controller = new AbortController()
  const untrack = trackController(sessionId, controller)
  incPendingInteraction(sessionId)
  const trace = createTrace(sessionId)
  try {
    const event: UserEvent = {
      session_id: sessionId,
      chapter: '',
      active_block_id: blockId,
      event_type: 'CHECKPOINT_RETRY',
      payload: {},
    }
    const result = await handleInteraction(event, createSender(), controller.signal, trace)
    trace.finish()
    broadcast({
      type: AgentServerEvent.humanResult,
      session_id: sessionId,
      payload: { request_id: requestId, result },
    })
    broadcastSessionUpdated(sessionId)
  } catch (err) {
    trace.finish()
    broadcast({
      type: AgentServerEvent.humanResult,
      session_id: sessionId,
      payload: { request_id: requestId, error: toErrorPayload(err) },
    })
    broadcastSessionUpdated(sessionId)
  } finally {
    trace.finish()
    decPendingInteraction(sessionId)
    untrack()
  }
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
      case AgentClientMessage.lessonStart: {
        const input = StartLessonInputSchema.parse(payload)
        const controller = new AbortController()
        const result = await startLesson(input.chapter, createSender(), controller.signal)
        trackController(result.sessionId, controller)
        reply(result)
        return
      }      case AgentClientMessage.conversationSend: {
        // 普通对话入口：判定意图；是开课先走学情摸底（diagnostic-assessment 技能），摸底完成后再生成课程
        const input = ConversationSendPayloadSchema.parse(payload)
        const controller = new AbortController()
        const untrack = trackController(input.session_id ?? '__new__', controller)
        let trackedSessionId = input.session_id ?? null
        if (trackedSessionId) incPendingConversation(trackedSessionId)
        const loadHistory = (sid: string): { role: 'user' | 'assistant'; content: string }[] =>
          listSessionMessages(sid)
            .filter((m) => m.kind === 'text')
            .map((m) => ({ role: m.role, content: m.content }))
        // 本轮 AI 回复的思考过程（步骤 / 技能调用 / 思考内容），变化时实时推给页面
        let trace: TraceRecorder | null = null
        // 判定开课后交给课程生成流程收尾（runLessonGeneration 结束时 finish），这里不再重复结束
        let traceHandedOff = false
        try {
          const sessionId = input.session_id ?? null
          // 只能继续自己账户下的会话
          if (sessionId) assertSessionOwned(sessionId)
          // 新会话：先落库会话与用户消息并立即通知页面刷新列表（不等意图判定/回复，避免会话列表更新延迟）
          const sid = sessionId ?? createChatSession(input.message)
          if (!sessionId) {
            appendChatMessage(sid, 'user', input.message)
            trackedSessionId = sid
            incPendingConversation(sid)
            broadcastSessionCreated(sid)
          }
          trace = createTrace(sid)
          const pending = sessionId ? getPendingDiagnostic(sessionId) : undefined

          // 阶段一：摸底进行中，本轮是学生对摸底问题的回答
          if (pending && sessionId) {
            appendChatMessage(sessionId, 'user', input.message)
            trace.step('根据你的回答更新学情档案')
            emitSkills(trace, ['diagnostic-assessment'])
            const turn = await runDiagnosticTurn(
              pending.topic,
              loadHistory(sessionId),
              pending.rounds,
              controller.signal,
              (delta) => trace?.thinking(delta)
            )
            if (turn.ready) {
              clearPendingDiagnostic(sessionId)
              if (turn.reply) {
                appendChatMessage(sessionId, 'assistant', turn.reply, null, 'text', trace.snapshot())
              }
              trace.step('学情已了解，开始生成课程')
              const result = await startLesson(
                pending.topic,
                createSender(),
                controller.signal,
                sessionId,
                turn.profile,
                trace
              )
              traceHandedOff = true
              trackController(result.sessionId, controller)
              const response: ConversationReply = {
                intent: 'LESSON',
                sessionId: result.sessionId,
                artifactId: result.artifactId,
                chapter: pending.topic,
                ...(turn.reply ? { reply: turn.reply } : {}),
              }
              reply(response)
              broadcastSessionUpdated(sessionId)
            } else {
              setPendingDiagnostic(sessionId, {
                topic: pending.topic,
                rounds: pending.rounds + 1,
              })
              appendChatMessage(sessionId, 'assistant', turn.reply, null, 'text', trace.snapshot())
              trace.finish()
              const response: ConversationReply = { intent: 'CHAT', sessionId, reply: turn.reply }
              reply(response)
              broadcastSessionUpdated(sessionId)
            }
            return
          }

          // 阶段二：无待摸底，先判断意图
          const history = sessionId ? loadHistory(sessionId) : []
          trace.step('理解你的问题，判断是否开课')
          const judgement = await judgeConversation(
            history,
            input.message,
            controller.signal,
            (delta) => trace?.thinking(delta)
          )

          if (judgement.intent === 'LESSON') {
            // 开课前先摸底：会话与用户消息已在入口处落库，直接提摸底问题（信息已足够时直接开课）
            trace.step('开课前先了解你的学习情况')
            emitSkills(trace, ['diagnostic-assessment'])
            const turn = await runDiagnosticTurn(
              input.message,
              loadHistory(sid),
              0,
              controller.signal,
              (delta) => trace?.thinking(delta)
            )
            if (turn.ready) {
              if (turn.reply) {
                appendChatMessage(sid, 'assistant', turn.reply, null, 'text', trace.snapshot())
              }
              trace.step('学情已了解，开始生成课程')
              const result = await startLesson(
                input.message,
                createSender(),
                controller.signal,
                sid,
                turn.profile,
                trace
              )
              traceHandedOff = true
              trackController(result.sessionId, controller)
              const response: ConversationReply = {
                intent: 'LESSON',
                sessionId: result.sessionId,
                artifactId: result.artifactId,
                chapter: input.message,
                ...(turn.reply ? { reply: turn.reply } : {}),
              }
              reply(response)
              broadcastSessionUpdated(sid)
            } else {
              setPendingDiagnostic(sid, { topic: input.message, rounds: 1 })
              appendChatMessage(sid, 'assistant', turn.reply, null, 'text', trace.snapshot())
              trace.finish()
              const response: ConversationReply = {
                intent: 'CHAT',
                sessionId: sid,
                reply: turn.reply,
              }
              reply(response)
            }
            return
          }

          // 普通对话（会话与用户消息已在入口处落库）
          trace.step('组织回复内容')
          appendChatMessage(sid, 'assistant', judgement.reply, null, 'text', trace.snapshot())
          trace.finish()
          const response: ConversationReply = {
            intent: 'CHAT',
            sessionId: sid,
            reply: judgement.reply,
          }
          reply(response)
          broadcastSessionUpdated(sid)
        } finally {
          // 还没交接到课程生成（或中途出错/被打断）时在这里收尾，避免页面一直停在“思考中”
          if (trace && !traceHandedOff) trace.finish()
          if (trackedSessionId) decPendingConversation(trackedSessionId)
          untrack()
        }
        return
      }
      case AgentClientMessage.interaction: {
        const event = InteractionInputSchema.parse(payload) as UserEvent
        assertSessionOwned(event.session_id)
        const controller = new AbortController()
        const untrack = trackController(event.session_id, controller)
        incPendingInteraction(event.session_id)
        const trace = createTrace(event.session_id)
        try {
          // 用户发言随请求带来，写入会话记录；刷新后问答成对恢复
          if (event.user_text) appendChatMessage(event.session_id, 'user', event.user_text)
          const result = await handleInteraction(event, createSender(), controller.signal, trace)
          trace.finish()
          reply(result)
          broadcastSessionUpdated(event.session_id)
        } finally {
          trace.finish()
          decPendingInteraction(event.session_id)
          untrack()
        }
        return
      }
      case AgentClientMessage.sessionState: {
        // 页面刷新后查询会话进行中状态，用于恢复生成中/回复等待态
        const input = SessionStateQuerySchema.parse(payload)
        assertSessionOwned(input.session_id)
        reply({
          session_id: input.session_id,
          streaming: isGenerating(input.session_id),
          pendingInteractions: getPendingInteractions(input.session_id),
          pendingConversations: getPendingConversations(input.session_id),
          pendingDiagnostic: Boolean(getPendingDiagnostic(input.session_id)),
          checkpoint_block_id: getSessionCheckpoint(input.session_id),
        })
        return
      }
      case AgentClientMessage.checkpoint: {
        if (!session_id) throw new LessonError('UNKNOWN', '缺少会话 ID')
        assertSessionOwned(session_id)
        const input = CheckpointNotifyPayloadSchema.parse(payload)
        void handleCheckpoint(session_id, input.block_id)
        reply(null)
        return
      }
      case AgentClientMessage.checkpointDone: {
        if (session_id) {
          assertSessionOwned(session_id)
          clearSessionCheckpoint(session_id)
        }
        reply(null)
        return
      }
      case AgentClientMessage.humanResponse: {
        const input = HumanResponsePayloadSchema.parse(payload)
        const waiter = humanWaiters.get(input.request_id)
        if (!waiter) {
          throw new LessonError('UNKNOWN', '提问已失效或已取消')
        }
        assertSessionOwned(waiter.sessionId)
        humanWaiters.delete(input.request_id)
        waiter.resolve(input.answer)
        reply(null)
        return
      }
      case AgentClientMessage.interrupt: {
        if (session_id) assertSessionOwned(session_id)
        const count = abortControllers(session_id ?? null)
        reply({ interrupted: count })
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
  const port = Number(process.env.AI_TUTOR_WS_PORT) || AGENT_WS_DEFAULT_PORT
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
          cancelAllHumans()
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
  if (disconnectTimer) {
    clearTimeout(disconnectTimer)
    disconnectTimer = null
  }
  cancelAllHumans()
  abortControllers(null)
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
