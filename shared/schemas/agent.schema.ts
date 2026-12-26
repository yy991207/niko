import { z } from 'zod'
import { ChatImageSchema } from './event.schema'

// Agent 服务与页面之间的 WebSocket 契约：JSON 文本帧控制/事件，二进制帧预留给后续语音输入（电话模式）

export const AGENT_WS_DEFAULT_PORT = 17321
export const AGENT_WS_PROTOCOL = 1

// 服务端 -> 客户端（事件名与旧 IPC 推送同名，便于前端平滑迁移）
export const AgentServerEvent = {
  hello: 'hello',
  response: 'response',
  lessonTextDelta: 'lesson:text-delta',
  lessonBlockReady: 'lesson:block-ready',
  lessonAudioReady: 'lesson:audio-ready',
  lessonStreamEnd: 'lesson:stream-end',
  lessonError: 'lesson:error',
  interactionStage: 'lesson:interaction-stage',
  humanRequest: 'human:request',
  humanCancel: 'human:cancel',
  humanResult: 'human:result',
  sessionUpdated: 'session:updated',
  // 新会话首条消息：会话已提前落库，页面据此立即刷新会话列表并切到该会话（不等意图判定/回复）
  sessionCreated: 'session:created',
  // AI 回复进行中的“思考过程”快照（步骤 / 技能调用 / 思考内容）
  chatTrace: 'chat:trace',
} as const

// 客户端 -> 服务端
export const AgentClientMessage = {
  lessonStart: 'lesson:start',
  conversationSend: 'conversation:send',
  interaction: 'teaching:handle-event',
  humanResponse: 'human:response',
  checkpoint: 'lesson:checkpoint',
  // 学生已处理完检查点（继续听课/跳过或完成复述），清掉落库的待恢复检查点
  checkpointDone: 'lesson:checkpoint-done',
  sessionState: 'session:state',
  interrupt: 'interrupt',
  ping: 'ping',
} as const

// 通用消息信封：请求带 id，服务端回 response；事件为单向下行
export const AgentEnvelopeSchema = z.object({
  type: z.string().min(1),
  id: z.string().optional(),
  session_id: z.string().nullable().optional(),
  payload: z.unknown().optional(),
})
export type AgentEnvelope = z.infer<typeof AgentEnvelopeSchema>

// 服务端统一返回：ok=true 带 result，ok=false 带 error
export const AgentResponseSchema = z.object({
  type: z.literal(AgentServerEvent.response),
  id: z.string().nullable(),
  ok: z.boolean(),
  result: z.unknown().optional(),
  error: z.object({ code: z.string(), message: z.string() }).optional(),
})

// 大模型原始文本增量（课程生成 scope=lesson，答疑/讲题 scope=interaction）
export const AgentTextDeltaPayloadSchema = z.object({
  delta: z.string(),
  scope: z.enum(['lesson', 'interaction']),
})
export type AgentTextDeltaPayload = z.infer<typeof AgentTextDeltaPayloadSchema>

// 执行进度：current/total（如已生成卡片数 / 目录卡片总数、已合成音频段数 / 总段数）
export const TraceProgressSchema = z.object({
  current: z.number(),
  total: z.number(),
})
export type TraceProgress = z.infer<typeof TraceProgressSchema>

// 工具 / 子 agent 的执行状态
export const TraceToolStatusSchema = z.enum(['running', 'success', 'error'])
export type TraceToolStatus = z.infer<typeof TraceToolStatusSchema>

// 子 agent 内部工具调用（仅记录真实拿到的工具信息）
export const TraceSubagentToolSchema = z.object({
  name: z.string(),
  status: TraceToolStatusSchema,
  output: z.string().optional(),
})
export type TraceSubagentTool = z.infer<typeof TraceSubagentToolSchema>

// AI 回复过程的“思考过程”条目：步骤说明 / 调用的技能（可带执行进度）/ 模型思考内容（累计文本）/ 带进度的执行项 /
// 普通工具调用 / 子 agent / 网页来源 / 错误
// 新增类型保持向后兼容：旧数据只有前四类，仍可通过校验
export const TraceItemSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('step'), text: z.string() }),
  z.object({
    kind: z.literal('skill'),
    name: z.string(),
    label: z.string(),
    progress: TraceProgressSchema.optional(),
  }),
  z.object({ kind: z.literal('thinking'), text: z.string() }),
  z.object({ kind: z.literal('progress'), text: z.string(), current: z.number(), total: z.number() }),
  z.object({
    kind: z.literal('tool'),
    id: z.string(),
    name: z.string(),
    args: z.string().optional(),
    status: TraceToolStatusSchema,
    output: z.string().optional(),
    error: z.string().optional(),
    durationMs: z.number().optional(),
  }),
  z.object({
    kind: z.literal('subagent'),
    id: z.string(),
    agent: z.string().optional(),
    task: z.string().optional(),
    model: z.string().optional(),
    runId: z.string().optional(),
    status: TraceToolStatusSchema,
    durationMs: z.number().optional(),
    tools: z.array(TraceSubagentToolSchema).optional(),
    output: z.string().optional(),
    error: z.string().optional(),
  }),
  z.object({ kind: z.literal('source'), title: z.string().optional(), url: z.string() }),
  z.object({ kind: z.literal('error'), message: z.string(), detail: z.string().optional() }),
])
export type TraceItem = z.infer<typeof TraceItemSchema>

