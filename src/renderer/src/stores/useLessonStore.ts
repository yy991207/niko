import { create } from 'zustand'
import type {
  AudioReadyPayload,
  InteractionResult,
  InteractionStagePayload,
  LearningSessionDTO,
  LessonBlock,
  LessonErrorPayload,
  UserEvent,
} from '@shared/schemas/ipc'
import type { InteractiveQuizBlock } from '@shared/schemas/lesson.schema'
import { audioQueue } from '../audio/audioQueue'
import type { NarrationSegment } from '@shared/schemas/lesson.schema'
import { useSettingsStore } from './useSettingsStore'

// 会写入聊天区的交互回复类型
const CHAT_KINDS = new Set(['EXPLANATION', 'FEEDBACK_CORRECT', 'FEEDBACK_WRONG'])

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
}

interface LessonState {
  sessionId: string | null
  artifactId: string | null
  chapterInput: string
  blocks: LessonBlock[]
  narration: NarrationSegment[]
  variants: Record<string, InteractiveQuizBlock>
  answers: Record<string, QuizAnswerState>
  activeBlockId: string | null
  activeSection: string | null
  openArtifactId: string | null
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
  interactionStage: 'text' | 'voice' | null
  playbackRate: number
  canResumeCourse: boolean
  autoPlayCountdown: number | null
  // 知识点检查点：讲完一张知识卡片后停下来等学生确认
  checkpoint: { blockId: string } | null
  // 本次课程是否还没开始自动播放（等首段音频到达后再起倒计时）
  awaitingAutoPlay: boolean
  toggleAudioPause: () => void
  cyclePlaybackRate: () => void
  resumeCourse: () => void
  continueAfterCheckpoint: () => void
  retryCheckpoint: () => Promise<void>
  onSegmentEnd: (payload: AudioReadyPayload) => boolean
  startPlaybackNow: () => void
  cancelAutoPlay: () => void
  setCanResumeCourse: (ready: boolean) => void

