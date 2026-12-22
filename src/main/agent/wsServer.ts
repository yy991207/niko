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
import { appendChatMessage, createChatSession, listSessionMessages } from '../services/library'
import { logger } from '../logger'

// Agent WebSocket 服务：页面与 Agent 服务的统一通信通道（流式输出、human-in-loop、打断）
// 只监听本机回环地址，端口可用环境变量 AI_TUTOR_WS_PORT 覆盖

let wss: WebSocketServer | null = null
const clients = new Set<WebSocket>()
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

// human-in-loop 检查点：下发 human:request 并挂起，收到 human:response 后继续
async function handleCheckpoint(sessionId: string, blockId: string): Promise<void> {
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
  if (answer === 'CONTINUE') return
  // RETRY：复用 CHECKPOINT_RETRY 交互（换说法重讲并生成语音、写入聊天）
  const controller = new AbortController()
  const untrack = trackController(sessionId, controller)
  try {
    const event: UserEvent = {
      session_id: sessionId,
      chapter: '',
      active_block_id: blockId,
      event_type: 'CHECKPOINT_RETRY',
      payload: {},
    }
    const result = await handleInteraction(event, createSender(), controller.signal)
    broadcast({
      type: AgentServerEvent.humanResult,
      session_id: sessionId,
      payload: { request_id: requestId, result },
    })
  } catch (err) {
    broadcast({
      type: AgentServerEvent.humanResult,
      session_id: sessionId,
      payload: { request_id: requestId, error: toErrorPayload(err) },
    })
  } finally {
    untrack()
  }
}

async function routeMessage(ws: WebSocket, raw: string): Promise<void> {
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
      }
      case AgentClientMessage.conversationSend: {
        // 普通对话入口：判定意图；是开课先走学情摸底（diagnostic-assessment 技能），摸底完成后再生成课程
        const input = ConversationSendPayloadSchema.parse(payload)
        const controller = new AbortController()
        const untrack = trackController(input.session_id ?? '__new__', controller)
        const loadHistory = (sid: string): { role: 'user' | 'assistant'; content: string }[] =>
          listSessionMessages(sid)
            .filter((m) => m.kind === 'text')
            .map((m) => ({ role: m.role, content: m.content }))
        try {
          const sessionId = input.session_id ?? null
          const pending = sessionId ? getPendingDiagnostic(sessionId) : undefined

          // 阶段一：摸底进行中，本轮是学生对摸底问题的回答
          if (pending && sessionId) {
            appendChatMessage(sessionId, 'user', input.message)
            const turn = await runDiagnosticTurn(
              pending.topic,
              loadHistory(sessionId),
              pending.rounds,
              controller.signal
            )
            if (turn.ready) {
              clearPendingDiagnostic(sessionId)
              if (turn.reply) appendChatMessage(sessionId, 'assistant', turn.reply)
              const result = await startLesson(
                pending.topic,
                createSender(),
                controller.signal,
                sessionId,
                turn.profile
              )
              trackController(result.sessionId, controller)
              const response: ConversationReply = {
                intent: 'LESSON',
                sessionId: result.sessionId,
                artifactId: result.artifactId,
                chapter: pending.topic,
                ...(turn.reply ? { reply: turn.reply } : {}),
              }
              reply(response)
            } else {
              setPendingDiagnostic(sessionId, {
                topic: pending.topic,
                rounds: pending.rounds + 1,
              })
              appendChatMessage(sessionId, 'assistant', turn.reply)
              const response: ConversationReply = { intent: 'CHAT', sessionId, reply: turn.reply }
              reply(response)
            }
            return
          }

          // 阶段二：无待摸底，先判断意图
          const history = sessionId ? loadHistory(sessionId) : []
          const judgement = await judgeConversation(history, input.message, controller.signal)

          if (judgement.intent === 'LESSON') {
            // 开课前先摸底：复用或创建纯聊天会话，提摸底问题（信息已足够时直接开课）
            const sid = sessionId ?? createChatSession(input.message)
            appendChatMessage(sid, 'user', input.message)
            const turn = await runDiagnosticTurn(
              input.message,
              loadHistory(sid),
              0,
              controller.signal
            )
            if (turn.ready) {
              if (turn.reply) appendChatMessage(sid, 'assistant', turn.reply)
              const result = await startLesson(
                input.message,
                createSender(),
                controller.signal,
                sid,
                turn.profile
              )
              trackController(result.sessionId, controller)
              const response: ConversationReply = {
                intent: 'LESSON',
                sessionId: result.sessionId,
                artifactId: result.artifactId,
                chapter: input.message,
                ...(turn.reply ? { reply: turn.reply } : {}),
              }
              reply(response)
            } else {
              setPendingDiagnostic(sid, { topic: input.message, rounds: 1 })
              appendChatMessage(sid, 'assistant', turn.reply)
              const response: ConversationReply = {
                intent: 'CHAT',
                sessionId: sid,
                reply: turn.reply,
              }
              reply(response)
            }
            return
          }

          // 普通对话
          const sid = sessionId ?? createChatSession(input.message)
          appendChatMessage(sid, 'user', input.message)
          appendChatMessage(sid, 'assistant', judgement.reply)
          const response: ConversationReply = {
            intent: 'CHAT',
            sessionId: sid,
            reply: judgement.reply,
          }
          reply(response)
        } finally {
          untrack()
        }
        return
      }
      case AgentClientMessage.interaction: {
        const event = InteractionInputSchema.parse(payload) as UserEvent
        const controller = new AbortController()
        const untrack = trackController(event.session_id, controller)
        try {
          const result = await handleInteraction(event, createSender(), controller.signal)
          reply(result)
        } finally {
          untrack()
        }
        return
      }
      case AgentClientMessage.checkpoint: {
        if (!session_id) throw new LessonError('UNKNOWN', '缺少会话 ID')
        const input = CheckpointNotifyPayloadSchema.parse(payload)
        void handleCheckpoint(session_id, input.block_id)
        reply(null)
        return
      }
      case AgentClientMessage.humanResponse: {
        const input = HumanResponsePayloadSchema.parse(payload)
        const waiter = humanWaiters.get(input.request_id)
        if (!waiter) {
          throw new LessonError('UNKNOWN', '提问已失效或已取消')
        }
        humanWaiters.delete(input.request_id)
        waiter.resolve(input.answer)
        reply(null)
        return
      }
      case AgentClientMessage.interrupt: {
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
  wss.on('connection', (ws) => {
    clients.add(ws)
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
      logger.info('WS', '页面连接已断开', { clients: clients.size })
      if (clients.size === 0) {
        cancelAllHumans()
        abortControllers(null)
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
  cancelAllHumans()
  abortControllers(null)
  for (const ws of clients) {
    ws.close()
  }
  clients.clear()
  wss?.close()
  wss = null
}
