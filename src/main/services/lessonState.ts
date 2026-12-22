import type { InteractiveQuizBlock, LessonBlock } from '@shared/schemas/lesson.schema'

export type PaceMode = 'NORMAL' | 'SLOWER' | 'FASTER'

export interface SessionRuntime {
  sessionId: string
  artifactId: string
  subject: string
  chapter: string
  blocks: Map<string, LessonBlock>
  variants: Map<string, InteractiveQuizBlock>
  answered: Set<string>
  resolvedQuiz: Set<string>
  variantToMistake: Map<string, string>
  variantToQuiz: Map<string, string>
  // 原题答错后对应的错题记录 ID，供学生主动生成变式题时关联
  quizToMistake: Map<string, string>
  // 已作答题目所选选项（刷新后还原答题页判定）
  selectedAnswers: Map<string, 'A' | 'B' | 'C' | 'D'>
  // 每道原始小测题已生成的变式题数量，用于限制变式轮次
  variantCounts: Map<string, number>
  pace: PaceMode
  quizTotal: number
  answeredCount: number
  correctCount: number
}

const sessions = new Map<string, SessionRuntime>()

export function createRuntime(
  sessionId: string,
  subject: string,
  chapter: string,
  artifactId = ''
): SessionRuntime {
  const runtime: SessionRuntime = {
    sessionId,
    artifactId,
    subject,
    chapter,
    blocks: new Map(),
    variants: new Map(),
    answered: new Set(),
    resolvedQuiz: new Set(),
    variantToMistake: new Map(),
    variantToQuiz: new Map(),
    quizToMistake: new Map(),
    selectedAnswers: new Map(),
    variantCounts: new Map(),
    pace: 'NORMAL',
    quizTotal: 0,
    answeredCount: 0,
    correctCount: 0,
  }
  sessions.set(sessionId, runtime)
  return runtime
}

export function getRuntime(sessionId: string): SessionRuntime | undefined {
  return sessions.get(sessionId)
}

// 清除会话的内存运行时（如绑定的产物被删除后，后续交互需按数据库重新恢复）
export function deleteRuntime(sessionId: string): void {
  sessions.delete(sessionId)
}
