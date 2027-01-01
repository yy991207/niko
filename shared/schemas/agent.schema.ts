import { z } from 'zod'
import { ChatImageSchema } from './event.schema'

// Agent 服务与页面之间的 WebSocket 契约：JSON 文本帧控制/事件，二进制帧预留给后续语音输入（电话模式）

export const AGENT_WS_DEFAULT_PORT = 17321
export const AGENT_WS_PROTOCOL = 1

// 服务端 -> 客户端（事件名与旧 IPC 推送同名，便于前端平滑迁移）
export const AgentServerEvent = {
  hello: 'hello',
  response: 'response',
  sessionUpdated: 'session:updated',
  // 新会话首条消息：会话已提前落库，页面据此立即刷新会话列表并切到该会话（不等回复）
  sessionCreated: 'session:created',
  // AI 回复进行中的“思考过程”快照（步骤 / 思考内容 / 工具调用等）
  chatTrace: 'chat:trace',
  // 主对话流式正文增量（服务端约 50ms 合并一次后推送）
  chatDelta: 'chat:delta',
  // 会话级 token 用量更新（每轮模型回复完成或上下文变化时推送）
  sessionUsage: 'session:usage',
  // 会话最近一次 AI 回复状态（ing / success / error），用于左侧会话列表展示
  sessionRunState: 'session:run-state',
  // 旁路问答（/btw）消息新增或状态变化（pending / done / error）时推送
  btwUpdated: 'btw:updated',
  // 旁路问答流式正文增量
  btwDelta: 'btw:delta',
  // 手动上下文压缩（/compact）状态广播：压缩期间不可被 interrupt 打断
  compacting: 'compacting',
  // 模型请求失败后的自动重试状态广播（含当前第几次 / 最大次数）
  autoRetry: 'auto-retry',
  // 回复进行中的排队发言列表变化（加入 / 送达 / 删除 / 清空 / 停止放弃）
  conversationQueue: 'conversation:queue',
} as const

// 客户端 -> 服务端
export const AgentClientMessage = {
  conversationSend: 'conversation:send',
  sessionState: 'session:state',
  interrupt: 'interrupt',
  ping: 'ping',
  btwList: 'btw:list',
  btwSend: 'btw:send',
  compact: 'compact',
  conversationQueueAdd: 'conversation:queue-add',
  conversationQueueRemove: 'conversation:queue-remove',
  conversationQueueClear: 'conversation:queue-clear',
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

// 大模型原始文本增量（主对话 scope=chat）
export const AgentTextDeltaPayloadSchema = z.object({
  delta: z.string(),
  scope: z.enum(['chat']),
})
export type AgentTextDeltaPayload = z.infer<typeof AgentTextDeltaPayloadSchema>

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

// 条目首次产生时的 epoch 毫秒时间戳，原地更新不改写
const TimestampField = { atMs: z.number().optional() }

// AI 回复过程的“思考过程”条目：步骤说明 / 模型思考内容（累计文本）/ 带进度的执行项 /
// 普通工具调用 / 子 agent / 网页来源 / 错误
// 新增类型保持向后兼容：旧数据可通过校验
export const TraceItemSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('step'), text: z.string(), ...TimestampField }),
  z.object({ kind: z.literal('thinking'), text: z.string(), ...TimestampField }),
  z.object({
    kind: z.literal('progress'),
    text: z.string(),
    current: z.number(),
    total: z.number(),
    ...TimestampField,
  }),
  z.object({
    kind: z.literal('tool'),
    id: z.string(),
    name: z.string(),
    args: z.string().optional(),
    status: TraceToolStatusSchema,
    output: z.string().optional(),
    error: z.string().optional(),
    durationMs: z.number().optional(),
    ...TimestampField,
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
    ...TimestampField,
  }),
  z.object({
    kind: z.literal('source'),
    title: z.string().optional(),
    url: z.string(),
    ...TimestampField,
  }),
  z.object({
    kind: z.literal('error'),
    message: z.string(),
    detail: z.string().optional(),
    ...TimestampField,
  }),
])
export type TraceItem = z.infer<typeof TraceItemSchema>

