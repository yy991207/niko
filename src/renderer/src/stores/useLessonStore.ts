import { create } from 'zustand'
import { textToSpeech } from '@shared/utils/text'
import type {
  ArtifactDetailDTO,
  ArtifactDTO,
  AudioReadyPayload,
  InteractionResult,
  InteractionStagePayload,
  LearningSessionDTO,
  LessonBlock,
  LessonErrorPayload,
  UserEvent,
} from '@shared/schemas/ipc'
import { firstContentBlockId, type InteractiveQuizBlock } from '@shared/schemas/lesson.schema'
import type { ChatImage } from '@shared/schemas/event.schema'
import { audioQueue } from '../audio/audioQueue'
import type { NarrationSegment } from '@shared/schemas/lesson.schema'
import { useSettingsStore } from './useSettingsStore'
import { agentSocket } from '../agent/agentSocket'
import {
  AgentClientMessage,
  type ChatTracePayload,
  type ConversationReply,
  type HumanRequestPayload,
  type HumanResultPayload,
  type SessionState,
  type TraceItem,
} from '@shared/schemas/agent.schema'

// 会写入聊天区的交互回复类型
const CHAT_KINDS = new Set([
  'EXPLANATION',
  'FEEDBACK_CORRECT',
  'FEEDBACK_WRONG',
  'HINT',
  'PACE_ACK',
  'REPLAY',
])

export interface QuizAnswerState {
  selected: 'A' | 'B' | 'C' | 'D'
  correct: boolean
}

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  kind: 'text' | 'artifact'
  text: string
  artifactId?: string
  createdAt?: number
  // AI 回复的思考过程（步骤 / 技能调用 / 思考内容），在消息上方以收起面板展示
  trace?: TraceItem[]
  // 本轮思考过程耗时（毫秒）
  traceMs?: number
}

interface LessonState {
  sessionId: string | null
  artifactId: string | null
  chapterInput: string
  blocks: LessonBlock[]
  narration: NarrationSegment[]
  variants: Record<string, InteractiveQuizBlock>
  answers: Record<string, QuizAnswerState>
  // 已达变式题轮次上限的题目（不再生成新变式题，引导看解析去错题本）
  limitReached: Record<string, boolean>
  activeBlockId: string | null
  activeSection: string | null
  openArtifactId: string | null
  // 当前对话关联的全部产物（一个对话可关联多个产物）
  sessionArtifacts: ArtifactDTO[]
  // 正在右侧预览的非当前学习产物详情（只读预览）
  previewArtifactDetail: ArtifactDetailDTO | null
  messages: ChatMessage[]
  sessions: LearningSessionDTO[]
  streaming: boolean
  error: string | null
  errorCode: string | null
  errorBlockId: string | null
  errorRetryText: string | null
  mastered: boolean
  audioPlaying: boolean
  audioPaused: boolean
  // 正在向主进程拉取整课预生成音频（刷新/重进课程后手动开播时展示加载态）
  courseAudioLoading: boolean
  // 本次课程是否已收到过课程音频推送（生成结束仍没收到时据此补拉整课音频开播）
  courseAudioReceived: boolean
  interactionStage: 'text' | 'voice' | null
  playbackRate: number
  canResumeCourse: boolean
  autoPlayCountdown: number | null
  // 知识点检查点（human-in-loop）：Agent 发 human:request 后挂起，等学生回答
  checkpoint: { blockId: string; requestId: string } | null
  // 费曼挑战：学生听懂了，随机邀请他用自己的话复述知识点
  feynman: { blockId: string } | null
  // 本次课程是否还没开始自动播放（等首段音频到达后再起倒计时）
  awaitingAutoPlay: boolean
  // 答题页状态：右侧面板切换到答题模式，一次一道题
  quizMode: boolean
  quizQueue: string[]
  quizIndex: number
  quizFinished: boolean
  quizBusy: boolean
  // 学生点按钮后正在生成同类变式题（按需生成，不默认生成）
  variantBusy: boolean
  // 当前会话是纯聊天会话（还没开课）
  chatOnly: boolean
  // 普通对话意图识别/回复中
  chatThinking: boolean
  // 当前进行中 AI 回复的思考过程（步骤 / 技能调用 / 思考内容），进行中实时刷新，结束随消息落库
  chatTrace: { items: TraceItem[]; durationMs: number; running: boolean } | null
  // 对话区 AI 回复点读状态：loading=正在合成语音，playing=正在播放
  chatSpeech: { messageId: string; phase: 'loading' | 'playing' } | null
  speakChatMessage: (messageId: string, text: string) => Promise<void>
  stopChatSpeech: () => void
  toggleAudioPause: () => void
  cyclePlaybackRate: () => void
  resumeCourse: () => void
  // 空闲时从第一段开始播放整课讲解（刷新/重新进入已生成课程后恢复语音播放与逐段高亮）
  playCourse: () => Promise<void>
  continueAfterCheckpoint: () => Promise<void>
  skipFeynman: () => void
  retryCheckpoint: () => Promise<void>
  onSegmentEnd: (payload: AudioReadyPayload) => boolean
  startPlaybackNow: () => void
  cancelAutoPlay: () => void
  setCanResumeCourse: (ready: boolean) => void

