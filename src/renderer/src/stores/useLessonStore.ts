import { create } from 'zustand'
import { textToSpeech } from '@shared/utils/text'
import {
  releaseChatImagePreview,
  setChatImagePreview,
  type ChatImageItem,
} from '../utils/chatImageCache'
import type { ArtifactDTO, LearningSessionDTO } from '@shared/schemas/ipc'
import { isModelCallErrorCode } from '@shared/schemas/ipc'
import type { ChatImage } from '@shared/schemas/event.schema'
import type { ChatAttachmentPayload } from '../utils/chatAttachments'
import { audioQueue } from '../audio/audioQueue'
import { initialSessionId, isSessionWindow } from '../utils/windowParams'
import {
  readTraceOpen,
  writeTraceOpen,
  readTraceRowOpen,
  writeTraceRowOpen,
} from '../utils/chatTraceOpenState'
import { agentSocket } from '../agent/agentSocket'
import {
  AgentClientMessage,
  type AutoRetryPayload,
  type BtwDeltaPayload,
  type BtwMessage,
  type ChatDeltaPayload,
  type ChatTracePayload,
  type CompactReply,
  type CompactingPayload,
  type ConversationQueuePayload,
  type ConversationReply,
  type QueueMessage,
  type SessionState,
  type ChatTimelineItem,
  type SessionTokenUsage,
  type SessionUsageEventPayload,
  type TraceItem,
} from '@shared/schemas/agent.schema'

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  kind: 'text' | 'artifact' | 'compact'
  text: string
  artifactId?: string
  createdAt?: number
  // AI 回复的思考过程（步骤 / 思考内容），在消息上方以收起面板展示（旧消息兼容）
  trace?: TraceItem[]
  // 助手回复时间线：正文文本段与思考/工具日志按发生顺序交错
  timeline?: ChatTimelineItem[]
  // 本轮思考过程耗时（毫秒）
  traceMs?: number
  // AI 回复首字延迟（毫秒）
  ttftMs?: number
  // AI 回复输出 token 数与生成耗时（毫秒）
  outputTokens?: number
  durationMs?: number
  // 本条 AI 回复所使用的模型显示名称
  modelName?: string
  // 本条 AI 回复所使用的思考等级
  thinkingLevel?: string
  // 用户消息附带的图片（点击可查看大图），previewUrl 仅用于乐观消息本地缩略图
  images?: ChatImageItem[]
}

interface LessonState {
  sessionId: string | null
  // 当前会话（或新会话待创建时）绑定的工作空间 id，空串表示不在项目中工作
  workspaceId: string
  artifactId: string | null
  chapterInput: string
  // 当前对话关联的全部产物（一个对话可关联多个产物）
  sessionArtifacts: ArtifactDTO[]
  messages: ChatMessage[]
  sessions: LearningSessionDTO[]
  error: string | null
  errorCode: string | null
  errorRetryText: string | null
  // 普通对话意图识别/回复中
  chatThinking: boolean
  // 手动上下文压缩（/compact）进行中：期间不可 stop / interrupt
  compacting: boolean
  compactingMessage: string | null
  // 压缩进行中的真实阶段信息（阶段、重试次数、压缩前上下文占用）
  compactingInfo: CompactingPayload | null
  // 当前进行中 AI 回复的时间线（正文与思考/工具日志交错），进行中实时刷新，结束随消息落库
  chatTrace: { items: ChatTimelineItem[]; durationMs: number; running: boolean; traceKey: string } | null
  // 当前会话进行中 AI 回复的流式正文（未落库），结束后由落库消息接管
  streamingReply: { sessionId: string; text: string } | null
  // 当前会话的排队发言（回复进行中追加，最多 MAX_QUEUED_MESSAGES 条）
  conversationQueue: QueueMessage[]
  // 当前会话的 token 用量统计（底部输入框下方展示）
  tokenUsage: SessionTokenUsage | null
  // 当前会话正在进行的模型请求失败自动重试状态（尝试次数 / 最大次数）
  autoRetry: AutoRetryPayload | null
  // 当前会话的旁路问答消息（按时间升序）
  btwMessages: BtwMessage[]
  // 旁路问答面板是否展开
  btwPanelOpen: boolean
  // 旁路提问失败提示
  btwError: string | null
  // 对话区 AI 回复点读状态：loading=正在合成语音，playing=正在播放
  chatSpeech: { messageId: string; phase: 'loading' | 'playing' } | null
  speakChatMessage: (messageId: string, text: string) => Promise<void>
  stopChatSpeech: () => void
  loadSessions: () => Promise<void>
  // 刷新/重开页面后恢复上次打开的会话，并恢复进行中的回复等待状态
  restoreActiveSession: () => Promise<void>
  loadSession: (id: string) => Promise<void>
  // 服务端通知会话消息已更新（回复完成或停止/出错后已保存部分回复与思考过程）
  onSessionUpdated: (payload: { session_id: string }) => void
  // 服务端通知新会话首条消息已落库（不等回复就刷新会话列表并切到该会话）
  onSessionCreated: (payload: { session_id: string }) => void
  // 服务端推送进行中 AI 回复的思考过程快照
  onChatTrace: (payload: ChatTracePayload) => void
  // 服务端推送主对话流式正文增量
  onChatDelta: (payload: ChatDeltaPayload) => void
  // 服务端推送会话 token 用量变化（每轮模型回复完成或上下文变化时实时更新）
  onSessionUsage: (payload: SessionUsageEventPayload) => void
  // 主动刷新当前会话 token 用量（设置页修改压缩开关后同步底部 (auto) 标记）
  refreshSessionUsage: () => Promise<void>
  // 服务端推送模型请求自动重试状态（尝试次数 / 最大次数）
  onAutoRetry: (payload: AutoRetryPayload) => void
  // 会话最近一次 AI 回复状态变更（ing / success / error），实时更新左侧列表状态标记
  onSessionRunState: (payload: { session_id: string; state: LearningSessionDTO['replyState'] }) => void
  deleteSession: (id: string) => Promise<void>
  deleteSessions: (ids: string[]) => Promise<void>
  // 重命名会话并同步侧栏、资料库与当前会话标题
  renameSession: (sessionId: string, title: string) => Promise<void>
  // 会话置顶/取消置顶：成功后刷新会话列表以更新置顶排序
  setSessionPinned: (sessionId: string, pinned: boolean) => Promise<void>
  // 选择/解除当前对话绑定的工作空间（新会话暂存到首条消息创建时写入）
  selectWorkspace: (workspaceId: string) => Promise<void>
  newSession: () => void
  // 刷新当前会话关联的产物列表
  refreshSessionArtifacts: () => Promise<void>
  reset: () => void
  clearError: () => void
  retryError: () => Promise<void>
  sendConversation: (
    message: string,
    hidden?: boolean,
    images?: ChatImage[],
    editTargetMessageId?: string,
    imagePreviewUrls?: string[],
    attachments?: ChatAttachmentPayload[]
  ) => Promise<void>
  // 重新生成指定 AI 回复：删除该条及其后历史，用该回复之前的用户提问重新生成
  regenerateReply: (assistantMessageId: string, promptText: string) => Promise<void>
  // 终止当前正在进行的 AI 回复
  stopConversation: () => void
  // 手动触发上下文压缩（/compact）：先在服务端 stop 当前回复，再执行 Pi 压缩
  compactSession: () => Promise<void>
  // 服务端推送压缩状态变化
  onCompacting: (payload: CompactingPayload) => void
  // 服务端推送当前会话排队列表变化
  onConversationQueue: (payload: ConversationQueuePayload) => void
  // 回复进行中排队发言：服务端送达模型前不落库，可单条删除或清空
  enqueueConversation: (
    message: string,
    images?: ChatImage[],
    attachments?: ChatAttachmentPayload[]
  ) => Promise<void>
  removeQueuedMessage: (itemId: string) => Promise<void>
  clearConversationQueue: () => Promise<void>
  // 加载当前会话的旁路问答历史
  loadBtwMessages: (sessionId: string) => Promise<void>
  // 发起旁路提问：仅当前会话无进行中提问时允许
  sendBtw: (question: string) => Promise<void>
  // 服务端推送旁路消息状态变化（pending / done / error）
  onBtwUpdated: (payload: BtwMessage) => void
  // 服务端推送旁路回答的流式正文增量
  onBtwDelta: (payload: BtwDeltaPayload) => void
  openBtwPanel: () => void
  closeBtwPanel: () => void
}

