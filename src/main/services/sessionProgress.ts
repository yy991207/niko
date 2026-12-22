import { eq } from 'drizzle-orm'
import { getDb } from '../database'
import { learningSessions } from '../database/schema'
import {
  SessionQuizStateSchema,
  SessionQuizUiSchema,
  type QuizAnswer,
  type SessionQuizState,
  type SessionQuizUi,
} from '@shared/schemas/progress.schema'
import type { InteractiveQuizBlock } from '@shared/schemas/lesson.schema'
import type { SessionRuntime } from './lessonState'

// 会话答题进度与检查点的落库读写：刷新/重启后据此恢复答题页与检查点，避免卡死或重复出题

function parseJson<T>(raw: string, schema: { parse: (v: unknown) => T }): T | null {
  if (!raw) return null
  try {
    return schema.parse(JSON.parse(raw))
  } catch {
    return null
  }
}

export function loadQuizState(sessionId: string): SessionQuizState | null {
  const row = getDb()
    .select({ quizStateJson: learningSessions.quizStateJson })
    .from(learningSessions)
    .where(eq(learningSessions.id, sessionId))
    .get()
  if (!row) return null
  return parseJson(row.quizStateJson, SessionQuizStateSchema)
}

export function saveQuizState(sessionId: string, state: SessionQuizState): void {
  getDb()
    .update(learningSessions)
    .set({ quizStateJson: JSON.stringify(state) })
    .where(eq(learningSessions.id, sessionId))
    .run()
}

// 把运行时里的答题进度整理成落库结构
export function serializeRuntimeQuiz(runtime: SessionRuntime): SessionQuizState {
  const selected: Record<string, 'A' | 'B' | 'C' | 'D'> = {}
  for (const [blockId, key] of runtime.selectedAnswers) {
    selected[blockId] = key
  }
  return {
    answered: [...runtime.answered],
    resolved: [...runtime.resolvedQuiz],
    variant_counts: Object.fromEntries(runtime.variantCounts),
    variants: [...runtime.variants.values()],
    variant_to_quiz: Object.fromEntries(runtime.variantToQuiz),
    variant_to_mistake: Object.fromEntries(runtime.variantToMistake),
    quiz_to_mistake: Object.fromEntries(runtime.quizToMistake),
    selected,
    answered_count: runtime.answeredCount,
    correct_count: runtime.correctCount,
  }
}

export function persistRuntimeQuiz(runtime: SessionRuntime): void {
  saveQuizState(runtime.sessionId, serializeRuntimeQuiz(runtime))
}

// 从落库进度恢复运行时答题状态
export function applyQuizStateToRuntime(runtime: SessionRuntime, state: SessionQuizState): void {
  for (const id of state.answered) runtime.answered.add(id)
  for (const id of state.resolved) runtime.resolvedQuiz.add(id)
  for (const [key, count] of Object.entries(state.variant_counts)) {
    runtime.variantCounts.set(key, count)
  }
  for (const variant of state.variants) {
    runtime.variants.set(variant.block_id, variant)
  }
  for (const [key, value] of Object.entries(state.variant_to_quiz)) {
    runtime.variantToQuiz.set(key, value)
  }
  for (const [key, value] of Object.entries(state.variant_to_mistake)) {
    runtime.variantToMistake.set(key, value)
  }
  for (const [key, value] of Object.entries(state.quiz_to_mistake)) {
    runtime.quizToMistake.set(key, value)
  }
  for (const [key, key2] of Object.entries(state.selected)) {
    runtime.selectedAnswers.set(key, key2)
  }
  runtime.answeredCount = state.answered_count
  runtime.correctCount = state.correct_count
}

export function loadQuizUi(sessionId: string): SessionQuizUi | null {
  const row = getDb()
    .select({ quizUiJson: learningSessions.quizUiJson })
    .from(learningSessions)
    .where(eq(learningSessions.id, sessionId))
    .get()
  if (!row) return null
  return parseJson(row.quizUiJson, SessionQuizUiSchema)
}

export function saveQuizUi(sessionId: string, ui: SessionQuizUi): void {
  getDb()
    .update(learningSessions)
    .set({ quizUiJson: JSON.stringify(ui) })
    .where(eq(learningSessions.id, sessionId))
    .run()
}

export function setSessionCheckpoint(sessionId: string, blockId: string): void {
  getDb()
    .update(learningSessions)
    .set({ checkpointBlockId: blockId })
    .where(eq(learningSessions.id, sessionId))
    .run()
}

export function getSessionCheckpoint(sessionId: string): string {
  const row = getDb()
    .select({ checkpointBlockId: learningSessions.checkpointBlockId })
    .from(learningSessions)
    .where(eq(learningSessions.id, sessionId))
    .get()
  return row?.checkpointBlockId ?? ''
}

export function clearSessionCheckpoint(sessionId: string): void {
  getDb()
    .update(learningSessions)
    .set({ checkpointBlockId: '' })
    .where(eq(learningSessions.id, sessionId))
    .run()
}

// 从落库进度组装会话详情需要的答题页数据
export function buildSessionQuizDetail(sessionId: string): {
  variants: InteractiveQuizBlock[]
  answers: Record<string, QuizAnswer>
  limit_reached: Record<string, boolean>
  quiz_queue: string[]
  quiz_index: number
  quiz_finished: boolean
  checkpoint_block_id: string
} {
  const state = loadQuizState(sessionId)
  const ui = loadQuizUi(sessionId)
  const variants = state?.variants ?? []
  const answers: Record<string, QuizAnswer> = {}
  const limitReached: Record<string, boolean> = {}
  if (state) {
    const allQuizzes = new Map<string, InteractiveQuizBlock>()
    for (const variant of state.variants) allQuizzes.set(variant.block_id, variant)
    for (const [blockId, selected] of Object.entries(state.selected)) {
      const quiz = allQuizzes.get(blockId)
      answers[blockId] = {
        selected,
        correct: quiz ? quiz.content.correct_answer === selected : state.resolved.includes(blockId),
      }
    }
    for (const [blockId, count] of Object.entries(state.variant_counts)) {
      if (count >= 3) limitReached[blockId] = true
    }
  }
  return {
    variants,
    answers,
    limit_reached: limitReached,
    quiz_queue: ui?.quiz_queue ?? [],
    quiz_index: ui?.quiz_index ?? 0,
    quiz_finished: ui?.quiz_finished ?? false,
    checkpoint_block_id: getSessionCheckpoint(sessionId),
  }
}

// 会话列表/详情用的正确率：从落库进度计算，重启后仍然保留
export function accuracyFromQuizState(quizStateJson: string): number | null {
  const state = parseJson(quizStateJson, SessionQuizStateSchema)
  if (!state || state.answered_count <= 0) return null
  return state.correct_count / state.answered_count
}
