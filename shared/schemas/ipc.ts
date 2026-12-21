import { z } from 'zod'
import { InteractiveQuizBlockSchema, LessonBlockSchema, NarrationSchema } from './lesson.schema'
import type { InteractiveQuizBlock, LessonBlock, NarrationSegment } from './lesson.schema'
import { InteractionResultSchema, UserEventSchema } from './event.schema'
import type { InteractionResult, UserEvent } from './event.schema'
import {
  AppSettingsDTOSchema,
  SaveSettingsInputSchema,
  TestConnectionInputSchema,
  TestTtsInput,
  TestTtsInputSchema,
} from './settings.schema'
import type { AppSettingsDTO, SaveSettingsInput, TestConnectionInput } from './settings.schema'

// ========== IPC 通道名（invoke：Renderer -> Main） ==========
export type { UserEvent, InteractionResult } from './event.schema'
export type { LessonBlock, InteractiveQuizBlock } from './lesson.schema'
export type { AppSettingsDTO, SaveSettingsInput, TestConnectionInput, TestTtsInput } from './settings.schema'

export const IpcInvoke = {
  settingsGet: 'settings:get',
  settingsSave: 'settings:save',
  settingsTest: 'settings:test',
  speechTest: 'speech:test',
  speechSpeak: 'speech:speak',
  lessonStart: 'lesson:start',
  lessonInteraction: 'teaching:handle-event',
  sessionsList: 'sessions:list',
  sessionGet: 'sessions:get',
  sessionDelete: 'sessions:delete',
  sessionMessages: 'sessions:messages',
  artifactsList: 'artifacts:list',
  artifactGet: 'artifacts:get',
  artifactRename: 'artifacts:rename',
  artifactDelete: 'artifacts:delete',
  mistakesList: 'mistakes:list',
  mistakesGetQuiz: 'mistakes:get-quiz',
  mistakesAnswer: 'mistakes:answer',
} as const

// ========== IPC 事件名（send：Main -> Renderer 流式推送） ==========
export const IpcEvent = {
  lessonBlockReady: 'lesson:block-ready',
  lessonAudioReady: 'lesson:audio-ready',
  lessonStreamEnd: 'lesson:stream-end',
  lessonError: 'lesson:error',
  interactionStage: 'lesson:interaction-stage',
} as const

// 答疑处理的两个阶段：文本生成完成 / 语音生成完成
export const InteractionStagePayloadSchema = z.object({
  session_id: z.string(),
  stage: z.enum(['text_done', 'voice_done']),
})
export type InteractionStagePayload = z.infer<typeof InteractionStagePayloadSchema>

// ========== 下行流式事件载荷 ==========
export const AudioReadyPayloadSchema = z.object({
  audio_id: z.string(),
  block_id: z.string().nullable(), // 关联的卡片 ID，用于音画同步高亮；交互回复为 null
  section: z.string().nullable().optional(), // 关联的卡片区块 ID（如 definition / analysis / solution）
  // 在线音色输出 mp3，本地音色输出 wav
  mime_type: z.enum(['audio/mpeg', 'audio/wav']),
  data_base64: z.string(),
  rate: z.number().min(0.8).max(1.5),
  // course=课程讲解（可续播），temp=答疑等临时语音（播完即止）
  source: z.enum(['course', 'temp']).default('course'),
  // 在课程中的分段序号，用于断点续播
  index: z.number().optional(),
  // 该段播完后的停顿毫秒数
  pause_ms: z.number().optional(),
  // 该段播完是否为知识点检查点（由主进程按讲稿结构判定，前端不用自己算）
  checkpoint: z.boolean().optional(),
})
export type AudioReadyPayload = z.infer<typeof AudioReadyPayloadSchema>

export const StreamEndPayloadSchema = z.object({
  session_id: z.string(),
})
export type StreamEndPayload = z.infer<typeof StreamEndPayloadSchema>

export const LessonErrorCodeSchema = z.enum([
  'NOT_CONFIGURED',
  'TTS_FAILED',
  'INVALID_API_KEY',
  'INSUFFICIENT_BALANCE',
  'TIMEOUT',
  'NETWORK_ERROR',
  'MODEL_ERROR',
  'PARSE_ERROR',
  'UNKNOWN',
])
export type LessonErrorCode = z.infer<typeof LessonErrorCodeSchema>

export const LessonErrorPayloadSchema = z.object({
  code: LessonErrorCodeSchema,
  message: z.string(), // 中文友好提示
  session_id: z.string().nullable(),
  block_id: z.string().nullable().optional(), // 语音失败时关联的卡片 ID
  retry_text: z.string().optional(), // 交互语音失败时用于重试的讲稿文本
})
export type LessonErrorPayload = z.infer<typeof LessonErrorPayloadSchema>

// ========== 本地学情 / 错题本 DTO ==========
export const LearningSessionDTOSchema = z.object({
  id: z.string(),
  subject: z.string(),
  chapter: z.string(),
  status: z.enum(['IN_PROGRESS', 'MASTERED']),
  artifact_id: z.string(),
  created_at: z.number(),
  updated_at: z.number(),
  accuracy: z.number().nullable(), // 本节正确率（0~1），无答题记录时为 null
})
export type LearningSessionDTO = z.infer<typeof LearningSessionDTOSchema>

export const LearningSessionDetailDTOSchema = LearningSessionDTOSchema.extend({
  blocks: z.array(LessonBlockSchema),
  narration: NarrationSchema,
})
export type LearningSessionDetailDTO = z.infer<typeof LearningSessionDetailDTOSchema>