const errorReset = {
  error: null,
  errorCode: null,
  errorRetryText: null,
} satisfies Partial<LessonState>

function extractErrorMessage(err: unknown): string {
  if (err instanceof Error) {
    const idx = err.message.lastIndexOf('Error: ')
    return idx >= 0 ? err.message.slice(idx + 7) : err.message
  }
  return '操作失败，请重试'
}

// 对话失败的提示条收口：模型调用失败的错误详情已在回复的思考过程（模型调用失败）里展示，
// 不再重复弹顶部提示条；其余错误保留提示条并带上错误码供区分操作
function describeConversationFailure(err: unknown): { error: string | null; errorCode: string | null } {
  const code = (err as { code?: string } | null)?.code ?? null
  if (isModelCallErrorCode(code)) return { error: null, errorCode: null }
  return { error: extractErrorMessage(err), errorCode: code }
}

let messageSeq = 0
// 单个会话允许排队发言的最大条数（与服务端保持一致）
const MAX_QUEUED_MESSAGES = 3
function nextMessageId(): string {
  return `m-${++messageSeq}`
}

// 按 id 合并旁路消息：已存在则替换，不存在则追加并按创建时间升序
function upsertBtwMessage(list: BtwMessage[], message: BtwMessage): BtwMessage[] {
  const index = list.findIndex((item) => item.id === message.id)
  if (index >= 0) {
    const next = list.slice()
    next[index] = message
    return next
  }
  return [...list, message].sort((a, b) => a.created_at - b.created_at)
}

// 会话内实时思考过程的稳定 key：按会话固定，切走再切回来仍能恢复展开态；落库后由消息 UUID 接管并迁移展开态
function liveTraceKey(sessionId: string): string {
  return `live-${sessionId}`
}

// 折叠行 key 规则与 ChatTrace 保持一致，供实时面板向落库消息迁移展开态
function traceRowKey(item: TraceItem, index: number, items: TraceItem[]): string | null {
  if (item.kind === 'tool') return `tool-${item.id}`
  if (item.kind === 'subagent') return `subagent-${item.id}`
  if (item.kind === 'error') return `error-${index}-${item.message}`
  if (item.kind === 'source' && items.findIndex((i) => i.kind === 'source') === index) {
    return `source-${index}`
  }
  return null
}

// 实时面板的展开态（外层与内层行）迁移到落库消息 id 对应的 key 下，保持同一轮展开状态连续
function migrateTraceOpenState(fromKey: string, toKey: string, items: ChatTimelineItem[]): void {
  if (!readTraceOpen(fromKey)) return
  writeTraceOpen(toKey, true)
  // 清掉实时 key，避免下一轮实时面板复用同一会话 key 时误展开
  writeTraceOpen(fromKey, false)
  // 展开态迁移只针对思考/工具项，正文文本段不参与行级状态持久化
  const traceItems = items.filter((item): item is TraceItem => item.kind !== 'text')
  traceItems.forEach((item, index) => {
    const rowKey = traceRowKey(item, index, traceItems)
    if (rowKey && readTraceRowOpen(fromKey, rowKey)) {
      writeTraceRowOpen(toKey, rowKey, true)
      writeTraceRowOpen(fromKey, rowKey, false)
    }
  })
}

// 本轮实时面板快照：session:updated 回拉会先清空 chatTrace，这里保留 key 与条目用于后续迁移
let liveTraceSnapshot: { traceKey: string; items: ChatTimelineItem[] } | null = null

// 把实时面板展开态迁移到落库消息 id，迁移后清空快照，保证幂等
function migrateLiveTraceToMessage(
  sessionId: string,
  messageId: string,
  fallback?: { traceKey: string; items: ChatTimelineItem[] } | null
): void {
  const fromKey = liveTraceSnapshot?.traceKey ?? fallback?.traceKey ?? liveTraceKey(sessionId)
  const items = liveTraceSnapshot?.items ?? fallback?.items ?? []
  migrateTraceOpenState(fromKey, messageId, items)
  liveTraceSnapshot = null
}