  loadSessions: () => Promise<void>
  // 刷新/重开页面后恢复上次打开的会话，并恢复进行中的生成/回复等待状态
  restoreActiveSession: () => Promise<void>
  loadSession: (id: string) => Promise<void>
  // 服务端通知会话消息已更新（用于刷新后等待中的回复完成时同步）
  onSessionUpdated: (payload: { session_id: string }) => void
  // 服务端通知新会话首条消息已落库（不等意图判定/回复就刷新会话列表并切到该会话）
  onSessionCreated: (payload: { session_id: string }) => void
  // 服务端推送进行中 AI 回复的思考过程快照（步骤 / 技能调用 / 思考内容）
  onChatTrace: (payload: ChatTracePayload) => void
  deleteSession: (id: string) => Promise<void>
  deleteSessions: (ids: string[]) => Promise<void>
  newSession: () => void
  openArtifact: (id: string | null) => void
  // 刷新当前会话关联的产物列表
  refreshSessionArtifacts: () => Promise<void>
  // 把已有产物添加到当前对话，并在右侧预览切换显示
  attachArtifactToSession: (artifactId: string) => Promise<void>
  startLesson: (chapterInput: string) => Promise<void>
  reset: () => void
  setActiveBlock: (id: string | null) => void
  setActiveSection: (section: string | null) => void
  clearError: () => void
  retryError: () => Promise<void>
  submitOption: (blockId: string, key: 'A' | 'B' | 'C' | 'D') => Promise<void>
  requestVariant: (blockId: string) => Promise<void>
  enterQuiz: (blockId?: string) => void
  exitQuiz: () => void
  nextQuiz: () => void
  explainQuiz: (blockId: string) => Promise<void>
  explainAllQuiz: () => Promise<void>
  requestHint: (blockId: string) => Promise<void>
  replayBlock: (blockId: string) => Promise<void>
  askSelection: (blockId: string | null, text: string) => Promise<void>
  clickChip: (blockId: string, question: string) => Promise<void>
  simplifyReply: (replyText: string, blockId?: string | null) => Promise<void>
  adjustPace: (direction: 'SLOWER' | 'FASTER') => Promise<void>
  sendUserInput: (message: string, images?: ChatImage[]) => Promise<void>
  sendConversation: (message: string, hidden?: boolean, images?: ChatImage[]) => Promise<void>
  onBlockReady: (block: LessonBlock) => void
  onAudioReady: (payload: AudioReadyPayload) => void
  onStreamEnd: () => void
  onLessonError: (payload: LessonErrorPayload) => void
  onInteractionStage: (payload: InteractionStagePayload) => void
  onHumanRequest: (payload: HumanRequestPayload) => void
  onHumanCancel: (payload: { request_id: string; reason?: string }) => void
  onHumanResult: (payload: HumanResultPayload) => void
}

// 播放/检查点/答题页状态的公共重置片段：切会话、新建会话、开新课、生成新产物共用
function playbackReset(awaitingAutoPlay: boolean) {
  return {
    autoPlayCountdown: null,
    awaitingAutoPlay,
    courseAudioLoading: false,
    courseAudioReceived: false,
    checkpoint: null,
    feynman: null,
    quizMode: false,
    quizQueue: [] as string[],
    quizIndex: 0,
    quizFinished: false,
    quizBusy: false,
    variantBusy: false,
  } satisfies Partial<LessonState>
}

// 课程内容相关状态的公共重置片段：新建会话、开新课、生成新产物、对话开课共用
function lessonContentReset() {
  return {
    blocks: [] as LessonBlock[],
    narration: [] as NarrationSegment[],
    variants: {} as Record<string, InteractiveQuizBlock>,
    answers: {} as Record<string, QuizAnswerState>,
    limitReached: {} as Record<string, boolean>,
    activeBlockId: null,
    previewArtifactDetail: null,
    interactionStage: null,
    mastered: false,
  } satisfies Partial<LessonState>
}

// 错误提示字段的公共重置片段
const errorReset = {
  error: null,
  errorCode: null,
  errorBlockId: null,
  errorRetryText: null,
} satisfies Partial<LessonState>

function extractErrorMessage(err: unknown): string {
  if (err instanceof Error) {
    const idx = err.message.lastIndexOf('Error: ')
    return idx >= 0 ? err.message.slice(idx + 7) : err.message
  }
  return '操作失败，请重试'
}

let messageSeq = 0
function nextMessageId(): string {
  return `m-${++messageSeq}`
}

// 生成完成后的开播倒计时，给用户留出看内容的时间
let autoPlayTimer: ReturnType<typeof setInterval> | null = null
function stopAutoPlayTimer(): void {
  if (autoPlayTimer) {
    clearInterval(autoPlayTimer)
    autoPlayTimer = null
  }
}