  loadSessions: () => Promise<void>
  loadSession: (id: string) => Promise<void>
  deleteSession: (id: string) => Promise<void>
  newSession: () => void
  openArtifact: (id: string | null) => void
  startLesson: (chapterInput: string) => Promise<void>
  reset: () => void
  setActiveBlock: (id: string | null) => void
  setActiveSection: (section: string | null) => void
  clearError: () => void
  retryError: () => Promise<void>
  submitOption: (blockId: string, key: 'A' | 'B' | 'C' | 'D') => Promise<void>
  requestHint: (blockId: string) => Promise<void>
  replayBlock: (blockId: string) => Promise<void>
  askSelection: (blockId: string | null, text: string) => Promise<void>
  clickChip: (blockId: string, question: string) => Promise<void>
  adjustPace: (direction: 'SLOWER' | 'FASTER') => Promise<void>
  sendUserInput: (message: string) => Promise<void>
  onBlockReady: (block: LessonBlock) => void
  onAudioReady: (payload: AudioReadyPayload) => void
  onStreamEnd: () => void
  onLessonError: (payload: LessonErrorPayload) => void
  onInteractionStage: (payload: InteractionStagePayload) => void
}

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
  const sendEvent = async (
    event: Omit<UserEvent, 'session_id' | 'chapter'>
  ): Promise<InteractionResult | null> => {
    const { sessionId, chapterInput } = get()
    if (!sessionId) return null
    // 用户主动操作时取消开播倒计时
    stopAutoPlayTimer()
    set({ autoPlayCountdown: null, awaitingAutoPlay: false })
    audioQueue.interruptForQuestion()
    audioQueue.markUserAudio()

    // 提问类事件：用户发言即时显示在会话中，划词内容加说明前缀
    const questionText =
      event.event_type === 'TEXT_SELECTION_ASK'
        ? `帮我解释这段：${event.payload.selected_text ?? ''}`
        : event.event_type === 'CHIP_QUESTION_CLICK'
          ? (event.payload.chip_question ?? '')
          : event.event_type === 'USER_INPUT'
            ? (event.payload.user_message ?? '')
            : ''
    if (!questionText && (event.event_type === 'OPTION_CLICK' || event.event_type === 'CHECKPOINT_RETRY')) {
      // 答题讲评与重讲是实时生成的，先显示生成中
      set({ interactionStage: 'text' })
    }
    if (questionText) {
      set((state) => ({
        interactionStage: 'text',
        messages: [
          ...state.messages,
          { id: nextMessageId(), role: 'user', kind: 'text', text: questionText, createdAt: Date.now() },
          { id: nextMessageId(), role: 'assistant', kind: 'text', text: '我来看看…', createdAt: Date.now() },
        ],
      }))
    }

    try {
      const result = await window.tutorApi.sendInteraction({
        ...event,
        session_id: sessionId,
        chapter: chapterInput,
      })
      set((state) => {
        const nextVariants = { ...state.variants }
        const nextMessages = [...state.messages]
        // 用正式回复替换“我来看看…”占位
        const placeholderIndex = nextMessages.findIndex((m) => m.text === '我来看看…')
        if (placeholderIndex >= 0) {
          nextMessages[placeholderIndex] = {
            id: nextMessages[placeholderIndex].id,
            role: 'assistant',
            kind: 'text',
            text: result.text,
            createdAt: Date.now(),
          }
        } else if (result.text && CHAT_KINDS.has(result.kind)) {
          // 只有讲解类回复进聊天区；重听/提示/节奏等卡片操作只在右侧生效
          nextMessages.push({
            id: nextMessageId(),
            role: 'assistant',
            kind: 'text',
            text: result.text,
            createdAt: Date.now(),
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
        }
      })
      if (result.resolved) {
        void get().loadSessions()
      }
      return result
    } catch (err) {
      set({ error: extractErrorMessage(err), errorCode: null, interactionStage: null })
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
    activeBlockId: null,
    activeSection: null,
    openArtifactId: null,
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
    interactionStage: null,
    playbackRate: 1,
    canResumeCourse: false,
    autoPlayCountdown: null,
    awaitingAutoPlay: false,
    checkpoint: null,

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
      stopAutoPlayTimer()
      set({ autoPlayCountdown: null })
      audioQueue.resumeCourse()
      set({ canResumeCourse: false })
    },

    startPlaybackNow: () => {
      stopAutoPlayTimer()
      set({ autoPlayCountdown: null })
      audioQueue.resumeCourse()
    },

    cancelAutoPlay: () => {
      // 暂不播放：取消倒计时，保持课程冻结，由“继续上课”按钮手动开始
      stopAutoPlayTimer()
      set({ autoPlayCountdown: null })
    },

    continueAfterCheckpoint: () => {
      set({ checkpoint: null })
      audioQueue.resumeCourse()
    },

    retryCheckpoint: async () => {
      const { checkpoint } = get()
      if (!checkpoint) return
      await sendEvent({
        active_block_id: checkpoint.blockId,
        event_type: 'CHECKPOINT_RETRY',
        payload: {},
      })
    },

    onSegmentEnd: (payload) => {
      const { narration, blocks, checkpoint } = get()
      if (payload.source !== 'course' || payload.index == null || checkpoint) return false
      if (narration.length === 0) return false
      const block = blocks.find((b) => b.block_id === payload.block_id)
      if (!block || block.type !== 'KNOWLEDGE_POINT') return false
      // 只在该卡片最后一段讲完后停：下一段仍属于同一张卡片就继续播
      const next = narration[payload.index + 1]
      if (next && next.block_id === payload.block_id) return false
      set({ checkpoint: { blockId: block.block_id } })
      // 语音询问是否听懂，交还提问权（关闭自动朗读时不主动开口）
      const autoPlay = useSettingsStore.getState().settings?.autoPlayAudio ?? true
      if (autoPlay) {
        audioQueue.markUserAudio()
        void window.tutorApi.speak(
          '这个知识点听懂了吗？有哪里没懂，可以直接打字问我。',
          block.block_id,
          null
        )
      }
      return true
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

    loadSession: async (id) => {
      stopAutoPlayTimer()
      audioQueue.stopAll()
      set({ autoPlayCountdown: null, awaitingAutoPlay: false, checkpoint: null })
      try {
        const detail = await window.tutorApi.getSession(id)
        if (!detail) return
        const chapterText = detail.subject
          ? `${detail.subject} ${detail.chapter}`
          : detail.chapter
        const firstBlock = detail.blocks[0] ?? null
        const dbMessages = await window.tutorApi.listSessionMessages(id)
        const messages: ChatMessage[] =
          dbMessages.length > 0
            ? dbMessages.map((m) => ({
                id: m.id,
                role: m.role,
                kind: m.kind,
                text: m.content,
                artifactId: m.artifact_id ?? undefined,
                createdAt: m.created_at,
              }))
            : [
                { id: nextMessageId(), role: 'user', kind: 'text', text: chapterText, createdAt: Date.now() },
                ...(detail.artifact_id
                  ? [artifactMessage(detail.artifact_id, chapterText)]
                  : []),
              ]
        set({
          sessionId: detail.id,
          artifactId: detail.artifact_id || null,
          chapterInput: chapterText,
          blocks: detail.blocks,
          narration: detail.narration ?? [],
          variants: {},
          answers: {},
          activeBlockId: firstBlock ? firstBlock.block_id : null,
          openArtifactId: detail.artifact_id || null,
          streaming: false,
          interactionStage: null,
          error: null,
          errorCode: null,
          errorBlockId: null,
          errorRetryText: null,
          mastered: detail.status === 'MASTERED',
          messages,
        })
      } catch (err) {
        set({ error: extractErrorMessage(err), errorCode: null })
      }
    },

    deleteSession: async (id) => {
      try {
        await window.tutorApi.deleteSession(id)
        if (get().sessionId === id) {
          get().newSession()
        }
        await get().loadSessions()
      } catch (err) {
        set({ error: extractErrorMessage(err), errorCode: null })
      }
    },

    newSession: () => {
      stopAutoPlayTimer()
      audioQueue.stopAll()
      set({ autoPlayCountdown: null, awaitingAutoPlay: false, checkpoint: null })
      set({
        sessionId: null,
        artifactId: null,
        chapterInput: '',
        blocks: [],
        narration: [],
        variants: {},
        answers: {},
        activeBlockId: null,
        openArtifactId: null,
        messages: [],
        streaming: false,
        interactionStage: null,
        error: null,
        errorCode: null,
        errorBlockId: null,
        errorRetryText: null,
        mastered: false,
      })
    },

    openArtifact: (id) => set({ openArtifactId: id }),

    startLesson: async (chapterInput) => {
      stopAutoPlayTimer()
      audioQueue.stopAll()
      // 开课前就置位：首段音频到达时先冻结并起倒计时（主进程整个生成过程才返回）
      set({ autoPlayCountdown: null, awaitingAutoPlay: true, checkpoint: null })
      set({
        sessionId: null,
        artifactId: null,
        chapterInput,
        blocks: [],
        narration: [],
        variants: {},
        answers: {},
        activeBlockId: null,
        openArtifactId: null,
        messages: [{ id: nextMessageId(), role: 'user', kind: 'text', text: chapterInput, createdAt: Date.now() }],
        streaming: true,
        interactionStage: null,
        error: null,
        errorCode: null,
        errorBlockId: null,
        errorRetryText: null,
        mastered: false,
      })
      try {
        const { sessionId, artifactId } = await window.tutorApi.startLesson(chapterInput)
        // 课程一开始就打开右侧产物面板，保证文字卡片与语音同步展示
        set({ sessionId, artifactId, openArtifactId: artifactId })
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

    clearError: () =>
      set({ error: null, errorCode: null, errorBlockId: null, errorRetryText: null }),

    retryError: async () => {
      const { errorCode, errorBlockId, errorRetryText, chapterInput } = get()
      set({ error: null, errorCode: null, errorBlockId: null, errorRetryText: null })
      if (errorCode === 'TTS_FAILED') {
        audioQueue.markUserAudio()
        if (errorBlockId) {
          await get().replayBlock(errorBlockId)
        } else if (errorRetryText) {
          try {
            await window.tutorApi.speak(errorRetryText, null)
          } catch (err) {
            set({ error: extractErrorMessage(err), errorCode: null })
          }
        }
        return
      }
      if (chapterInput) {
        await get().startLesson(chapterInput)
      }
    },

    submitOption: async (blockId, key) => {
      const state = get()
      if (state.answers[blockId]) return
      const quiz =
        state.variants[blockId] ??
        (state.blocks.find((b) => b.block_id === blockId) as InteractiveQuizBlock | undefined)
      if (!quiz || quiz.type !== 'INTERACTIVE_QUIZ') return
      const correct = key === quiz.content.correct_answer
      set({
        activeBlockId: blockId,
        answers: { ...state.answers, [blockId]: { selected: key, correct } },
      })
      await sendEvent({
        active_block_id: blockId,
        event_type: 'OPTION_CLICK',
        payload: { selected_key: key },
      })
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

    adjustPace: async (direction) => {
      const { activeBlockId } = get()
      await sendEvent({
        active_block_id: activeBlockId,
        event_type: 'PACE_ADJUST',
        payload: { pace_direction: direction },
      })
    },

    sendUserInput: async (message) => {
      const { activeBlockId } = get()
      await sendEvent({
        active_block_id: activeBlockId,
        event_type: 'USER_INPUT',
        payload: { user_message: message },
      })
    },

    onBlockReady: (block) => {
      set((state) => {
        if (state.blocks.some((b) => b.block_id === block.block_id)) return state
        return {
          blocks: [...state.blocks, block],
          activeBlockId: state.activeBlockId ?? block.block_id,
        }
      })
    },

    onAudioReady: (payload) => {
      const autoPlay = useSettingsStore.getState().settings?.autoPlayAudio ?? true
      const userTriggered = audioQueue.takeUserAudio()
      if (!autoPlay && !userTriggered) return
      // 首段课程音频到达：先不放，给 3 秒倒计时让用户看清内容再开播
      if (autoPlay && !userTriggered && payload.source === 'course' && get().awaitingAutoPlay) {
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
      if (artifactId) {
        void window.tutorApi.getArtifact(artifactId).then((detail) => {
          if (detail) set({ narration: detail.narration })
        }).catch(() => {
          // 念白加载失败不影响卡片展示
        })
      }
      if (artifactId && blocks.length > 0 && !messages.some((m) => m.artifactId === artifactId)) {
        set({
          streaming: false,
          messages: [...messages, artifactMessage(artifactId, chapterInput)],
        })
      } else {
        set({ streaming: false })
      }
      void get().loadSessions()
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