// 回拉消息后，把实时面板展开态迁移到最后一条带思考过程的 assistant 消息（本轮落库消息）
function migrateLiveTraceToMessages(sessionId: string, messages: ChatMessage[]): void {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]
    const hasTimeline = Boolean(message.timeline && message.timeline.length > 0)
    const hasTrace = Boolean(message.trace && message.trace.length > 0)
    if (message.role !== 'assistant' || (!hasTimeline && !hasTrace)) continue
    migrateLiveTraceToMessage(sessionId, message.id)
    return
  }
}

// 从数据库读取会话消息并转换成页面消息结构（消息 id 为库内 id）
async function fetchSessionMessages(sessionId: string): Promise<ChatMessage[] | null> {
  try {
    const dbMessages = await window.tutorApi.listSessionMessages(sessionId)
    return dbMessages.map((m) => ({
      id: m.id,
      role: m.role,
      kind: m.kind,
      text: m.content,
      artifactId: m.artifact_id ?? undefined,
      createdAt: m.created_at,
      ...(m.trace && m.trace.length > 0 ? { trace: m.trace, traceMs: m.trace_ms } : {}),
      ...(m.timeline && m.timeline.length > 0 ? { timeline: m.timeline } : {}),
      ttftMs: m.ttft_ms,
      outputTokens: m.output_tokens,
      durationMs: m.duration_ms,
      modelName: m.model_name,
      thinkingLevel: m.thinking_level,
      ...(m.images && m.images.length > 0 ? { images: m.images } : {}),
    }))
  } catch {
    return null
  }
}

// 当前打开的会话 ID 记入本地，页面刷新后自动恢复
const ACTIVE_SESSION_KEY = 'study.activeSessionId'
function rememberSession(id: string | null): void {
  // 独立会话窗口不写主窗口的最近会话记录，避免污染主窗口的恢复逻辑
  if (isSessionWindow) return
  try {
    if (id) localStorage.setItem(ACTIVE_SESSION_KEY, id)
    else localStorage.removeItem(ACTIVE_SESSION_KEY)
  } catch {
    // localStorage 不可用时忽略
  }
}

function artifactMessage(artifactId: string, title: string): ChatMessage {
  return {
    id: nextMessageId(),
    role: 'assistant',
    kind: 'artifact',
    text: title,
    artifactId,
    createdAt: Date.now(),
  }
}

// 当前这轮对话是否由用户主动点了停止（用于吞掉服务端返回的 INTERRUPTED 错误）
let conversationStopped = false
// 独立会话窗口仅在首次恢复时打开 URL 指定的会话，后续切页/新建会话不再重复固定
let sessionWindowRestored = false
// 新会话首条消息发出后等待服务端返回 session_id：期间到达的 session:created / chat:trace 可接管当前选中会话
let awaitingNewSession = false
// 对话轮次序号：发送新消息后让上一轮迟到的消息回拉失效
let turnSeq = 0
// 本轮乐观图片 id：主进程广播 session:updated、回拉落库消息后逐个释放本地预览缓存
let optimisticImageIds: string[] = []
// 当前会话的流式正文是否已收口：停止/完成/切换会话后置真，屏蔽随后到达的残留 chat:delta，避免流式气泡复活
let chatStreamClosed = true
// 已接收的最大正文增量序号：同一 seq 只追加一次，重复连接/重复推送到达的同一段增量直接丢弃
let lastChatDeltaSeq = 0