// 用户中断回复时写入思考过程的固定错误项文案：渲染层据此把结束状态显示为「处理被中断」
export const INTERRUPTED_TRACE_MESSAGE = '已打断当前回答'

// 助手回复时间线条目：正文文本段与思考/工具项按实际发生顺序交错保存
export const ChatTimelineTextSchema = z.object({
  kind: z.literal('text'),
  text: z.string(),
  ...TimestampField,
})
export const ChatTimelineItemSchema = z.union([TraceItemSchema, ChatTimelineTextSchema])
export type ChatTimelineItem = z.infer<typeof ChatTimelineItemSchema>
export const ChatTimelineSnapshotSchema = z.object({
  items: z.array(ChatTimelineItemSchema),
  duration_ms: z.number(),
})
export type ChatTimelineSnapshot = z.infer<typeof ChatTimelineSnapshotSchema>

// 进行中的回复时间线快照：随正文/步骤/思考增量更新，running=false 表示本轮已结束
export const ChatTracePayloadSchema = z.object({
  session_id: z.string(),
  items: z.array(ChatTimelineItemSchema),
  duration_ms: z.number(),
  running: z.boolean(),
})
export type ChatTracePayload = z.infer<typeof ChatTracePayloadSchema>

// 主对话流式正文增量：服务端合并后按会话推送，页面拼接为流式气泡，落库后由消息接管
export const ChatDeltaPayloadSchema = z.object({
  session_id: z.string(),
  delta: z.string(),
  // 本轮主对话流式增量的递增序号（从 1 开始）：前端据此丢弃重复/乱序到达的同一段增量
  seq: z.number().int().positive(),
})
export type ChatDeltaPayload = z.infer<typeof ChatDeltaPayloadSchema>

// 附件载荷：本地文件传绝对路径，资料库产物传 SQLite 虚拟路径
const ChatAttachmentPayloadSchema = z
  .object({
    name: z.string().min(1),
    data_base64: z.string().min(1).optional(),
    path: z.string().min(1).optional(),
    size: z.number().optional(), // 本地文件字节数，仅用于展示大小标签
  })
  .refine((value) => Boolean(value.data_base64 || value.path), {
    message: '附件需要提供 data_base64 或 path',
  })

// 普通对话入口：发送消息给主对话 Agent
export const ConversationSendPayloadSchema = z.object({
  session_id: z.string().nullable().optional(),
  // 新会话创建时绑定工作空间（空串/不传表示不在项目中工作）
  workspace_id: z.string().optional(),
  message: z.string().trim().min(1),
  // 界面操作回传等内部消息：只交给模型，不写入聊天记录也不显示用户气泡
  hidden: z.boolean().optional(),
  // 随消息发送给模型的内联图片（base64，不落库）
  images: z.array(ChatImageSchema).max(5).optional(),
  // 非图片附件：路径直传，主进程只拼路径与读取方式清单
  attachments: z.array(ChatAttachmentPayloadSchema).max(5).optional(),
  // 编辑历史用户消息后重发：截断该条及其后所有历史，并重置 Pi 会话上下文
  edit_target_message_id: z.string().optional(),
  // 重新生成/重试指定 assistant 消息：删除该条及其后消息，不新增用户消息，直接用之前的用户消息文本重发
  regenerate_from_message_id: z.string().optional(),
})
export type ConversationSendPayload = z.infer<typeof ConversationSendPayloadSchema>

export const ConversationReplySchema = z.object({
  intent: z.literal('CHAT'),
  sessionId: z.string(),
  reply: z.string(),
  // 落库后的消息 id，用于页面同步本地消息 id
  user_message_id: z.string().optional(),
  assistant_message_id: z.string().optional(),
})
export type ConversationReply = z.infer<typeof ConversationReplySchema>

