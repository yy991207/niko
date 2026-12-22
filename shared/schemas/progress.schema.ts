import { z } from 'zod'
import { InteractiveQuizBlockSchema } from './lesson.schema'

// 答题页作答结果（前端展示 + 落库恢复）
export const QuizAnswerSchema = z.object({
  selected: z.enum(['A', 'B', 'C', 'D']),
  correct: z.boolean(),
})
export type QuizAnswer = z.infer<typeof QuizAnswerSchema>

// 服务端保存的会话答题进度（随会话落库，刷新/重启后恢复）
export const SessionQuizStateSchema = z.object({
  // 已作答的原始小测题 block_id
  answered: z.array(z.string()).default([]),
  // 已答对的原始小测题 block_id
  resolved: z.array(z.string()).default([]),
  // 每道原始小测题已生成的变式题数量（用于变式题轮次上限）
  variant_counts: z.record(z.string(), z.number()).default({}),
  // 变式题卡片（只属于当前会话，不写入产物）
  variants: z.array(InteractiveQuizBlockSchema).default([]),
  // 变式题 -> 原题 block_id
  variant_to_quiz: z.record(z.string(), z.string()).default({}),
  // 变式题 -> 关联的错题记录 id
  variant_to_mistake: z.record(z.string(), z.string()).default({}),
  // 原始小测题 -> 关联的错题记录 id
  quiz_to_mistake: z.record(z.string(), z.string()).default({}),
  // 已作答题目所选选项（刷新后还原答题页判定）
  selected: z.record(z.string(), z.enum(['A', 'B', 'C', 'D'])).default({}),
  answered_count: z.number().default(0),
  correct_count: z.number().default(0),
})
export type SessionQuizState = z.infer<typeof SessionQuizStateSchema>

// 前端答题页进度（一次一题的题号与队列）
export const SessionQuizUiSchema = z.object({
  quiz_queue: z.array(z.string()).default([]),
  quiz_index: z.number().default(0),
  quiz_finished: z.boolean().default(false),
})
export type SessionQuizUi = z.infer<typeof SessionQuizUiSchema>

export const SaveQuizUiInputSchema = z.object({
  sessionId: z.string().min(1),
  quizQueue: z.array(z.string()).max(500),
  quizIndex: z.number().int().min(0).max(500),
  quizFinished: z.boolean(),
})
export type SaveQuizUiInput = z.infer<typeof SaveQuizUiInputSchema>
