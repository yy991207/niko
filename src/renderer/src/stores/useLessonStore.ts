import { create } from 'zustand'
import type {
  AudioReadyPayload,
  InteractionResult,
  LessonBlock,
  LessonErrorPayload,
  UserEvent,
} from '@shared/schemas/ipc'
import type { InteractiveQuizBlock } from '@shared/schemas/lesson.schema'
import { audioQueue } from '../audio/audioQueue'
import { useSettingsStore } from './useSettingsStore'

export interface QuizAnswerState {
  selected: 'A' | 'B' | 'C' | 'D'
  correct: boolean
}

export interface InteractionEntry {
  id: string
  kind: InteractionResult['kind']
  text: string
  variant?: InteractiveQuizBlock | null
}

interface LessonState {
  sessionId: string | null
  chapterInput: string
  blocks: LessonBlock[]
  variants: Record<string, InteractiveQuizBlock>
  answers: Record<string, QuizAnswerState>
  activeBlockId: string | null
  streaming: boolean
  error: string | null
  errorCode: string | null
  interactions: InteractionEntry[]
  mastered: boolean
  idleTriggered: Record<string, boolean>

  startLesson: (chapterInput: string) => Promise<void>
  reset: () => void
  setActiveBlock: (id: string | null) => void
  clearError: () => void
  submitOption: (blockId: string, key: 'A' | 'B' | 'C' | 'D') => Promise<void>
  requestHint: (blockId: string) => Promise<void>
  replayBlock: (blockId: string) => Promise<void>
  askSelection: (blockId: string | null, text: string) => Promise<void>
  clickChip: (blockId: string, question: string) => Promise<void>
  adjustPace: (direction: 'SLOWER' | 'FASTER') => Promise<void>
  triggerIdle: (blockId: string) => Promise<void>
  sendUserInput: (message: string) => Promise<void>
  onBlockReady: (block: LessonBlock) => void
  onAudioReady: (payload: AudioReadyPayload) => void
  onStreamEnd: () => void
  onLessonError: (payload: LessonErrorPayload) => void
}

function extractErrorMessage(err: unknown): string {
  if (err instanceof Error) {
    const idx = err.message.lastIndexOf('Error: ')
    return idx >= 0 ? err.message.slice(idx + 7) : err.message
  }
  return '操作失败，请重试'
}

let entrySeq = 0

export const useLessonStore = create<LessonState>((set, get) => {
  const sendEvent = async (
    event: Omit<UserEvent, 'session_id' | 'chapter'>
  ): Promise<InteractionResult | null> => {
    const { sessionId, chapterInput } = get()
    if (!sessionId) return null
    audioQueue.stopAll()
    audioQueue.markUserAudio()
    try {
      const result = await window.tutorApi.sendInteraction({
        ...event,
        session_id: sessionId,
        chapter: chapterInput,
      })
      const entry: InteractionEntry = {
        id: `i-${++entrySeq}`,
        kind: result.kind,
        text: result.text,
        variant: result.variant_quiz ?? null,
      }
      set((state) => {
        const nextVariants = { ...state.variants }
        if (result.variant_quiz) {
          nextVariants[result.variant_quiz.block_id] = result.variant_quiz
        }
        return {
          interactions: result.text ? [...state.interactions.slice(-19), entry] : state.interactions,
          variants: nextVariants,
          mastered: result.resolved ? true : state.mastered,
        }
      })
      return result
    } catch (err) {
      set({ error: extractErrorMessage(err), errorCode: null })
      return null
    }
  }

  return {
    sessionId: null,
    chapterInput: '',
    blocks: [],
    variants: {},
    answers: {},
    activeBlockId: null,
    streaming: false,
    error: null,
    errorCode: null,
    interactions: [],
    mastered: false,
    idleTriggered: {},

    startLesson: async (chapterInput) => {
      audioQueue.stopAll()
      set({
        sessionId: null,
        chapterInput,
        blocks: [],
        variants: {},
        answers: {},
        activeBlockId: null,
        streaming: true,
        error: null,
        errorCode: null,
        interactions: [],
        mastered: false,
        idleTriggered: {},
      })
      try {
        const { sessionId } = await window.tutorApi.startLesson(chapterInput)
        set({ sessionId })
      } catch (err) {
        set({ streaming: false, error: extractErrorMessage(err) })
      }
    },

    reset: () => {
      audioQueue.stopAll()
      set({
        sessionId: null,
        chapterInput: '',
        blocks: [],
        variants: {},
        answers: {},
        activeBlockId: null,
        streaming: false,
        error: null,
        errorCode: null,
        interactions: [],
        mastered: false,
        idleTriggered: {},
      })
    },

    setActiveBlock: (id) => set({ activeBlockId: id }),

    clearError: () => set({ error: null, errorCode: null }),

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

    triggerIdle: async (blockId) => {
      const state = get()
      if (state.idleTriggered[blockId]) return
      set({ idleTriggered: { ...state.idleTriggered, [blockId]: true } })
      await sendEvent({
        active_block_id: blockId,
        event_type: 'IDLE_TIMEOUT',
        payload: { idle_seconds: 30 },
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
        return { blocks: [...state.blocks, block] }
      })
    },

    onAudioReady: (payload) => {
      const autoPlay = useSettingsStore.getState().settings?.autoPlayAudio ?? true
      const userTriggered = audioQueue.takeUserAudio()
      if (!autoPlay && !userTriggered) return
      audioQueue.enqueue(payload)
    },

    onStreamEnd: () => {
      set({ streaming: false })
    },

    onLessonError: (payload) => {
      set({ error: payload.message, errorCode: payload.code, streaming: false })
    },
  }
})