// 会话进行中状态查询（页面刷新后恢复生成/回复等待态）
export const SessionStateQuerySchema = z.object({
  session_id: z.string().min(1),
})

// 会话当前进行中的思考过程快照：切回运行中的会话时用于立即恢复实时面板
export const SessionStateTraceSchema = ChatTracePayloadSchema.omit({ session_id: true })

export const SessionStateSchema = z.object({
  session_id: z.string(),
  streaming: z.boolean(),
  pendingConversations: z.number(),
  active_trace: SessionStateTraceSchema.nullable().optional(),
  // 该会话是否正在压缩上下文（切回压缩中的会话时恢复阻塞与压缩态）
  compacting: z.boolean().optional(),
  // 该会话当前排队发言（刷新/切回会话时恢复排队区展示）
  queue: z.array(z.lazy(() => QueueMessageSchema)).optional(),
  // 该会话当前是否在自动重试模型请求（刷新/切回会话时恢复重试提示）
  autoRetry: z
    .object({
      running: z.boolean(),
      attempt: z.number().int().min(0),
      max_attempts: z.number().int().min(1),
      delay_ms: z.number().optional(),
      error_message: z.string().optional(),
    })
    .nullable()
    .optional(),
})
export type SessionState = z.infer<typeof SessionStateSchema>

// 排队发言项：回复进行中追加的消息，等 Pi 在下一次模型/工具调用前注入
// 仅返回 id 与展示文本，图片与附件留在服务端内存中直到送达
const QueueMessageSchema = z.object({
  id: z.string(),
  text: z.string(),
})
export type QueueMessage = z.infer<typeof QueueMessageSchema>

// 排队列表变化事件载荷：某会话最新的排队项（按先后顺序）
export const ConversationQueuePayloadSchema = z.object({
  session_id: z.string(),
  items: z.array(QueueMessageSchema),
})
export type ConversationQueuePayload = z.infer<typeof ConversationQueuePayloadSchema>

// 加入排队发言：回复进行中追加一条用户消息（btw 旁路问答不走排队）
export const ConversationQueueAddPayloadSchema = z.object({
  session_id: z.string().min(1),
  message: z.string().trim().min(1),
  images: z.array(ChatImageSchema).max(5).optional(),
  attachments: z.array(ChatAttachmentPayloadSchema).max(5).optional(),
})
export type ConversationQueueAddPayload = z.infer<typeof ConversationQueueAddPayloadSchema>

// 删除单条排队发言
export const ConversationQueueRemovePayloadSchema = z.object({
  session_id: z.string().min(1),
  item_id: z.string().min(1),
})
export type ConversationQueueRemovePayload = z.infer<
  typeof ConversationQueueRemovePayloadSchema
>

// 清空某会话的全部排队发言
export const ConversationQueueClearPayloadSchema = z.object({
  session_id: z.string().min(1),
})
export type ConversationQueueClearPayload = z.infer<typeof ConversationQueueClearPayloadSchema>

// 会话级 token 用量统计（用于底部输入框下方的用量提示，来源为 Pi 会话记录）
export const SessionTokenUsageSchema = z.object({
  input_tokens: z.number(),
  output_tokens: z.number(),
  cache_read_tokens: z.number(),
  cache_write_tokens: z.number(),
  // 最近一次请求的缓存命中率（百分比），无缓存数据时为空
  cache_hit_rate: z.number().nullable(),
  // 当前上下文 token 数与占用率，压缩后无新回复时可能为空
  context_tokens: z.number().nullable(),
  context_window: z.number(),
  context_percent: z.number().nullable(),
  // 自动上下文压缩阈值（百分比），未开启自动压缩时为空
  auto_compact_threshold: z.number().nullable(),
})
export type SessionTokenUsage = z.infer<typeof SessionTokenUsageSchema>

// token 用量事件载荷：会话 id + 最新统计
export const SessionUsageEventPayloadSchema = z.object({
  session_id: z.string(),
  usage: SessionTokenUsageSchema,
})
export type SessionUsageEventPayload = z.infer<typeof SessionUsageEventPayloadSchema>

