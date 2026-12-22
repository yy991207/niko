import { z } from 'zod'

// 语音讲稿分段：section 与页面区块一一对应，兼容旧数据的整段字符串
export const VoiceSegmentSchema = z.object({
  section: z.string(),
  text: z.string(),
})
export const VoiceScriptSchema = z.union([z.string(), z.array(VoiceSegmentSchema)])
export type VoiceSegment = z.infer<typeof VoiceSegmentSchema>

// 产物级逐字稿：开场、卡片讲解、衔接语、收束语按播放顺序串成一份
export const NarrationSegmentSchema = VoiceSegmentSchema.extend({
  block_id: z.string().nullable().default(null),
  // 朗读文本：在正文前补上卡片标题与区块标签，页面显示仍用 text
  speech: z.string().optional(),
  // 该段播完后的停顿毫秒数，用来形成课堂节奏
  pause_ms: z.number().optional(),
})
export const NarrationSchema = z.array(NarrationSegmentSchema)
export type NarrationSegment = z.infer<typeof NarrationSegmentSchema>

export function splitVoiceScript(voiceScript: z.infer<typeof VoiceScriptSchema>): VoiceSegment[] {
  if (typeof voiceScript === 'string') {
    return voiceScript.trim() ? [{ section: '', text: voiceScript }] : []
  }
  return voiceScript.filter((seg) => seg.text.trim().length > 0)
}

// 0. 课程目录 / 导学卡片（课程生成的第一个卡片，供预览区左侧目录导航使用）
export const OUTLINE_BLOCK_ID = 'outline'

export const OutlineItemKindSchema = z.enum([
  'KNOWLEDGE_POINT',
  'EXAMPLE_PROBLEM',
  'PITFALL_ANALYSIS',
  'INTERACTIVE_QUIZ',
])
export type OutlineItemKind = z.infer<typeof OutlineItemKindSchema>

export const OutlineItemSchema = z.object({
  id: z.string(),
  kind: OutlineItemKindSchema,
  block_id: z.string(), // 点击目录跳转的目标卡片 block_id
  title: z.string(),
  summary: z.string().default(''),
})
export type OutlineItem = z.infer<typeof OutlineItemSchema>

export const CourseOutlineBlockSchema = z.object({
  block_id: z.literal(OUTLINE_BLOCK_ID),
  type: z.literal('COURSE_OUTLINE'),
  title: z.string(),
  content: z.object({
    intro: z.string().default(''),
    objectives: z.array(z.string()).default([]),
    items: z.array(OutlineItemSchema).min(1),
  }),
  voice_script: VoiceScriptSchema.default([]),
})
export type CourseOutlineBlock = z.infer<typeof CourseOutlineBlockSchema>

// 1. 知识梳理卡片
export const KnowledgePointBlockSchema = z.object({
  block_id: z.string(),
  type: z.literal('KNOWLEDGE_POINT'),
  title: z.string(),
  content: z.object({
    definition: z.string(), // 核心概念定义（支持 LaTeX）
    tips: z.array(z.string()).max(3), // 温馨提示（做题隐含规则）
    preset_questions: z.array(z.string()).max(2), // 卡片底部“猜你想问”快捷胶囊
  }),
  voice_script: VoiceScriptSchema, // 分段口语化讲课稿（严禁出现 LaTeX 源码符号）
})

// 2. 典例精讲卡片
export const ExampleProblemBlockSchema = z.object({
  block_id: z.string(),
  type: z.literal('EXAMPLE_PROBLEM'),
  title: z.string(),
  content: z.object({
    question: z.string(),
    analysis: z.string(), // 破题思路
    solution: z.string(), // 规范解答步骤（含单位）
  }),
  voice_script: VoiceScriptSchema,
})

// 3. 易错剖析卡片
export const PitfallAnalysisBlockSchema = z.object({
  block_id: z.string(),
  type: z.literal('PITFALL_ANALYSIS'),
  title: z.string(),
  content: z.object({
    pitfall_name: z.string(), // 易错点命名（如：忽略 0 的特殊性）
    trap_question: z.string(), // 针对性陷阱例题
    answer: z.string(),
    attention: z.string(), // 一句话避坑注意
  }),
  voice_script: VoiceScriptSchema,
})

// 4. 同步小测卡片（前端默认隐藏 correct_answer 与 analysis）
export const InteractiveQuizBlockSchema = z.object({
  block_id: z.string(),
  type: z.literal('INTERACTIVE_QUIZ'),
  title: z.string(),
  difficulty: z.enum(['BASIC', 'APPLICATION', 'TRAP']), // 基础题 / 应用题 / 易错陷阱题
  content: z.object({
    question: z.string(),
    options: z
      .array(
        z.object({
          key: z.enum(['A', 'B', 'C', 'D']),
          text: z.string(),
        })
      )
      .length(4),
    correct_answer: z.enum(['A', 'B', 'C', 'D']),
    hint: z.string(), // 点击“我需要一点提示”时播报的启发线索
    analysis: z.string(), // 答错或交卷后展开的解析
    attention: z.string(), // 易错提醒
  }),
  voice_script: VoiceScriptSchema,
})

export const LessonBlockSchema = z.discriminatedUnion('type', [
  CourseOutlineBlockSchema,
  KnowledgePointBlockSchema,
  ExampleProblemBlockSchema,
  PitfallAnalysisBlockSchema,
  InteractiveQuizBlockSchema,
])

// 大模型输出协议的对外包装：每节课由若干张卡片组成（数组由流式解析器逐块产出）
export const LessonBlockArraySchema = z.array(LessonBlockSchema)

export type KnowledgePointBlock = z.infer<typeof KnowledgePointBlockSchema>
export type ExampleProblemBlock = z.infer<typeof ExampleProblemBlockSchema>
export type PitfallAnalysisBlock = z.infer<typeof PitfallAnalysisBlockSchema>
export type InteractiveQuizBlock = z.infer<typeof InteractiveQuizBlockSchema>
export type LessonBlock = z.infer<typeof LessonBlockSchema>

// 课程第一个非目录正片卡片（播放/选中默认定位用）
export function firstContentBlockId(blocks: LessonBlock[]): string | null {
  return blocks.find((block) => block.type !== 'COURSE_OUTLINE')?.block_id ?? null
}

export function isOutlineBlock(block: LessonBlock): block is CourseOutlineBlock {
  return block.type === 'COURSE_OUTLINE'
}