// 会话聊天消息（持久化在本地数据库）
export const ChatMessageDTOSchema = z.object({
  id: z.string(),
  session_id: z.string(),
  role: z.enum(['user', 'assistant']),
  kind: z.enum(['text', 'artifact']),
  content: z.string(),
  artifact_id: z.string().nullable(),
  created_at: z.number(),
})
export type ChatMessageDTO = z.infer<typeof ChatMessageDTOSchema>

// 产物（一节课生成的教辅内容，独立于会话存在）
export const ArtifactDTOSchema = z.object({
  id: z.string(),
  session_id: z.string(),
  title: z.string(),
  block_count: z.number(),
  created_at: z.number(),
  updated_at: z.number(),
})
export type ArtifactDTO = z.infer<typeof ArtifactDTOSchema>

export const ArtifactDetailDTOSchema = ArtifactDTOSchema.extend({
  blocks: z.array(LessonBlockSchema),
  narration: NarrationSchema,
  audio_ready: z.boolean(),
})
export type ArtifactDetailDTO = z.infer<typeof ArtifactDetailDTOSchema>

export type { NarrationSegment }

export const MistakeRecordDTOSchema = z.object({
  id: z.string(),
  session_id: z.string(),
  chapter: z.string(),
  question: InteractiveQuizBlockSchema,
  wrong_key: z.enum(['A', 'B', 'C', 'D']),
  retry_count: z.number(),
  is_resolved: z.boolean(),
  created_at: z.number(),
})
export type MistakeRecordDTO = z.infer<typeof MistakeRecordDTOSchema>

export const TestTtsResultSchema = z.object({
  ok: z.boolean(),
  message: z.string(),
  audio: AudioReadyPayloadSchema.nullable(),
})
export type TestTtsResult = z.infer<typeof TestTtsResultSchema>

export const AnswerMistakeResultSchema = z.object({
  correct: z.boolean(),
  is_resolved: z.boolean(),
  question: InteractiveQuizBlockSchema,
})
export type AnswerMistakeResult = z.infer<typeof AnswerMistakeResultSchema>

// ========== preload 暴露给渲染进程的强类型桥接 API ==========
export interface TutorBridgeApi {
  // 1. 配置管理
  getSettings: () => Promise<AppSettingsDTO>
  saveSettings: (input: SaveSettingsInput) => Promise<{ success: boolean }>
  testConnection: (input: TestConnectionInput) => Promise<{ ok: boolean; message: string }>
  testTts: (input: TestTtsInput) => Promise<TestTtsResult>
  speak: (
    text: string,
    blockId: string | null,
    section?: string | null
  ) => Promise<AudioReadyPayload>

  // 2. 教学指令（触发主进程流式生成）
  startLesson: (chapter: string) => Promise<{ sessionId: string; artifactId: string }>
  sendInteraction: (event: UserEvent) => Promise<InteractionResult>

  // 3. 流式下行事件监听（Main -> Renderer），返回取消监听函数
  onBlockReady: (callback: (block: LessonBlock) => void) => () => void
  onAudioReady: (callback: (payload: AudioReadyPayload) => void) => () => void
  onStreamEnd: (callback: (payload: StreamEndPayload) => void) => () => void
  onLessonError: (callback: (payload: LessonErrorPayload) => void) => () => void
  onInteractionStage: (callback: (payload: InteractionStagePayload) => void) => () => void

  // 4. 本地学情与错题本
  listSessions: () => Promise<LearningSessionDTO[]>
  getSession: (id: string) => Promise<LearningSessionDetailDTO | null>
  deleteSession: (id: string) => Promise<{ success: boolean }>
  listSessionMessages: (sessionId: string) => Promise<ChatMessageDTO[]>
  listArtifacts: () => Promise<ArtifactDTO[]>
  getArtifact: (id: string) => Promise<ArtifactDetailDTO | null>
  renameArtifact: (id: string, title: string) => Promise<{ success: boolean }>
  deleteArtifact: (id: string) => Promise<{ success: boolean }>
  listMistakes: () => Promise<MistakeRecordDTO[]>
  getMistakeQuiz: (id: string) => Promise<InteractiveQuizBlock | null>
  answerMistake: (id: string, selectedKey: 'A' | 'B' | 'C' | 'D') => Promise<AnswerMistakeResult>
}

// 运行时校验用的输入 Schema（主进程 IPC 入口统一用它们校验）
export const SpeakInputSchema = z.object({
  text: z.string().trim().min(1),
  blockId: z.string().nullable(),
  section: z.string().nullable().optional(),
})

export const StartLessonInputSchema = z.object({
  chapter: z.string().trim().min(1),
})

export const RenameArtifactInputSchema = z.object({
  id: z.string().min(1),
  title: z.string().trim().min(1).max(100),
})

export const AnswerMistakeInputSchema = z.object({
  id: z.string(),
  selectedKey: z.enum(['A', 'B', 'C', 'D']),
})

export const InteractionInputSchema = UserEventSchema

export const IpcSchemas = {
  settingsGet: z.undefined(),
  settingsSave: SaveSettingsInputSchema,
  settingsTest: TestConnectionInputSchema,
  speechTest: TestTtsInputSchema,
  speechSpeak: SpeakInputSchema,
  lessonStart: StartLessonInputSchema,
  lessonInteraction: InteractionInputSchema,
  artifactRename: RenameArtifactInputSchema,
  mistakesAnswer: AnswerMistakeInputSchema,
  interactionResult: InteractionResultSchema,
  appSettingsDTO: AppSettingsDTOSchema,
}