// 进行中的思考过程快照：随步骤/技能/思考增量更新，running=false 表示本轮已结束
export const ChatTracePayloadSchema = z.object({
  session_id: z.string(),
  items: z.array(TraceItemSchema),
  duration_ms: z.number(),
  running: z.boolean(),
})
export type ChatTracePayload = z.infer<typeof ChatTracePayloadSchema>

// human-in-loop：Agent 主动向人提问并挂起等待回答
export const HumanAnswerSchema = z.enum(['CONTINUE', 'RETRY'])
export type HumanAnswer = z.infer<typeof HumanAnswerSchema>

export const HumanRequestPayloadSchema = z.object({
  request_id: z.string(),
  kind: z.literal('checkpoint'),
  block_id: z.string(),
  prompt: z.string(),
  options: z.array(z.object({ key: HumanAnswerSchema, label: z.string() })),
})
export type HumanRequestPayload = z.infer<typeof HumanRequestPayloadSchema>

export const HumanResponsePayloadSchema = z.object({
  request_id: z.string(),
  answer: HumanAnswerSchema,
})
export type HumanResponsePayload = z.infer<typeof HumanResponsePayloadSchema>

export const HumanCancelPayloadSchema = z.object({
  request_id: z.string(),
  reason: z.string(),
})

// human:response 为 RETRY 时，服务端处理完重讲后回推的结果
export const HumanResultPayloadSchema = z.object({
  request_id: z.string(),
  result: z.unknown().optional(),
  error: z.object({ code: z.string(), message: z.string() }).optional(),
})
export type HumanResultPayload = z.infer<typeof HumanResultPayloadSchema>

// 普通对话入口：由 Agent 判断是开课还是普通对话（空会话/纯聊天会话发送消息）
export const ConversationSendPayloadSchema = z.object({
  session_id: z.string().nullable().optional(),
  message: z.string().trim().min(1),
  // 界面操作回传等内部消息：只交给模型，不写入聊天记录也不显示用户气泡
  hidden: z.boolean().optional(),
  // 随消息发送给模型的内联图片（base64，不落库）
  images: z.array(ChatImageSchema).max(5).optional(),
  // 编辑历史用户消息后重发：截断该条及其后所有历史，并重置 Pi 会话上下文
  edit_target_message_id: z.string().optional(),
})
export type ConversationSendPayload = z.infer<typeof ConversationSendPayloadSchema>

export const ConversationReplySchema = z.discriminatedUnion('intent', [
  z.object({
    intent: z.literal('LESSON'),
    sessionId: z.string(),
    artifactId: z.string(),
    // 实际开课的章节/主题（摸底多轮后仍以首条开课请求为准）
    chapter: z.string().optional(),
    // 摸底完成时的确认语（可选），课程开始前先展示在学生消息之后
    reply: z.string().optional(),
    // 本轮用户消息与 AI 回复在数据库里的消息 id：页面用它替换本地临时 id，后续编辑历史消息才能定位到库内记录
    user_message_id: z.string().optional(),
    assistant_message_id: z.string().optional(),
  }),
  z.object({
    intent: z.literal('CHAT'),
    sessionId: z.string(),
    reply: z.string(),
    // 同 LESSON：落库后的消息 id，用于页面同步本地消息 id
    user_message_id: z.string().optional(),
    assistant_message_id: z.string().optional(),
  }),
])
export type ConversationReply = z.infer<typeof ConversationReplySchema>

// 开课前学情摸底档案：用于适配应试导向的课程内容
export const StudentProfileSchema = z.object({
  level: z.string(),
  goal: z.string(),
  examGoal: z.string(),
  focus: z.string(),
  summary: z.string(),
})
export type StudentProfile = z.infer<typeof StudentProfileSchema>

// 页面通知服务端「课程播放到了检查点」，由服务端下发 human:request
export const CheckpointNotifyPayloadSchema = z.object({
  block_id: z.string().min(1),
})

// 会话进行中状态查询（页面刷新后恢复生成/回复等待态）
export const SessionStateQuerySchema = z.object({
  session_id: z.string().min(1),
})

export const SessionStateSchema = z.object({
  session_id: z.string(),
  streaming: z.boolean(),
  pendingInteractions: z.number(),
  pendingConversations: z.number(),
  // 刷新前停住的检查点卡片，页面据此重新拉起检查点横幅
  checkpoint_block_id: z.string(),
})
export type SessionState = z.infer<typeof SessionStateSchema>

// 预留：语音输入与电话模式（后续实现）
// 客户端 -> 服务端：voice:start / voice:chunk（二进制帧）/ voice:end
export const AgentVoiceMessage = {
  voiceStart: 'voice:start',
  voiceEnd: 'voice:end',
} as const