const buildLessonStore = () => create<LessonState>((set, get) => {
  // 对话区点读语音的请求序号：重复点击/切换消息时让过期的合成结果失效
  let chatSpeechToken = 0
  const stopChatSpeech = (): void => {
    chatSpeechToken++
    audioQueue.stopChatReply()
    if (get().chatSpeech) set({ chatSpeech: null })
  }

  // 发送/重新生成共用的成功收尾：挂载思考过程、按位置追加 AI 回复并刷新会话列表
  // 从本地乐观的用户消息平滑切换到落库消息 id：只替换 id，不重建消息对象，避免 id 变化时整行重挂/闪烁
  const replaceOptimisticUserId = (
    list: ChatMessage[],
    optimisticUserId: string,
    persistedUserId?: string
  ): ChatMessage[] => {
    if (!persistedUserId) return list
    const index = list.findIndex((m) => m.id === optimisticUserId)
    if (index < 0) return list
    const next = list.slice()
    next[index] = { ...next[index], id: persistedUserId }
    return next
  }

  const completeConversationReply = (
    res: ConversationReply,
    options: {
      beforeAppend?: (messages: ChatMessage[]) => ChatMessage[]
      traceFrom?: { messageId: string; trace?: TraceItem[]; timeline?: ChatTimelineItem[] }
    } = {}
  ): void => {
    awaitingNewSession = false
    // 后台会话完成时不要切换当前页面；仅当前选中的会话继续记入本地恢复位置
    if (get().sessionId === res.sessionId) rememberSession(res.sessionId)
    // 把进行中的思考过程随这条 AI 回复一起挂到消息上，并清掉实时面板
    const live = get().chatTrace
    const replyId = res.assistant_message_id ?? nextMessageId()
    // 重新生成时把被替换消息的思考面板展开态迁移到新消息 id
    if (options.traceFrom) {
      const { messageId, trace, timeline } = options.traceFrom
      const fallbackTimeline =
        timeline && timeline.length > 0
          ? timeline
          : (trace ?? []).map((item) => item)
      migrateTraceOpenState(
        messageId,
        replyId,
        fallbackTimeline.length > 0 ? fallbackTimeline : (live?.items ?? [])
      )
    }
    // 实时面板展开态迁移到落库消息 id（成功路径已知消息 id，快照与当前面板二选一）
    migrateLiveTraceToMessage(res.sessionId, replyId, live && live.items.length > 0 ? live : null)
    // 非当前会话的回复只刷新会话列表，不改动当前页面的消息与等待态
    if (get().sessionId !== res.sessionId) {
      void get().loadSessions()
      return
    }
    chatStreamClosed = true
    set((state) => {
      const base = options.beforeAppend
        ? options.beforeAppend(state.messages)
        : state.messages
      // 若 session:updated 回拉已先拿到落库消息（含思考过程），不再重复追加
      if (base.some((m) => m.id === replyId)) {
        return { chatThinking: false, chatTrace: null, streamingReply: null }
      }
      return {
        chatThinking: false,
        chatTrace: null,
        streamingReply: null,
        messages: [
          ...base,
          {
            id: replyId,
            role: 'assistant',
            kind: 'text',
            text: res.reply,
            createdAt: Date.now(),
            ...(live && live.items.length > 0
              ? { timeline: live.items, traceMs: live.durationMs }
              : {}),
          },
        ],
      }
    })
    void get().loadSessions()
  }

  // 发送/重新生成共用的失败收尾：停止静默、否则提示错误，并回拉已落库的部分回复
  const finalizeConversationFailure = (
    err: unknown,
    targetSessionId: string | null,
    seq: number
  ): void => {
    const stopped = conversationStopped
    conversationStopped = false
    awaitingNewSession = false
    chatStreamClosed = true
    set({
      chatThinking: false,
      chatTrace: null,
      streamingReply: null,
      // 用户主动停止：静默收尾，不弹错误提示
      ...(stopped ? {} : describeConversationFailure(err)),
    })
    // 停止/报错后主进程会把已生成的部分正文与思考过程落库并广播 session:updated；
    // 这里再兜底回拉一次消息，确保部分回复与思考过程展示出来
    const sid = targetSessionId ?? get().sessionId
    if (sid) {
      void fetchSessionMessages(sid).then((dbMessages) => {
        if (turnSeq !== seq || get().sessionId !== sid) return
        if (dbMessages && dbMessages.length > 0) {
          migrateLiveTraceToMessages(sid, dbMessages)
          set({ messages: dbMessages })
        }
      })
    }
  }

  return {
    sessionId: null,
    workspaceId: '',
    artifactId: null,
    chapterInput: '',
    sessionArtifacts: [],
    messages: [],
    sessions: [],
    error: null,
    errorCode: null,
    errorRetryText: null,
    chatThinking: false,
    compacting: false,
    compactingMessage: null,
    compactingInfo: null,
    conversationQueue: [],
    chatTrace: null,
    streamingReply: null,
    chatSpeech: null,
    tokenUsage: null,
    autoRetry: null,
    btwMessages: [],
    btwPanelOpen: false,
    btwError: null,

    // 点击对话区 AI 回复下方的喇叭按钮：按需合成并播放这条回复的语音，再点一次停止
    speakChatMessage: async (messageId, text) => {
      if (get().chatSpeech?.messageId === messageId) {
        stopChatSpeech()
        return
      }
      stopChatSpeech()
      const spoken = textToSpeech(text).trim()
      if (!spoken) return
      const token = chatSpeechToken
      set({ chatSpeech: { messageId, phase: 'loading' } })
      try {
        const audio = await window.tutorApi.speak(spoken, null)
        if (token !== chatSpeechToken) return
        audioQueue.playChatReply(
          messageId,
          { ...audio, source: 'temp' },
          {
            // 开始播放：旋转 → 喇叭播放态
            onStart: () => {
              if (token !== chatSpeechToken) return
              set({ chatSpeech: { messageId, phase: 'playing' } })
            },
            // 播完/被停止：自动还原为普通喇叭
            onEnd: () => {
              if (token !== chatSpeechToken) return
              set((state) =>
                state.chatSpeech?.messageId === messageId && state.chatSpeech.phase === 'playing'
                  ? { chatSpeech: null }
                  : state
              )
            },
          }
        )
      } catch {
        if (token !== chatSpeechToken) return
        set({
          chatSpeech: null,
          error: '语音暂时没合成出来，不影响看文字，点「重试语音」再试一次',
          errorCode: 'TTS_FAILED',
          errorRetryText: spoken,
        })
      }
    },

    stopChatSpeech: () => {
      stopChatSpeech()
    },

    loadSessions: async () => {
      try {
        const sessions = await window.tutorApi.listSessions()
        set({ sessions })
      } catch {
        // 会话列表加载失败不影响主流程
      }
    },

    restoreActiveSession: async () => {
      if (get().sessionId) return
      // 独立会话窗口：固定打开 URL 指定的会话，不读取主窗口记录的最近会话
      if (isSessionWindow) {
        if (sessionWindowRestored) return
        sessionWindowRestored = true
        const pinnedId = initialSessionId
        if (!pinnedId) return
        await get().loadSessions()
        if (!get().sessions.some((s) => s.id === pinnedId)) return
        await get().loadSession(pinnedId)
        return
      }
      let id: string | null = null
      try {
        id = localStorage.getItem(ACTIVE_SESSION_KEY)
      } catch {
        id = null
      }
      await get().loadSessions()
      if (!id) return
      if (!get().sessions.some((s) => s.id === id)) {
        rememberSession(null)
        return
      }
      await get().loadSession(id)
    },

    onSessionUpdated: (payload) => {
      const state = get()
      if (!state.sessionId) return
      if (payload.session_id !== state.sessionId) {
        // 后台会话处理结束：刷新会话列表以更新未读标记（侧栏未读小点）
        void get().loadSessions()
        return
      }
      const sid = payload.session_id
      const seq = turnSeq
      // 本轮已收口：回拉完成前的残留增量不再拼接，避免落库后流式气泡复活
      chatStreamClosed = true
      // 回复完成或停止/出错后已保存部分回复与思考过程：以数据库为准回拉消息并刷新 token 用量
      void (async () => {
        const [dbMessages, tokenUsage] = await Promise.all([
          fetchSessionMessages(sid),
          window.tutorApi.getSessionUsage(sid).catch(() => null),
        ])
        if (turnSeq !== seq || get().sessionId !== sid) return
        if (dbMessages) {
          // 停止/异常终止时 chatTrace 已清空，靠模块级快照把展开态迁移到本轮落库消息
          migrateLiveTraceToMessages(sid, dbMessages)
          set({
            messages: dbMessages,
            chatThinking: false,
            chatTrace: null,
            streamingReply: null,
            autoRetry: null,
            ...(tokenUsage ? { tokenUsage } : {}),
          })
          // 落库消息里的 images 已带持久化 id，释放本轮乐观图片的本地预览缓存
          for (const id of optimisticImageIds) releaseChatImagePreview(id)
          optimisticImageIds = []
        } else {
          set({
            chatThinking: false,
            chatTrace: null,
            streamingReply: null,
            autoRetry: null,
            ...(tokenUsage ? { tokenUsage } : {}),
          })
        }
        void get().loadSessions()
        void get().refreshSessionArtifacts()
        // 当前会话已在眼前：清除未读标记（库内与本地列表同步清零，侧栏不显示未读点）
        void window.tutorApi.markSessionRead(sid).catch(() => undefined)
        set((prev) => ({
          sessions: prev.sessions.map((item) =>
            item.id === sid && item.unread_at !== 0 ? { ...item, unread_at: 0 } : item,
          ),
        }))
      })()
    },

    onSessionCreated: (payload) => {
      const state = get()
      // 只接收当前新会话流程创建的会话：用户已切到其他会话或等待目标已失效时忽略，避免抢占当前页面
      if (state.sessionId || !awaitingNewSession) return
      awaitingNewSession = false
      rememberSession(payload.session_id)
      // 新会话还没有旁路问答，切换时清空上一会话的旁路状态与压缩态
      set({
        sessionId: payload.session_id,
        tokenUsage: null,
        autoRetry: null,
        btwMessages: [],
        btwPanelOpen: false,
        btwError: null,
        compacting: false,
        compactingMessage: null,
        compactingInfo: null,
      })
      void get().loadSessions()
    },

    onChatTrace: (payload) => {
      const state = get()
      // 仅等待新会话流程中（事件竞态）允许由 trace 接管会话 id，避免实时面板一直空白；
      // 其余情况忽略空会话或非当前会话的迟到事件（如已删除会话的迟到 trace）
      if (awaitingNewSession && payload.session_id !== state.sessionId) {
        awaitingNewSession = false
        rememberSession(payload.session_id)
        set({ sessionId: payload.session_id, chatThinking: true })
        void get().loadSessions()
      } else if (!state.sessionId || payload.session_id !== state.sessionId) {
        return
      }
      const traceKey = get().chatTrace?.traceKey ?? liveTraceKey(payload.session_id)
      // 同步记录本轮实时面板快照，供落库后迁移展开态
      liveTraceSnapshot = { traceKey, items: payload.items }
      set({
        chatTrace: {
          items: payload.items,
          durationMs: payload.duration_ms,
          running: payload.running,
          traceKey,
        },
      })
    },

    onChatDelta: (payload) => {
      const state = get()
      // 只接收当前会话进行中的正文增量：空会话、后台会话与已收口轮次的迟到事件直接忽略；
      // 与旁路问答 onBtwDelta 一致：服务端已按 50ms 合并推送，这里直接把这批增量追加到流式正文
      if (!state.sessionId || payload.session_id !== state.sessionId) return
      if (!state.chatThinking || chatStreamClosed) return
      if (!payload.delta) return
      // 只接受更新的增量：同一 seq 或更早的迟到增量说明已重复接收，丢弃避免正文重复拼接
      if (payload.seq <= lastChatDeltaSeq) return
      lastChatDeltaSeq = payload.seq
      const sessionId = payload.session_id
      const delta = payload.delta
      set((prev) => ({
        streamingReply:
          prev.streamingReply && prev.streamingReply.sessionId === sessionId
            ? { sessionId, text: prev.streamingReply.text + delta }
            : { sessionId, text: delta },
      }))
    },

    onSessionUsage: (payload) => {
      if (get().sessionId !== payload.session_id) return
      set({ tokenUsage: payload.usage })
    },

    refreshSessionUsage: async () => {
      const sid = get().sessionId
      if (!sid) return
      try {
        const usage = await window.tutorApi.getSessionUsage(sid)
        if (get().sessionId === sid) set({ tokenUsage: usage })
      } catch {
        // 刷新用量失败不影响当前会话
      }
    },

    onAutoRetry: (payload) => {
      if (get().sessionId !== payload.session_id) return
      if (!payload.running) {
        set({ autoRetry: null })
        return
      }
      set({ autoRetry: payload })
    },

    onSessionRunState: (payload) => {
      // 只更新左侧会话列表里的状态标记，不切换当前页面
      set((state) => ({
        sessions: state.sessions.map((item) =>
          item.id === payload.session_id ? { ...item, replyState: payload.state } : item
        ),
      }))
    },

    loadSession: async (id) => {
      // 切会话只停止本地播放，不中断后台会话的生成任务（否则切回来生成状态就没了）
      stopChatSpeech()
      awaitingNewSession = false
      chatStreamClosed = true
      turnSeq++
      liveTraceSnapshot = null
      // 切换会话先清空旁路问答状态与压缩态（压缩属于上一会话，不能阻塞其他会话发言）
      set({
        btwMessages: [],
        btwPanelOpen: false,
        btwError: null,
        compacting: false,
        compactingMessage: null,
        compactingInfo: null,
        conversationQueue: [],
        streamingReply: null,
        autoRetry: null,
      })
      try {
        const detail = await window.tutorApi.getSession(id)
        if (!detail) {
          rememberSession(null)
          return
        }
        const chapterText = detail.subject
          ? `${detail.subject} ${detail.chapter}`
          : detail.chapter
        const [dbMessages, tokenUsage] = await Promise.all([
          window.tutorApi.listSessionMessages(id),
          window.tutorApi.getSessionUsage(id).catch(() => null),
        ])
        // 聊天内容完全以数据库为准：不再伪造本地用户发言（产物入口用界面卡片表示）
        const messages: ChatMessage[] =
          dbMessages.length > 0
            ? dbMessages.map((m) => ({
                id: m.id,
                role: m.role,
                kind: m.kind,
                text: m.content,
                artifactId: m.artifact_id ?? undefined,
                createdAt: m.created_at,
                ...(m.trace && m.trace.length > 0
                  ? { trace: m.trace, traceMs: m.trace_ms }
                  : {}),
                ...(m.timeline && m.timeline.length > 0 ? { timeline: m.timeline } : {}),
                ttftMs: m.ttft_ms,
                outputTokens: m.output_tokens,
                durationMs: m.duration_ms,
                modelName: m.model_name,
                thinkingLevel: m.thinking_level,
                ...(m.images && m.images.length > 0 ? { images: m.images } : {}),
              }))
            : detail.artifact_id
              ? [artifactMessage(detail.artifact_id, chapterText)]
              : []
        const sessionArtifacts = detail.artifacts ?? []
        const activeArtifactId =
          detail.artifact_id || sessionArtifacts[sessionArtifacts.length - 1]?.id || null
        set({
          sessionId: detail.id,
          workspaceId: detail.workspace_id ?? '',
          artifactId: activeArtifactId,
          chapterInput: chapterText,
          sessionArtifacts,
          error: null,
          errorCode: null,
          errorRetryText: null,
          chatThinking: false,
          chatTrace: null,
          streamingReply: null,
          messages,
          tokenUsage,
        })
        rememberSession(detail.id)
        // 打开会话即视为已读：清库内未读并同步本地列表（去掉侧栏未读点）
        if (detail.unread_at > 0) {
          void window.tutorApi.markSessionRead(detail.id).catch(() => undefined)
          set((state) => ({
            sessions: state.sessions.map((item) =>
              item.id === detail.id ? { ...item, unread_at: 0 } : item,
            ),
          }))
        }
        // 会话切换完成后拉取该会话的旁路问答历史
        void get().loadBtwMessages(detail.id)
        // 恢复进行中的回复等待态（刷新页后继续接收思考过程事件、等待后台回复完成）
        try {
          const state = await agentSocket.request<SessionState>(
            AgentClientMessage.sessionState,
            { session_id: detail.id },
            detail.id
          )
          if (get().sessionId !== detail.id) return
          // 该会话仍在压缩上下文：恢复压缩态，继续阻塞发言并展示压缩动画
          if (state.compacting) {
            set({ compacting: true, compactingMessage: '正在压缩上下文，不可中断…' })
          }
          // 恢复该会话尚未送达的排队发言与自动重试状态
          set({
            conversationQueue: state.queue ?? [],
            autoRetry: state.autoRetry?.running
              ? {
                  session_id: detail.id,
                  running: true,
                  attempt: state.autoRetry.attempt,
                  max_attempts: state.autoRetry.max_attempts,
                  delay_ms: state.autoRetry.delay_ms,
                  error_message: state.autoRetry.error_message,
                }
              : null,
          })
          // 运行中或排队中：恢复等待态；若后台已有思考过程快照，一并恢复实时面板
          const running =
            state.streaming || state.pendingConversations > 0 || Boolean(state.active_trace?.running)
          if (running && !get().chatThinking) {
            const activeTrace = state.active_trace
            // 该会话仍在生成：重新接收流式正文增量（只展示刷新后的后续增量）
            chatStreamClosed = false
            lastChatDeltaSeq = 0
            if (activeTrace && activeTrace.running) {
              const traceKey = liveTraceKey(detail.id)
              liveTraceSnapshot = { traceKey, items: activeTrace.items }
              set({
                chatThinking: true,
                chatTrace: {
                  items: activeTrace.items,
                  durationMs: activeTrace.duration_ms,
                  running: activeTrace.running,
                  traceKey,
                },
              })
            } else {
              set({ chatThinking: true })
            }
          }
        } catch {
          // 状态查询失败不影响阅读已有内容
        }
      } catch (err) {
        set({ error: extractErrorMessage(err), errorCode: null })
      }
    },

    deleteSession: async (id) => {
      await get().deleteSessions([id])
    },

    renameSession: async (sessionId, title) => {
      const next = title.trim()
      await window.tutorApi.renameSession(sessionId, next)
      set((state) => ({
        sessions: state.sessions.map((item) =>
          item.id === sessionId ? { ...item, chapter: next } : item,
        ),
        chapterInput: state.sessionId === sessionId ? next : state.chapterInput,
      }))
    },

    setSessionPinned: async (sessionId, pinned) => {
      await window.tutorApi.setSessionPinned(sessionId, pinned)
      await get().loadSessions()
    },

    deleteSessions: async (ids) => {
      if (ids.length === 0) return
      try {
        await window.tutorApi.deleteSessions(ids)
        if (get().sessionId && ids.includes(get().sessionId as string)) {
          get().newSession()
        }
        await get().loadSessions()
      } catch (err) {
        set({ error: extractErrorMessage(err), errorCode: null })
      }
    },

    newSession: () => {
      rememberSession(null)
      stopChatSpeech()
      awaitingNewSession = false
      chatStreamClosed = true
      turnSeq++
      liveTraceSnapshot = null
      set({
        ...errorReset,
        sessionId: null,
        workspaceId: '',
        artifactId: null,
        chapterInput: '',
        sessionArtifacts: [],
        messages: [],
        chatThinking: false,
        chatTrace: null,
        streamingReply: null,
        compacting: false,
        compactingMessage: null,
        compactingInfo: null,
        conversationQueue: [],
        tokenUsage: null,
        autoRetry: null,
        btwMessages: [],
        btwPanelOpen: false,
        btwError: null,
      })
    },

    selectWorkspace: async (workspaceId) => {
      const prev = get().workspaceId
      if (workspaceId === prev) return
      const sid = get().sessionId
      // 当前会话已有有效用户发言时，不在原会话上改绑工作空间，改为在目标工作空间新开会话并跳转
      const hasValidUtterance = get().messages.some(
        (message) =>
          message.role === 'user' &&
          (message.text.trim().length > 0 || (message.images?.length ?? 0) > 0),
      )
      if (hasValidUtterance) {
        get().newSession()
        set({ workspaceId })
        return
      }
      set({ workspaceId })
      // 新会话尚未创建：先记在本地，首条消息创建会话时一并写入
      if (!sid) return
      try {
        await window.tutorApi.setSessionWorkspace(sid, workspaceId)
      } catch (err) {
        if (get().sessionId === sid) {
          set({ workspaceId: prev, error: extractErrorMessage(err), errorCode: null })
        }
      }
    },

    refreshSessionArtifacts: async () => {
      const sid = get().sessionId
      if (!sid) return
      try {
        const detail = await window.tutorApi.getSession(sid)
        if (detail && get().sessionId === sid) {
          set({ sessionArtifacts: detail.artifacts ?? [] })
        }
      } catch {
        // 刷新产物列表失败不影响主流程
      }
    },

    reset: () => {
      get().newSession()
    },

    clearError: () => set(errorReset),

    retryError: async () => {
      const { errorCode, errorRetryText } = get()
      set(errorReset)
      if (errorCode === 'TTS_FAILED' && errorRetryText) {
        await get().speakChatMessage('tts-retry', errorRetryText)
      }
    },

    stopConversation: () => {
      const { sessionId, chatThinking, compacting } = get()
      // 压缩期间禁止 stop / interrupt，避免打断 Pi 的压缩流程
      if (!chatThinking || compacting) return
      conversationStopped = true
      // 本轮已停止：丢弃流式气泡并屏蔽残留增量，等 session:updated 回拉已落库的部分正文
      chatStreamClosed = true
      if (get().streamingReply) set({ streamingReply: null })
      agentSocket.interrupt(sessionId ?? null)
    },

    compactSession: async () => {
      const { sessionId, compacting } = get()
      if (!sessionId || compacting) return
      // 压缩会先按 stop 逻辑中止进行中的回复，标记静默收尾避免误弹打断提示
      conversationStopped = true
      // 压缩前先收口流式正文：已生成的部分正文由服务端落库后经 session:updated 回拉接管
      chatStreamClosed = true
      set({
        compacting: true,
        compactingMessage: '正在压缩上下文，不可中断…',
        compactingInfo: null,
        streamingReply: null,
        ...errorReset,
      })
      stopChatSpeech()
      try {
        await agentSocket.request<CompactReply>(
          AgentClientMessage.compact,
          { session_id: sessionId },
          sessionId
        )
        conversationStopped = false
        // 压缩期间用户可能已切到其他会话：只在仍处于该会话时更新界面状态，避免误清其他会话的思考态
        if (get().sessionId === sessionId) {
          set({
            compacting: false,
            compactingMessage: null,
            compactingInfo: null,
            chatThinking: false,
            streamingReply: null,
            ...errorReset,
          })
        }
        // 压缩记录（/compact 气泡与压缩数据卡片）已由服务端落库，主动回拉一次保证展示
        const seq = turnSeq
        const dbMessages = await fetchSessionMessages(sessionId)
        if (get().sessionId === sessionId && turnSeq === seq && dbMessages) {
          migrateLiveTraceToMessages(sessionId, dbMessages)
          set({ messages: dbMessages })
        }
      } catch (err) {
        conversationStopped = false
        if (get().sessionId !== sessionId) return
        set({
          compacting: false,
          compactingMessage: null,
          compactingInfo: null,
          error: extractErrorMessage(err),
          errorCode: null,
        })
      }
    },

    onCompacting: (payload) => {
      if (get().sessionId !== payload.session_id) return
      // 结束状态由 compactSession 请求结果收尾，避免广播先到导致压缩卡片提前消失
      if (!payload.running) return
      set({
        compacting: true,
        compactingMessage: payload.message ?? '正在压缩上下文，不可中断…',
        compactingInfo: payload,
      })
    },

    onConversationQueue: (payload) => {
      const state = get()
      if (state.sessionId !== payload.session_id) return
      const nextIds = new Set(payload.items.map((item) => item.id))
      // 有条目离开排队（送达模型或主动删除）：静默回拉消息，送达的用户消息此时才落库出现
      const removed = state.conversationQueue.some((item) => !nextIds.has(item.id))
      set({ conversationQueue: payload.items })
      if (!removed) return
      const prevIds = new Set(state.messages.map((m) => m.id))
      const sid = payload.session_id
      const seq = turnSeq
      void (async () => {
        const dbMessages = await fetchSessionMessages(sid)
        if (!dbMessages || get().sessionId !== sid || turnSeq !== seq) return
        migrateLiveTraceToMessages(sid, dbMessages)
        // 排队消息送达触发分段落库：新落库的 assistant 消息接管此前流式正文，流式气泡从新一段继续拼接
        const segmentPersisted = dbMessages.some(
          (m) => m.role === 'assistant' && !prevIds.has(m.id)
        )
        // 分段落库后由落库消息接管：清空流式气泡，后续新一段增量重新开始拼接
        set(
          segmentPersisted
            ? { messages: dbMessages, streamingReply: null }
            : { messages: dbMessages }
        )
      })()
    },

    enqueueConversation: async (message, images, attachments) => {
      const { sessionId, chatThinking, conversationQueue } = get()
      if (!sessionId || !chatThinking) return
      if (conversationQueue.length >= MAX_QUEUED_MESSAGES) {
        set({
          error: `排队发言最多 ${MAX_QUEUED_MESSAGES} 条，请等待当前回复或先删除`,
          errorCode: null,
        })
        return
      }
      try {
        const res = await agentSocket.request<{ session_id: string; items: QueueMessage[] }>(
          AgentClientMessage.conversationQueueAdd,
          {
            session_id: sessionId,
            message,
            ...(images?.length ? { images } : {}),
            ...(attachments?.length ? { attachments } : {}),
          },
          sessionId
        )
        if (get().sessionId !== sessionId) return
        set({ conversationQueue: res.items, ...errorReset })
      } catch (err) {
        set({ error: extractErrorMessage(err), errorCode: null })
      }
    },

    removeQueuedMessage: async (itemId) => {
      const { sessionId } = get()
      if (!sessionId) return
      try {
        const res = await agentSocket.request<{ session_id: string; items: QueueMessage[] }>(
          AgentClientMessage.conversationQueueRemove,
          { session_id: sessionId, item_id: itemId },
          sessionId
        )
        if (get().sessionId !== sessionId) return
        set({ conversationQueue: res.items })
      } catch (err) {
        set({ error: extractErrorMessage(err), errorCode: null })
      }
    },

    clearConversationQueue: async () => {
      const { sessionId } = get()
      if (!sessionId) return
      try {
        const res = await agentSocket.request<{ session_id: string; items: QueueMessage[] }>(
          AgentClientMessage.conversationQueueClear,
          { session_id: sessionId },
          sessionId
        )
        if (get().sessionId !== sessionId) return
        set({ conversationQueue: res.items })
      } catch (err) {
        set({ error: extractErrorMessage(err), errorCode: null })
      }
    },

    loadBtwMessages: async (sessionId) => {
      try {
        const res = await agentSocket.request<{ messages: BtwMessage[] }>(
          AgentClientMessage.btwList,
          { session_id: sessionId },
          sessionId
        )
        // 请求期间用户已切走会话时丢弃结果，避免串到其他会话
        if (get().sessionId !== sessionId) return
        set({ btwMessages: res.messages })
      } catch {
        // 旁路历史加载失败不影响主对话阅读
      }
    },

    sendBtw: async (question) => {
      const { sessionId, btwMessages } = get()
      if (!sessionId) return
      // 同一会话仅允许一条进行中的旁路提问，前端先行拦截
      if (btwMessages.some((item) => item.status === 'pending')) return
      const trimmed = question.trim()
      if (!trimmed) return
      set({ btwError: null })
      try {
        const res = await agentSocket.request<{ message: BtwMessage }>(
          AgentClientMessage.btwSend,
          { session_id: sessionId, question: trimmed },
          sessionId
        )
        if (get().sessionId !== sessionId) return
        set((state) => ({
          btwMessages: upsertBtwMessage(state.btwMessages, res.message),
          btwPanelOpen: true,
        }))
      } catch (err) {
        if (get().sessionId !== sessionId) return
        // 失败只记录错误，不清空已有旁路消息
        set({ btwError: extractErrorMessage(err) })
      }
    },

    onBtwUpdated: (payload) => {
      if (get().sessionId !== payload.session_id) return
      set((state) => ({ btwMessages: upsertBtwMessage(state.btwMessages, payload) }))
    },

    onBtwDelta: (payload) => {
      if (get().sessionId !== payload.session_id) return
      set((state) => ({
        btwMessages: state.btwMessages.map((item) =>
          item.id === payload.id ? { ...item, answer: item.answer + payload.delta } : item
        ),
      }))
    },

    openBtwPanel: () => set({ btwPanelOpen: true }),
    closeBtwPanel: () => set({ btwPanelOpen: false }),

    // 普通对话入口：发送消息并等待回复，回复完成后把思考过程挂到消息上
    sendConversation: async (
      message,
      hidden = false,
      images,
      editTargetMessageId,
      imagePreviewUrls,
      attachments
    ) => {
      const { sessionId, chatThinking } = get()
      if (chatThinking) return
      conversationStopped = false
      turnSeq++
      const seq = turnSeq
      stopChatSpeech()
      // 新一轮开始：重新接收流式正文增量
      chatStreamClosed = false
      lastChatDeltaSeq = 0
      // 本地乐观用户消息的临时 id：拿到服务端返回的落库消息 id 后替换，后续编辑历史消息才能定位到库内记录
      const optimisticUserId = nextMessageId()
      // 乐观图片：登记本地预览 URL，让刚发出的消息立即显示缩略图
      const optimisticImages: ChatImageItem[] | undefined = imagePreviewUrls?.length
        ? imagePreviewUrls.map((url, index) => {
            const id = `pending-${optimisticUserId}-${index}`
            setChatImagePreview(id, url)
            return { id, name: `图片 ${index + 1}`, previewUrl: url }
          })
        : undefined
      if (optimisticImages) {
        optimisticImageIds.push(...optimisticImages.map((image) => image.id))
      }
      set((state) => {
        // 编辑重发时先本地截断目标消息及其后历史，乐观展示替换后的用户发言
        const editIndex = editTargetMessageId
          ? state.messages.findIndex((m) => m.id === editTargetMessageId)
          : -1
        const base = editIndex >= 0 ? state.messages.slice(0, editIndex) : state.messages
        return {
          chatThinking: true,
          chatTrace: null,
          streamingReply: null,
          ...errorReset,
          messages: hidden
            ? state.messages
            : [
                ...base,
                {
                  id: optimisticUserId,
                  role: 'user',
                  kind: 'text',
                  text: message,
                  ...(optimisticImages ? { images: optimisticImages } : {}),
                  createdAt: Date.now(),
                },
              ],
        }
      })
      // 已有会话都续在当前会话的模型上下文里，新会话不传由服务端新建
      const targetSessionId = sessionId
      if (!targetSessionId) awaitingNewSession = true
      try {
        const res = await agentSocket.request<ConversationReply>(
          AgentClientMessage.conversationSend,
          {
            session_id: targetSessionId,
            message,
            hidden,
            ...(!targetSessionId && get().workspaceId ? { workspace_id: get().workspaceId } : {}),
            ...(images?.length ? { images } : {}),
            ...(attachments?.length ? { attachments } : {}),
            ...(editTargetMessageId ? { edit_target_message_id: editTargetMessageId } : {}),
          },
          targetSessionId
        )
        // 服务端落库后的用户消息 id（隐藏消息不落库）：平滑替换本地临时 id，消息被移除时说明已被历史截断
        const persistedUserId = hidden ? undefined : res.user_message_id
        completeConversationReply(res, {
          beforeAppend: (list) =>
            replaceOptimisticUserId(list, optimisticUserId, persistedUserId),
        })
      } catch (err) {
        finalizeConversationFailure(err, targetSessionId, seq)
      }
    },

    // 重新生成指定 AI 回复：删除该条及其后历史，用该回复之前的用户提问重新生成
    regenerateReply: async (assistantMessageId, promptText) => {
      const { sessionId, chatThinking } = get()
      if (chatThinking) return
      conversationStopped = false
      turnSeq++
      const seq = turnSeq
      stopChatSpeech()
      // 记录被替换消息的思考过程，删除后用于把展开态迁移到新消息 id
      const retriedMessage = get().messages.find((m) => m.id === assistantMessageId)
      const retryTrace = retriedMessage?.trace
      const retryTimeline = retriedMessage?.timeline
      // 新一轮开始：重新接收流式正文增量
      chatStreamClosed = false
      lastChatDeltaSeq = 0
      set((state) => {
        const retryIndex = state.messages.findIndex((m) => m.id === assistantMessageId)
        // 本地乐观：删除该条 AI 回复及其后全部消息，不新增用户气泡
        const base = retryIndex >= 0 ? state.messages.slice(0, retryIndex) : state.messages
        return {
          chatThinking: true,
          chatTrace: null,
          streamingReply: null,
          ...errorReset,
          messages: base,
        }
      })
      const targetSessionId = sessionId
      try {
        const res = await agentSocket.request<ConversationReply>(
          AgentClientMessage.conversationSend,
          {
            session_id: targetSessionId,
            message: promptText,
            regenerate_from_message_id: assistantMessageId,
          },
          targetSessionId
        )
        completeConversationReply(res, {
          traceFrom: {
            messageId: assistantMessageId,
            trace: retryTrace,
            timeline: retryTimeline,
          },
        })
      } catch (err) {
        finalizeConversationFailure(err, targetSessionId, seq)
      }
    },
  }
})

// 开发态 HMR 会重新求值本模块：复用同一 store 实例，避免旧监听闭包写旧 store、界面读新 store 导致实时思考过程不更新
type LessonStore = ReturnType<typeof buildLessonStore>
const hotData = import.meta.hot?.data as { useLessonStore?: LessonStore } | undefined
export const useLessonStore: LessonStore = hotData?.useLessonStore ?? buildLessonStore()
if (import.meta.hot) import.meta.hot.data.useLessonStore = useLessonStore