// 旁路问答消息：与主会话绑定、独立于主对话历史，仅保存纯文本问答
export const BtwMessageStatusSchema = z.enum(['pending', 'done', 'error'])
export const BtwMessageSchema = z.object({
  id: z.string(),
  session_id: z.string(),
  question: z.string(),
  answer: z.string(),
  status: BtwMessageStatusSchema,
  created_at: z.number(),
})
export type BtwMessage = z.infer<typeof BtwMessageSchema>

// 旁路问答流式正文增量：按消息 id 增量推送，页面拼接展示
export const BtwDeltaPayloadSchema = z.object({
  id: z.string(),
  session_id: z.string(),
  delta: z.string(),
})
export type BtwDeltaPayload = z.infer<typeof BtwDeltaPayloadSchema>

// 查询某会话的旁路问答历史
export const BtwListQuerySchema = z.object({
  session_id: z.string().min(1),
})

// 手动触发上下文压缩（/compact）：无附加参数，仅指定会话
export const CompactPayloadSchema = z.object({
  session_id: z.string().min(1),
})
export type CompactPayload = z.infer<typeof CompactPayloadSchema>

// 压缩状态事件：running=true 表示压缩进行中，不可中断
export const CompactingPayloadSchema = z.object({
  session_id: z.string(),
  running: z.boolean(),
  message: z.string().optional(),
  // 压缩阶段：preparing=准备，summarizing=生成摘要，retrying=等待重试
  phase: z.enum(['preparing', 'summarizing', 'retrying']).optional(),
  // 摘要生成失败后的重试信息
  attempt: z.number().optional(),
  maxAttempts: z.number().optional(),
  delayMs: z.number().optional(),
  // 压缩前真实上下文数据（来自 Pi getContextUsage）
  contextTokens: z.number().nullable().optional(),
  contextWindow: z.number().optional(),
})
export type CompactingPayload = z.infer<typeof CompactingPayloadSchema>

// 模型请求失败后的自动重试状态：running=true 时前端展示第 attempt/max_attempts 次重试
export const AutoRetryPayloadSchema = z.object({
  session_id: z.string(),
  running: z.boolean(),
  attempt: z.number().int().min(0),
  max_attempts: z.number().int().min(1),
  delay_ms: z.number().optional(),
  error_message: z.string().optional(),
})
export type AutoRetryPayload = z.infer<typeof AutoRetryPayloadSchema>

// 压缩消息落库内容：kind='compact' 的 assistant 消息 content 存此 JSON，供前端渲染压缩卡片
const CompactUsageSchema = z.object({
  input: z.number(),
  output: z.number(),
  totalTokens: z.number(),
})
export const CompactMessageDataSchema = z.object({
  tokensBefore: z.number(),
  tokensAfter: z.number().optional(),
  summary: z.string().optional(),
  usage: CompactUsageSchema.optional(),
  durationMs: z.number().optional(),
})
export type CompactMessageData = z.infer<typeof CompactMessageDataSchema>

// 手动压缩完成返回
export const CompactReplySchema = z.object({
  session_id: z.string(),
  tokensBefore: z.number(),
  estimatedTokensAfter: z.number().optional(),
  summary: z.string().optional(),
  usage: CompactUsageSchema.optional(),
  durationMs: z.number().optional(),
})
export type CompactReply = z.infer<typeof CompactReplySchema>

// 发起旁路提问：服务端取主会话最近 3 轮上下文 + 旁路历史回答
export const BtwSendPayloadSchema = z.object({
  session_id: z.string().min(1),
  question: z.string().trim().min(1).max(10000),
})
export type BtwSendPayload = z.infer<typeof BtwSendPayloadSchema>

// 预留：语音输入与电话模式（后续实现）
// 客户端 -> 服务端：voice:start / voice:chunk（二进制帧）/ voice:end
export const AgentVoiceMessage = {
  voiceStart: 'voice:start',
  voiceEnd: 'voice:end',
} as const