// 当前打开的会话 ID 记入本地，页面刷新后自动恢复
const ACTIVE_SESSION_KEY = 'study.activeSessionId'
function rememberSession(id: string | null): void {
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

export const useLessonStore = create<LessonState>((set, get) => {
  // 对话区点读语音的请求序号：重复点击/切换消息时让过期的合成结果失效
  let chatSpeechToken = 0
  const stopChatSpeech = (): void => {
    chatSpeechToken++
    audioQueue.stopChatReply()
    if (get().chatSpeech) set({ chatSpeech: null })
  }

  // 统一的交互结果写入：替换占位、追加聊天、记录变式题与掌握状态
  const applyInteractionResult = (result: InteractionResult): void => {
    set((state) => {
      const nextVariants = { ...state.variants }
      const nextMessages = [...state.messages]
      // 这轮回复的思考过程：随回复挂到消息上（默认收起），进行中的实时面板随后清掉
      const liveTrace = state.chatTrace
      const traceFields =
        liveTrace && liveTrace.items.length > 0 && result.text && CHAT_KINDS.has(result.kind)
          ? { trace: liveTrace.items, traceMs: liveTrace.durationMs }
          : {}
      // 用正式回复替换“我来看看…”占位
      const placeholderIndex = nextMessages.findIndex((m) => m.text === '我来看看…')
      if (placeholderIndex >= 0) {
        nextMessages[placeholderIndex] = {
          id: nextMessages[placeholderIndex].id,
          role: 'assistant',
          kind: 'text',
          text: result.text,
          createdAt: Date.now(),
          ...traceFields,
        }
      } else if (result.text && CHAT_KINDS.has(result.kind)) {
        // 只有讲解类回复进聊天区；重听/提示/节奏等卡片操作只在右侧生效
        nextMessages.push({
          id: nextMessageId(),
          role: 'assistant',
          kind: 'text',
          text: result.text,
          createdAt: Date.now(),
          ...traceFields,
        })
      }
      if (result.variant_quiz) {
        nextVariants[result.variant_quiz.block_id] = result.variant_quiz
      }
      return {
        messages: nextMessages,
        variants: nextVariants,
        interactionStage: null,
        mastered: result.resolved ? true : state.mastered,
        // 同一对话里开新课（new_artifact）时思考过程继续到课程生成结束，其余情况本轮即结束
        ...(result.new_artifact ? {} : { chatTrace: null }),
      }
    })
    if (result.resolved) {
      void get().loadSessions()
    }
    // 学生要题时服务端已把新练习题卡片追加到产物并推送 block-ready：自动打开答题页定位到新题
    if (result.practice_block_ids && result.practice_block_ids.length > 0) {
      get().enterQuiz(result.practice_block_ids[0])
      void get().loadSessions()
    }
    // 同一对话中生成了新产物：切换右侧预览/学习上下文到新产物并进入生成态
    if (result.new_artifact) {
      const next = result.new_artifact
      stopChatSpeech()
      stopAutoPlayTimer()
      audioQueue.stopAll()
      set({
        ...playbackReset(true),
        ...lessonContentReset(),
        artifactId: next.artifactId,
        chapterInput: next.chapter,
        openArtifactId: next.artifactId,
        streaming: true,
      })
      void get().refreshSessionArtifacts()
      void get().loadSessions()
    }
  }

  // 交互失败统一处理：被打断时清占位不报错，其余情况清占位并提示
  const failInteraction = (err: unknown): void => {
    const code = (err as { code?: string } | null)?.code
    set((state) => ({
      interactionStage: null,
      chatTrace: null,
      messages: state.messages.filter((m) => m.text !== '我来看看…'),
      ...(code === 'INTERRUPTED'
        ? {}
        : { error: extractErrorMessage(err), errorCode: null }),
    }))
  }

  // 保存答题页进度（题号/队列/是否完成）到本地数据库，刷新后可接着做
  const persistQuizUi = (): void => {
    const { sessionId, quizQueue, quizIndex, quizFinished } = get()
    if (!sessionId) return
    void window.tutorApi
      .saveSessionQuizUi({ sessionId, quizQueue, quizIndex, quizFinished })
      .catch(() => undefined)
  }

  const sendEvent = async (
    event: Omit<UserEvent, 'session_id' | 'chapter'>
  ): Promise<InteractionResult | null> => {
    const { sessionId, chapterInput } = get()
    if (!sessionId) return null
    // 用户主动操作时取消开播倒计时；若上一轮回答还在生成则先打断（barge-in）
    stopAutoPlayTimer()
    set({ autoPlayCountdown: null, awaitingAutoPlay: false })
    if (get().interactionStage) agentSocket.interrupt(sessionId)
    stopChatSpeech()
    audioQueue.interruptForQuestion()

    // 所有按钮操作都在聊天区留下对应的用户发言，再显示老师回复
    const state = get()
    const findBlock = (id: string | null | undefined) =>
      (id ? state.variants[id] ?? state.blocks.find((b) => b.block_id === id) : undefined) as
        | InteractiveQuizBlock
        | undefined
    const activeBlock = findBlock(event.active_block_id)
    const questionText = ((): string => {
      switch (event.event_type) {
        case 'TEXT_SELECTION_ASK':
          return `帮我解释这段：${event.payload.selected_text ?? ''}`
        case 'CHIP_QUESTION_CLICK':
          return event.payload.chip_question ?? ''
        case 'USER_INPUT':
        case 'FEYNMAN_EXPLAIN':
          return event.payload.user_message ?? ''
        case 'QUIZ_EXPLAIN':
          return activeBlock?.content?.question
            ? `老师，帮我讲讲这道题：${activeBlock.content.question}`
            : '老师，帮我讲讲这道题'
        case 'CHECKPOINT_RETRY':
          return '这部分没听懂，换个说法再讲讲'
        case 'SIMPLIFY_REPLY': {
          // 附带被点击的那条 AI 回复原文（markdown 引用块），聊天区展示与落库的 user_text 保持一致
          const target = (event.payload.target_reply ?? '').trim()
          const quoted = target
            .split('\n')
            .map((line) => `> ${line}`)
            .join('\n')
          return quoted
            ? `没听懂，换个更通俗的方式讲讲\n\n${quoted}`
            : '没听懂，换个更通俗的方式讲讲'
        }
        case 'BLOCK_REPLAY':
          return `再讲一遍「${activeBlock?.title ?? '这部分'}」`
        case 'HINT_CLICK':
          return '给我一点提示'
        case 'PACE_ADJUST':
          return event.payload.pace_direction === 'FASTER'
            ? '太简单了，直接讲重点'
            : '讲得太快了'
        default:
          return ''
      }
    })()
    if (questionText) {
      set((state) => ({
        interactionStage: 'text',
        chatTrace: null,
        messages: [
          ...state.messages,
          { id: nextMessageId(), role: 'user', kind: 'text', text: questionText, createdAt: Date.now() },
          { id: nextMessageId(), role: 'assistant', kind: 'text', text: '我来看看…', createdAt: Date.now() },
        ],
      }))
    }

    try {
      const result = await agentSocket.request<InteractionResult>(
        AgentClientMessage.interaction,
        {
          ...event,
          session_id: sessionId,
          chapter: chapterInput,
          // 附带用户发言文案，服务端写入会话记录，刷新后可恢复完整问答
          ...(questionText ? { user_text: questionText } : {}),
        },
        sessionId
      )
      applyInteractionResult(result)
      if (event.event_type === 'FEYNMAN_EXPLAIN') {
        // 费曼讲了，点评语音播完后自动继续上课
        set({ feynman: null })
        audioQueue.releaseCourse()
        // 复述完成，检查点已结束，清掉落库的待恢复检查点
        if (get().sessionId) {
          agentSocket.notify(AgentClientMessage.checkpointDone, {}, get().sessionId)
        }
      }
      return result
    } catch (err) {
      failInteraction(err)
      return null
    }
  }

  return {
    sessionId: null,
    artifactId: null,
    chapterInput: '',
    blocks: [],
    narration: [],
    variants: {},
    answers: {},
    limitReached: {},
    activeBlockId: null,
    activeSection: null,
    openArtifactId: null,
    sessionArtifacts: [],
    previewArtifactDetail: null,
    messages: [],
    sessions: [],
    streaming: false,
    error: null,
    errorCode: null,
    errorBlockId: null,
    errorRetryText: null,
    mastered: false,
    audioPlaying: false,
    audioPaused: false,
    courseAudioLoading: false,
    courseAudioReceived: false,
    interactionStage: null,
    playbackRate: 1,
    canResumeCourse: false,
    autoPlayCountdown: null,
    awaitingAutoPlay: false,
    checkpoint: null,
    feynman: null,
    quizMode: false,
    quizQueue: [],
    quizIndex: 0,
    quizFinished: false,
    quizBusy: false,
    variantBusy: false,
    chatOnly: false,
    chatThinking: false,
    chatTrace: null,
    chatSpeech: null,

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
          errorBlockId: null,
          errorRetryText: spoken,
        })
      }
    },

    stopChatSpeech: () => {
      stopChatSpeech()
    },

    toggleAudioPause: () => {
      audioQueue.togglePause()
    },

    cyclePlaybackRate: () => {
      const rates = [0.75, 1, 1.5, 2]
      const current = audioQueue.getPlaybackRate()
      const next = rates[(rates.indexOf(current) + 1) % rates.length]
      audioQueue.setPlaybackRate(next)
      set({ playbackRate: next })
    },

    resumeCourse: () => {
      stopChatSpeech()
      stopAutoPlayTimer()
      set({ autoPlayCountdown: null })
      audioQueue.resumeCourse()
      set({ canResumeCourse: false })
    },

    playCourse: async () => {
      const state = get()
      if (state.audioPlaying || state.courseAudioLoading) return
      const artifactId = state.artifactId
      if (!artifactId) return
      stopChatSpeech()
      stopAutoPlayTimer()
      set({
        autoPlayCountdown: null,
        awaitingAutoPlay: false,
        canResumeCourse: false,
        courseAudioLoading: true,
      })
      try {
        const segments = await window.tutorApi.getArtifactAudio(artifactId)
        // 拉取期间切走了产物/会话：丢弃这次结果，避免把旧课程音频播到新页面
        if (get().artifactId !== artifactId) return
        if (segments.length === 0) {
          set({ error: '这节课的讲解语音还没准备好，请稍后再试' })
          return
        }
        audioQueue.stopAll()
        set({ courseAudioReceived: true, activeSection: null })
        for (const segment of segments) audioQueue.enqueue(segment)
      } catch (err) {
        set({ error: extractErrorMessage(err), errorCode: null })
      } finally {
        set({ courseAudioLoading: false })
      }
    },

    startPlaybackNow: () => {
      stopChatSpeech()
      stopAutoPlayTimer()
      set({ autoPlayCountdown: null })
      audioQueue.resumeCourse()
    },

    cancelAutoPlay: () => {
      // 暂不播放：取消倒计时，保持课程冻结，由“继续上课”按钮手动开始
      stopAutoPlayTimer()
      set({ autoPlayCountdown: null })
    },

    continueAfterCheckpoint: async () => {
      const { checkpoint, sessionId } = get()
      if (!checkpoint) return
      // 操作也在聊天区留一条用户发言
      set((state) => ({
        messages: [
          ...state.messages,
          { id: nextMessageId(), role: 'user', kind: 'text', text: '听懂了，继续', createdAt: Date.now() },
        ],
      }))
      // human-in-loop：先回复 Agent 的提问，让其结束挂起等待
      if (sessionId) {
        try {
          await agentSocket.request(
            AgentClientMessage.humanResponse,
            { request_id: checkpoint.requestId, answer: 'CONTINUE' },
            sessionId
          )
        } catch {
          // 提问已失效时仍允许继续课程
        }
      }
      // 费曼学习法：随机约三分之一概率，邀请学生用自己的话复述这个知识点
      if (Math.random() < 0.35) {
        set({ checkpoint: null, feynman: { blockId: checkpoint.blockId } })
        const autoPlay = useSettingsStore.getState().settings?.autoPlayAudio ?? true
        if (autoPlay) {
          // 合成好后再检查状态：期间用户可能已跳过或开始下一段，过期提示音直接丢弃
          void window.tutorApi
            .speak(
              '听懂啦？那你用自己的话把刚才这部分讲给我听听，我看看有没有漏掉的。',
              checkpoint.blockId,
              null
            )
            .then((audio) => {
              if (get().feynman?.blockId !== checkpoint.blockId) return
              if (audio) audioQueue.enqueue({ ...audio, source: 'temp' })
            })
            .catch(() => {
              // 提示音失败不影响费曼挑战本身
            })
        }
        return
      }
      set({ checkpoint: null })
      // 没开费曼挑战：检查点已处理完，清掉落库的待恢复检查点
      if (sessionId) {
        agentSocket.notify(AgentClientMessage.checkpointDone, {}, sessionId)
      }
      audioQueue.resumeCourse()
    },

    skipFeynman: () => {
      set((state) => ({
        feynman: null,
        messages: [
          ...state.messages,
          {
            id: nextMessageId(),
            role: 'user',
            kind: 'text',
            text: '先跳过复述，继续听课',
            createdAt: Date.now(),
          },
        ],
      }))
      // 跳过复述也视为检查点结束
      if (get().sessionId) {
        agentSocket.notify(AgentClientMessage.checkpointDone, {}, get().sessionId)
      }
      audioQueue.releaseCourse()
    },

    retryCheckpoint: async () => {
      const { checkpoint, sessionId } = get()
      if (!checkpoint || !sessionId) return
      stopAutoPlayTimer()
      set({ autoPlayCountdown: null, awaitingAutoPlay: false })
      if (get().interactionStage) agentSocket.interrupt(sessionId)
      stopChatSpeech()
      audioQueue.interruptForQuestion()
      set((state) => ({
        interactionStage: 'text',
        messages: [
          ...state.messages,
          {
            id: nextMessageId(),
            role: 'user',
            kind: 'text',
            text: '这部分没听懂，换个说法再讲讲',
            createdAt: Date.now(),
          },
          {
            id: nextMessageId(),
            role: 'assistant',
            kind: 'text',
            text: '我来看看…',
            createdAt: Date.now(),
          },
        ],
      }))
      try {
        // human-in-loop：回答「没听懂」，由服务端复用 CHECKPOINT_RETRY 流程并通过 human:result 回推结果
        await agentSocket.request(
          AgentClientMessage.humanResponse,
          { request_id: checkpoint.requestId, answer: 'RETRY' },
          sessionId
        )
      } catch (err) {
        failInteraction(err)
      }
    },

    onSegmentEnd: (payload) => {
      if (payload.source !== 'course') return false
      // 讲完收束语：自动切到右侧答题页，开始同步小测
      if (payload.section === 'closing') {
        get().enterQuiz()
        return false
      }
      // 检查点标记由主进程按讲稿结构打在每个讲稿卡片最后一段上，前端不自己算
      if (payload.checkpoint !== true) return false
      const { checkpoint, feynman, sessionId } = get()
      if (checkpoint || feynman) return false
      const blockId = payload.block_id
      if (!blockId || !sessionId) return false
      // 通知 Agent 服务，由它下发 human:request 并挂起等待（human-in-loop）
      agentSocket.notify(AgentClientMessage.checkpoint, { block_id: blockId }, sessionId)
      return true
    },

    // 收到 Agent 的 human:request：展示检查点横幅并语音询问
    onHumanRequest: (payload) => {
      if (payload.kind !== 'checkpoint') return
      const { checkpoint, feynman } = get()
      if (checkpoint || feynman) return
      set({ checkpoint: { blockId: payload.block_id, requestId: payload.request_id } })
      const autoPlay = useSettingsStore.getState().settings?.autoPlayAudio ?? true
      if (autoPlay) {
        // 合成好后再确认仍停在这个检查点才播放，避免过期提示音打断续播
        void window.tutorApi
          .speak(payload.prompt, payload.block_id, null)
          .then((audio) => {
            if (get().checkpoint?.requestId !== payload.request_id || get().feynman) return
            if (audio) audioQueue.enqueue({ ...audio, source: 'temp' })
          })
          .catch(() => {
            // 提示音失败不影响检查点交互
          })
      }
    },

    onHumanCancel: (payload) => {
      const { checkpoint } = get()
      if (!checkpoint || checkpoint.requestId !== payload.request_id) return
      set({ checkpoint: null })
    },

    onHumanResult: (payload) => {
      if (payload.result) {
        applyInteractionResult(payload.result as InteractionResult)
      } else if (payload.error) {
        const err = Object.assign(new Error(payload.error.message), {
          code: payload.error.code,
        })
        failInteraction(err)
      }
    },

    setCanResumeCourse: (ready) => set({ canResumeCourse: ready }),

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
      if (!state.sessionId || payload.session_id !== state.sessionId) return
      if (!state.interactionStage && !state.chatThinking) {
        // 无等待中的回复：只刷新会话列表与产物列表（标题/状态可能变化）
        void get().loadSessions()
        void get().refreshSessionArtifacts()
        return
      }
      // 刷新页后等待中的回复已在后台完成：从数据库重新加载消息并清掉加载态
      void (async () => {
        try {
          const dbMessages = await window.tutorApi.listSessionMessages(payload.session_id)
          if (dbMessages.length > 0) {
            set({
              messages: dbMessages.map((m) => ({
                id: m.id,
                role: m.role,
                kind: m.kind,
                text: m.content,
                artifactId: m.artifact_id ?? undefined,
                createdAt: m.created_at,
                ...(m.trace && m.trace.length > 0
                  ? { trace: m.trace, traceMs: m.trace_ms }
                  : {}),
              })),
              interactionStage: null,
              chatThinking: false,
              chatTrace: null,
            })
          } else {
            set({ interactionStage: null, chatThinking: false })
          }
        } catch {
          set({ interactionStage: null, chatThinking: false })
        }
        void get().loadSessions()
      })()
    },

    onSessionCreated: (payload) => {
      const state = get()
      // 只接收仍在“新会话”页时创建的会话；已打开其他会话或又点了新建会话则忽略
      if (state.sessionId) return
      rememberSession(payload.session_id)
      // 新会话先按纯对话态占住会话 id，后续回复返回再按意图切到课程或保持对话
      set({ sessionId: payload.session_id, chatOnly: true })
      void get().loadSessions()
    },

    onChatTrace: (payload) => {
      const state = get()
      if (!state.sessionId || payload.session_id !== state.sessionId) return
      set({
        chatTrace: {
          items: payload.items,
          durationMs: payload.duration_ms,
          running: payload.running,
        },
      })
    },

    loadSession: async (id) => {
      // 切会话只停止本地播放，不中断后台会话的生成任务（否则切回来生成状态就没了）
      stopChatSpeech()
      stopAutoPlayTimer()
      audioQueue.stopAll()
      set(playbackReset(false))
      try {
        const detail = await window.tutorApi.getSession(id)
        if (!detail) {
          rememberSession(null)
          return
        }
        const chapterText = detail.subject
          ? `${detail.subject} ${detail.chapter}`
          : detail.chapter
        const firstBlockId = firstContentBlockId(detail.blocks)
        const dbMessages = await window.tutorApi.listSessionMessages(id)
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
              }))
            : detail.artifact_id
              ? [artifactMessage(detail.artifact_id, chapterText)]
              : []
        const sessionArtifacts = detail.artifacts ?? []
        const activeArtifactId =
          detail.artifact_id || sessionArtifacts[sessionArtifacts.length - 1]?.id || null
        const quizDetailFields = {
          variants: Object.fromEntries(detail.variants.map((v) => [v.block_id, v])),
          answers: detail.answers,
          limitReached: detail.limit_reached,
          quizQueue: detail.quiz_queue,
          quizIndex: detail.quiz_index,
          quizFinished: detail.quiz_finished,
        }
        set({
          sessionId: detail.id,
          artifactId: activeArtifactId,
          chapterInput: chapterText,
          blocks: detail.blocks,
          narration: detail.narration ?? [],
          ...quizDetailFields,
          activeBlockId: firstBlockId,
          openArtifactId: activeArtifactId,
          previewArtifactDetail: null,
          sessionArtifacts,
          streaming: false,
          interactionStage: null,
          error: null,
          errorCode: null,
          errorBlockId: null,
          errorRetryText: null,
          mastered: detail.status === 'MASTERED',
          chatOnly: !activeArtifactId && detail.blocks.length === 0,
          chatThinking: false,
          chatTrace: null,
          messages,
        })
        rememberSession(detail.id)
        // 恢复进行中的生成/回复等待态（刷新页后继续接收流式事件、等待后台回复完成）
        try {
          const state = await agentSocket.request<SessionState>(
            AgentClientMessage.sessionState,
            { session_id: detail.id },
            detail.id
          )
          if (get().sessionId !== detail.id) return
          if (state.streaming) {
            set({ streaming: true, awaitingAutoPlay: false })
            // 切回仍在生成的会话时补拉一次最新卡片（避免切换瞬间漏掉事件），后续增量继续由事件追加
            const latest = await window.tutorApi.getSession(detail.id)
            if (latest && get().sessionId === detail.id) {
              set({
                blocks: latest.blocks,
                narration: latest.narration ?? [],
                sessionArtifacts: latest.artifacts ?? [],
              })
            }
          }
          if (state.pendingInteractions > 0 && !get().interactionStage) {
            set({ interactionStage: 'text' })
          }
          if (state.pendingConversations > 0 && !get().chatThinking) {
            set({ chatThinking: true })
          }
          // 刷新前停在了检查点：让服务端重新拉起检查点提问，避免页面没有下一步入口
          if (state.checkpoint_block_id && !get().checkpoint && !get().feynman) {
            agentSocket.notify(
              AgentClientMessage.checkpoint,
              { block_id: state.checkpoint_block_id },
              detail.id
            )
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
      stopAutoPlayTimer()
      audioQueue.stopAll()
      set({
        ...playbackReset(false),
        chatOnly: false,
        chatThinking: false,
      })
      set({
        ...lessonContentReset(),
        ...errorReset,
        sessionId: null,
        artifactId: null,
        chapterInput: '',
        openArtifactId: null,
        sessionArtifacts: [],
        messages: [],
        streaming: false,
        chatTrace: null,
      })
    },

    openArtifact: (id) => {
      if (!id) {
        set({ openArtifactId: null, previewArtifactDetail: null })
        return
      }
      const state = get()
      // 当前学习产物：使用实时交互视图
      if (id === state.artifactId) {
        set({ openArtifactId: id, previewArtifactDetail: null })
        return
      }
      // 同会话的其他产物：优先按库内虚拟路径读取内容，没有路径时按 id 查询
      set({ openArtifactId: id, previewArtifactDetail: null })
      const linked = state.sessionArtifacts.find((item) => item.id === id)
      const request = linked?.path
        ? window.tutorApi.readArtifactByPath(linked.path)
        : window.tutorApi.getArtifact(id)
      void request
        .then((detail) => {
          if (get().openArtifactId === id) set({ previewArtifactDetail: detail })
        })
        .catch(() => {
          // 产物已被删除等场景保持空预览
        })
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

    attachArtifactToSession: async (artifactId) => {
      const state = get()
      const prevSessionId = state.sessionId
      // 新会话（sessionId 为空）由主进程先创建会话再关联产物，返回新的会话 id
      const res = await window.tutorApi.attachArtifactToSession(artifactId, prevSessionId)
      const sessionId = res.sessionId
      if (!sessionId) throw new Error('添加产物失败，请重试')
      const detail = await window.tutorApi.getSession(sessionId)
      if (!detail || (get().sessionId && get().sessionId !== sessionId)) return
      const dbMessages = await window.tutorApi.listSessionMessages(sessionId)
      const messages: ChatMessage[] = dbMessages.length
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
          }))
        : get().messages
      const sessionArtifacts = detail.artifacts ?? []
      if (!prevSessionId || !state.artifactId) {
        // 新会话或纯聊天会话首次加入产物：设为当前产物并进入可预览/学习状态
        const firstBlockId = firstContentBlockId(detail.blocks)
        const activeId = detail.artifact_id || artifactId
        const chapterText = detail.subject
          ? `${detail.subject} ${detail.chapter}`
          : detail.chapter
        set({
          sessionId,
          chapterInput: chapterText,
          sessionArtifacts,
          messages,
          artifactId: activeId,
          blocks: detail.blocks,
          narration: detail.narration ?? [],
          activeBlockId: firstBlockId,
          openArtifactId: activeId,
          previewArtifactDetail: null,
          chatOnly: false,
          mastered: detail.status === 'MASTERED',
        })
        rememberSession(sessionId)
      } else {
        set({ sessionArtifacts, messages })
        if (artifactId === get().artifactId) {
          set({ openArtifactId: artifactId, previewArtifactDetail: null })
        } else {
          get().openArtifact(artifactId)
        }
      }
      void get().loadSessions()
    },

    startLesson: async (chapterInput) => {
      stopChatSpeech()
      stopAutoPlayTimer()
      audioQueue.stopAll()
      // 开课前就置位：首段音频到达时先冻结并起倒计时（主进程整个生成过程才返回）
      set({
        ...playbackReset(true),
        chatOnly: false,
        chatThinking: false,
      })
      set({
        ...lessonContentReset(),
        ...errorReset,
        sessionId: null,
        artifactId: null,
        chapterInput,
        openArtifactId: null,
        sessionArtifacts: [],
        messages: [{ id: nextMessageId(), role: 'user', kind: 'text', text: chapterInput, createdAt: Date.now() }],
        streaming: true,
      })
      try {
        const { sessionId, artifactId } = await agentSocket.request<{
          sessionId: string
          artifactId: string
        }>(AgentClientMessage.lessonStart, { chapter: chapterInput })
        rememberSession(sessionId)
        // 课程一开始就打开右侧产物面板，保证文字卡片与语音同步展示
        set({ sessionId, artifactId, openArtifactId: artifactId, previewArtifactDetail: null })
        void get().refreshSessionArtifacts()
        void get().loadSessions()
      } catch (err) {
        set({ streaming: false, error: extractErrorMessage(err) })
      }
    },

    reset: () => {
      get().newSession()
    },

    setActiveBlock: (id) => set({ activeBlockId: id }),

    setActiveSection: (section) => set({ activeSection: section }),

    clearError: () => set(errorReset),

    retryError: async () => {
      const { errorCode, errorBlockId, errorRetryText, chapterInput } = get()
      set(errorReset)
      if (errorCode === 'TTS_FAILED') {
        stopChatSpeech()
        if (errorBlockId) {
          await get().replayBlock(errorBlockId)
        } else if (errorRetryText) {
          try {
            const audio = await window.tutorApi.speak(errorRetryText, null)
            if (audio) audioQueue.enqueue({ ...audio, source: 'temp' })
          } catch (err) {
            set({ error: extractErrorMessage(err), errorCode: null })
          }
        }
        return
      }
      // 仅对明确的课程生成错误重试，避免普通对话出错时误触发生成课程
      if (errorCode && chapterInput) {
        await get().startLesson(chapterInput)
      }
    },

    submitOption: async (blockId, key) => {
      const state = get()
      // 防连点 / 已回答：每次只处理当前题的一次提交
      if (state.quizBusy || state.answers[blockId]) return
      const quiz =
        state.variants[blockId] ??
        (state.blocks.find((b) => b.block_id === blockId) as InteractiveQuizBlock | undefined)
      if (!quiz || quiz.type !== 'INTERACTIVE_QUIZ') return
      const correct = key === quiz.content.correct_answer
      // 立刻显示文字判定与解析（不生成语音、不写聊天）
      set({
        activeBlockId: blockId,
        answers: { ...state.answers, [blockId]: { selected: key, correct } },
        quizBusy: true,
      })
      try {
        const result = await agentSocket.request<InteractionResult>(
          AgentClientMessage.interaction,
          {
            session_id: state.sessionId ?? '',
            chapter: state.chapterInput,
            active_block_id: blockId,
            event_type: 'OPTION_CLICK',
            payload: { selected_key: key },
          },
          state.sessionId
        )
        // 答错不再自动生成变式题，由学生点「来道同类题练练」主动请求
        set({ quizBusy: false, mastered: result.resolved ? true : state.mastered })
      } catch (err) {
        set({ quizBusy: false, error: extractErrorMessage(err) })
      }
    },

    requestVariant: async (blockId) => {
      const state = get()
      if (!state.sessionId || state.variantBusy) return
      stopAutoPlayTimer()
      set({ autoPlayCountdown: null, awaitingAutoPlay: false, variantBusy: true })
      stopChatSpeech()
      audioQueue.interruptForQuestion()
      try {
        const result = await agentSocket.request<InteractionResult>(
          AgentClientMessage.interaction,
          {
            session_id: state.sessionId,
            chapter: state.chapterInput,
            active_block_id: blockId,
            event_type: 'VARIANT_REQUEST',
            payload: {},
          },
          state.sessionId
        )
        const variant = result.variant_quiz ?? null
        if (variant) {
          // 新变式题插到当前题后面并切过去
          set((s) => {
            const queue = [...s.quizQueue]
            const at = queue.indexOf(blockId)
            if (!queue.includes(variant.block_id)) {
              queue.splice(at >= 0 ? at + 1 : s.quizIndex + 1, 0, variant.block_id)
            }
            const nextIndex = queue.indexOf(variant.block_id)
            return {
              variants: { ...s.variants, [variant.block_id]: variant },
              quizQueue: queue,
              quizIndex: nextIndex >= 0 ? nextIndex : s.quizIndex,
              variantBusy: false,
            }
          })
          persistQuizUi()
        } else if (result.variant_limit) {
          set((s) => ({
            variantBusy: false,
            limitReached: { ...s.limitReached, [blockId]: true },
          }))
        } else {
          set({ variantBusy: false })
        }
      } catch (err) {
        set({ variantBusy: false })
        failInteraction(err)
      }
    },

    enterQuiz: (blockId) => {
      const state = get()
      const base = state.blocks.filter(
        (b): b is InteractiveQuizBlock =>
          b.type === 'INTERACTIVE_QUIZ' && !/^v-/.test(b.block_id)
      )
      if (base.length === 0) return
      let queue = [...state.quizQueue]
      if (queue.length === 0) {
        queue = base.map((b) => b.block_id)
      } else {
        for (const b of base) {
          if (!queue.includes(b.block_id)) queue.push(b.block_id)
        }
      }
      const target = blockId ? queue.indexOf(blockId) : state.quizIndex
      set({
        quizMode: true,
        quizQueue: queue,
        quizIndex: target >= 0 ? target : 0,
        quizFinished: false,
        openArtifactId: state.artifactId,
      })
      persistQuizUi()
    },

    exitQuiz: () => set({ quizMode: false }),

    nextQuiz: () => {
      const { quizIndex, quizQueue } = get()
      if (quizIndex + 1 >= quizQueue.length) {
        set({ quizFinished: true })
      } else {
        set({ quizIndex: quizIndex + 1 })
      }
      persistQuizUi()
    },

    explainQuiz: async (blockId) => {
      const { answers } = get()
      await sendEvent({
        active_block_id: blockId,
        event_type: 'QUIZ_EXPLAIN',
        payload: { selected_key: answers[blockId]?.selected },
      })
    },

    explainAllQuiz: async () => {
      // 每题只讲一次：只讲原始同步小测题，变式题与原题合并
      const ids = [...new Set(get().quizQueue.filter((id) => !id.startsWith('v-')))]
      for (const id of ids) {
        await get().explainQuiz(id)
      }
    },

    requestHint: async (blockId) => {
      set({ activeBlockId: blockId })
      await sendEvent({
        active_block_id: blockId,
        event_type: 'HINT_CLICK',
        payload: {},
      })
    },

    replayBlock: async (blockId) => {
      set({ activeBlockId: blockId })
      await sendEvent({
        active_block_id: blockId,
        event_type: 'BLOCK_REPLAY',
        payload: {},
      })
    },

    askSelection: async (blockId, text) => {
      await sendEvent({
        active_block_id: blockId,
        event_type: 'TEXT_SELECTION_ASK',
        payload: { selected_text: text },
      })
    },

    clickChip: async (blockId, question) => {
      set({ activeBlockId: blockId })
      await sendEvent({
        active_block_id: blockId,
        event_type: 'CHIP_QUESTION_CLICK',
        payload: { chip_question: question },
      })
    },

    simplifyReply: async (replyText, blockId) => {
      if (!replyText.trim()) return
      await sendEvent({
        active_block_id: blockId ?? get().activeBlockId,
        event_type: 'SIMPLIFY_REPLY',
        payload: { target_reply: replyText },
      })
    },

    adjustPace: async (direction) => {
      const { activeBlockId } = get()
      await sendEvent({
        active_block_id: activeBlockId,
        event_type: 'PACE_ADJUST',
        payload: { pace_direction: direction },
      })
    },

    sendUserInput: async (message, images) => {
      const { activeBlockId, feynman } = get()
      await sendEvent({
        active_block_id: feynman?.blockId ?? activeBlockId,
        event_type: feynman ? 'FEYNMAN_EXPLAIN' : 'USER_INPUT',
        payload: { user_message: message, ...(images?.length ? { images } : {}) },
      })
    },

    // 普通对话入口：由 Agent 判断意图，开课则进入课程生成，否则展示普通对话回复
    sendConversation: async (message, hidden = false, images) => {
      const { sessionId, chatOnly, chatThinking, streaming } = get()
      if (chatThinking || streaming) return
      const prevSessionId = sessionId
      if (prevSessionId && get().interactionStage) agentSocket.interrupt(prevSessionId)
      stopChatSpeech()
      set((state) => ({
        chatThinking: true,
        chatTrace: null,
        error: null,
        errorCode: null,
        errorBlockId: null,
        errorRetryText: null,
        messages: hidden
          ? state.messages
          : [
              ...state.messages,
              { id: nextMessageId(), role: 'user', kind: 'text', text: message, createdAt: Date.now() },
            ],
      }))
      try {
        // 内部消息必须带上当前会话，直接续到该会话的模型上下文里
        const targetSessionId = hidden ? sessionId : chatOnly ? sessionId : null
        const res = await agentSocket.request<ConversationReply>(
          AgentClientMessage.conversationSend,
          { session_id: targetSessionId, message, hidden, ...(images?.length ? { images } : {}) },
          targetSessionId
        )
        rememberSession(res.sessionId)
        if (res.intent === 'LESSON') {
          stopChatSpeech()
          stopAutoPlayTimer()
          audioQueue.stopAll()
          const ackMessages = res.reply
            ? [
                ...get().messages,
                {
                  id: nextMessageId(),
                  role: 'assistant' as const,
                  kind: 'text' as const,
                  text: res.reply,
                  createdAt: Date.now(),
                },
              ]
            : get().messages
          set({
            ...playbackReset(true),
            ...lessonContentReset(),
            chatThinking: false,
            chatOnly: false,
            sessionId: res.sessionId,
            artifactId: res.artifactId,
            chapterInput: res.chapter ?? message,
            messages: ackMessages,
            openArtifactId: res.artifactId,
            streaming: true,
          })
          void get().refreshSessionArtifacts()
          void get().loadSessions()
        } else {
          // 把进行中的思考过程随这条 AI 回复一起挂到消息上（默认收起），并清掉实时面板
          const live = get().chatTrace
          set((state) => ({
            chatThinking: false,
            chatOnly: true,
            chatTrace: null,
            sessionId: res.sessionId,
            messages: [
              ...state.messages,
              {
                id: nextMessageId(),
                role: 'assistant',
                kind: 'text',
                text: res.reply,
                createdAt: Date.now(),
                ...(live && live.items.length > 0
                  ? { trace: live.items, traceMs: live.durationMs }
                  : {}),
              },
            ],
          }))
          void get().loadSessions()
        }
      } catch (err) {
        set({
          chatThinking: false,
          chatTrace: null,
          error: extractErrorMessage(err),
          errorCode: null,
        })
      }
    },

    onBlockReady: (block) => {
      set((state) => {
        if (state.blocks.some((b) => b.block_id === block.block_id)) return state
        // 课程目录卡片先到，不抢占“当前卡片”；第一张正文卡片到达后再定位到它
        return {
          blocks: [...state.blocks, block],
          activeBlockId:
            block.type === 'COURSE_OUTLINE'
              ? state.activeBlockId
              : (state.activeBlockId ?? block.block_id),
        }
      })
    },

    onAudioReady: (payload) => {
      // 服务端推送的临时语音只剩用户主动点「重听」的卡片讲解，不自动朗读也要播放
      if (payload.source === 'temp') {
        audioQueue.enqueue(payload)
        return
      }
      set({ courseAudioReceived: true })
      const autoPlay = useSettingsStore.getState().settings?.autoPlayAudio ?? true
      if (!autoPlay) return
      // 首段课程音频到达：先不放，给 3 秒倒计时让用户看清内容再开播
      if (payload.source === 'course' && get().awaitingAutoPlay) {
        set({ awaitingAutoPlay: false, autoPlayCountdown: 3 })
        audioQueue.freezeCourse()
        stopAutoPlayTimer()
        autoPlayTimer = setInterval(() => {
          const left = get().autoPlayCountdown
          if (left === null) {
            stopAutoPlayTimer()
            return
          }
          if (left <= 1) {
            stopAutoPlayTimer()
            set({ autoPlayCountdown: null })
            audioQueue.resumeCourse()
          } else {
            set({ autoPlayCountdown: left - 1 })
          }
        }, 1000)
      }
      audioQueue.enqueue(payload)
    },

    onStreamEnd: () => {
      const { artifactId, chapterInput, blocks, messages } = get()
      const autoPlay = useSettingsStore.getState().settings?.autoPlayAudio ?? true
      // 兜底：生成结束仍没收到任何课程音频推送（如生成途中页面刷新/断线漏事件）时，
      // 主动补拉整课预生成音频自动开播，避免结束后既没有声音也没有播控与高亮
      const resumeIfAudioMissed = (): void => {
        const state = get()
        if (!autoPlay || state.courseAudioReceived || state.audioPlaying) return
        if (
          state.narration.length > 0 &&
          state.blocks.some((block) => block.type !== 'COURSE_OUTLINE')
        ) {
          void state.playCourse()
        }
      }
      if (artifactId) {
        void window.tutorApi
          .getArtifact(artifactId)
          .then((detail) => {
            if (detail && get().artifactId === artifactId) set({ narration: detail.narration })
          })
          .catch(() => {
            // 念白加载失败不影响卡片展示
          })
          .finally(resumeIfAudioMissed)
      } else {
        resumeIfAudioMissed()
      }
      if (artifactId && blocks.length > 0 && !messages.some((m) => m.artifactId === artifactId)) {
        set({
          streaming: false,
          chatTrace: null,
          messages: [...messages, artifactMessage(artifactId, chapterInput)],
        })
      } else {
        set({ streaming: false, chatTrace: null })
      }
      void get().loadSessions()
      void get().refreshSessionArtifacts()
    },

    onLessonError: (payload) => {
      if (payload.code === 'TTS_FAILED') {
        // 语音失败不影响文字内容继续生成
        set({
          error: payload.message,
          errorCode: payload.code,
          errorBlockId: payload.block_id ?? null,
          errorRetryText: payload.retry_text ?? null,
        })
        return
      }
      set({
        error: payload.message,
        errorCode: payload.code,
        errorBlockId: null,
        errorRetryText: null,
        streaming: false,
        chatTrace: null,
      })
    },

    onInteractionStage: (payload) => {
      // 文本阶段结束后进入语音阶段；语音结束后由 sendEvent 统一清空 loading
      if (payload.stage === 'text_done') {
        set({ interactionStage: 'voice' })
      }
    },
  }
})
