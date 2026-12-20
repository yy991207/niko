import { desc, eq } from 'drizzle-orm'
import { z } from 'zod'
import { getDb } from '../database'
import { learningSessions, mistakeRecords } from '../database/schema'
import type {
  AnswerMistakeResult,
  LearningSessionDTO,
  LearningSessionDetailDTO,
  MistakeRecordDTO,
} from '@shared/schemas/ipc'
import {
  InteractiveQuizBlockSchema,
  LessonBlockSchema,
  type InteractiveQuizBlock,
  type LessonBlock,
} from '@shared/schemas/lesson.schema'
import { getRuntime } from './lessonState'

const SessionStatusSchema = z.enum(['IN_PROGRESS', 'MASTERED'])

export function listSessions(): LearningSessionDTO[] {
  const rows = getDb()
    .select()
    .from(learningSessions)
    .orderBy(desc(learningSessions.updatedAt))
    .all()
  return rows.map((row) => {
    const runtime = getRuntime(row.id)
    const accuracy =
      runtime && runtime.answeredCount > 0 ? runtime.correctCount / runtime.answeredCount : null
    return {
      id: row.id,
      subject: row.subject,
      chapter: row.chapter,
      status: SessionStatusSchema.catch('IN_PROGRESS').parse(row.status),
      created_at: row.createdAt,
      updated_at: row.updatedAt,
      accuracy,
    }
  })
}

export function getSession(id: string): LearningSessionDetailDTO | null {
  const row = getDb().select().from(learningSessions).where(eq(learningSessions.id, id)).get()
  if (!row) return null
  let blocks: LessonBlock[] = []
  try {
    blocks = z.array(LessonBlockSchema).parse(JSON.parse(row.blocksJson))
  } catch {
    blocks = []
  }
  return {
    id: row.id,
    subject: row.subject,
    chapter: row.chapter,
    status: SessionStatusSchema.catch('IN_PROGRESS').parse(row.status),
    created_at: row.createdAt,
    updated_at: row.updatedAt,
    accuracy: null,
    blocks,
  }
}

export function listMistakes(): MistakeRecordDTO[] {
  const rows = getDb()
    .select()
    .from(mistakeRecords)
    .orderBy(desc(mistakeRecords.createdAt))
    .all()
  const result: MistakeRecordDTO[] = []
  for (const row of rows) {
    try {
      const question = InteractiveQuizBlockSchema.parse(JSON.parse(row.questionJson))
      result.push({
        id: row.id,
        session_id: row.sessionId,
        chapter: row.chapter,
        question,
        wrong_key: row.wrongKey as 'A' | 'B' | 'C' | 'D',
        retry_count: row.retryCount,
        is_resolved: row.isResolved === 1,
        created_at: row.createdAt,
      })
    } catch {
      // 忽略损坏的错题记录
    }
  }
  return result
}

export function getMistakeQuiz(id: string): InteractiveQuizBlock | null {
  const row = getDb().select().from(mistakeRecords).where(eq(mistakeRecords.id, id)).get()
  if (!row) return null
  try {
    return InteractiveQuizBlockSchema.parse(JSON.parse(row.questionJson))
  } catch {
    return null
  }
}

export function answerMistake(
  id: string,
  selectedKey: 'A' | 'B' | 'C' | 'D'
): AnswerMistakeResult {
  const row = getDb().select().from(mistakeRecords).where(eq(mistakeRecords.id, id)).get()
  if (!row) {
    throw new Error('错题记录不存在')
  }
  const question = InteractiveQuizBlockSchema.parse(JSON.parse(row.questionJson))
  const correct = question.content.correct_answer === selectedKey
  const resolved = correct || row.isResolved === 1
  getDb()
    .update(mistakeRecords)
    .set({ retryCount: row.retryCount + 1, isResolved: resolved ? 1 : 0 })
    .where(eq(mistakeRecords.id, id))
    .run()
  return { correct, is_resolved: resolved, question }
}
