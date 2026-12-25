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
  SaveSkillInputSchema,
  SkillImportInputSchema,
  SaveMcpInputSchema,
  McpTestInputSchema,
  SaveModelInputSchema,
  SelectModelInputSchema,
  SaveAgentSettingsInputSchema,
  McpImportInputSchema,
  SaveToolsInputSchema,
  SavePluginsInputSchema,
} from './settings.schema'
import type {
  AppSettingsDTO,
  SaveSettingsInput,
  TestConnectionInput,
  SkillConfigDTO,
  SaveSkillInput,
  SkillImportInput,
  SkillImportResult,
  McpServerConfigDTO,
  SaveMcpInput,
  McpTestInput,
  McpTestResult,
  AgentSettingsDTO,
  SaveAgentSettingsInput,
  ModelDTO,
  SaveModelInput,
  ModelListDTO,
  SelectModelInput,
  McpImportInput,
  McpImportResult,
  ToolConfigDTO,
  SaveToolsInput,
  PluginConfigDTO,
  SavePluginsInput,
} from './settings.schema'
import { QuizAnswerSchema, SaveQuizUiInputSchema } from './progress.schema'
import type { QuizAnswer, SaveQuizUiInput } from './progress.schema'
import { TraceItemSchema } from './agent.schema'
import type { TraceItem } from './agent.schema'

// ========== IPC 通道名（invoke：Renderer -> Main） ==========
export type { UserEvent, InteractionResult, ChatImage } from './event.schema'
export type { LessonBlock, InteractiveQuizBlock } from './lesson.schema'
export type { AppSettingsDTO, SaveSettingsInput, TestConnectionInput, TestTtsInput } from './settings.schema'
export type {
  SkillConfigDTO,
  SaveSkillInput,
  SkillImportInput,
  SkillImportResult,
  McpServerConfigDTO,
  SaveMcpInput,
  McpTestInput,
  McpTestResult,
  AgentSettingsDTO,
  SaveAgentSettingsInput,
  ModelDTO,
  SaveModelInput,
  ModelListDTO,
  SelectModelInput,
  McpImportInput,
  McpImportResult,
  ToolConfigDTO,
  SaveToolsInput,
  PluginConfigDTO,
  SavePluginsInput,
} from './settings.schema'
export type { QuizAnswer, SaveQuizUiInput } from './progress.schema'

export const IpcInvoke = {
  // 登录与账户管理
  authCurrent: 'auth:current',
  authLogin: 'auth:login',
  authLogout: 'auth:logout',
  accountsList: 'accounts:list',
  accountsCreate: 'accounts:create',
  accountsDelete: 'accounts:delete',
  settingsGet: 'settings:get',
  settingsSave: 'settings:save',
  settingsTest: 'settings:test',
  speechTest: 'speech:test',
  speechSpeak: 'speech:speak',
  // Skill 配置与 MCP 配置
  skillsList: 'skills:list',
  skillSave: 'skills:save',
  skillDelete: 'skills:delete',
  skillImport: 'skills:import',
  mcpList: 'mcp:list',
  mcpSave: 'mcp:save',
  mcpDelete: 'mcp:delete',
  mcpTest: 'mcp:test',
  mcpImport: 'mcp:import',
  // 模型配置（多条模型，对话框选择当前模型）
  modelsList: 'models:list',
  modelSave: 'models:save',
  modelDelete: 'models:delete',
  modelSelect: 'models:select',
  agentSettingsGet: 'agent:settings:get',
  agentSettingsSave: 'agent:settings:save',
  // 工具开关（内置工具逐项开关）
  toolsGet: 'tools:get',
  toolsSave: 'tools:save',
  // 插件配置（随应用安装的 Pi 扩展包逐项开关）
  pluginsGet: 'plugins:get',
  pluginsSave: 'plugins:save',
  sessionsList: 'sessions:list',
  sessionGet: 'sessions:get',
  sessionCreateFromArtifact: 'sessions:create-from-artifact',
  sessionDelete: 'sessions:delete',
  sessionsDeleteMany: 'sessions:delete-many',
  sessionMessages: 'sessions:messages',
  sessionSaveQuizUi: 'sessions:save-quiz-ui',
  artifactsList: 'artifacts:list',
  artifactGet: 'artifacts:get',
  artifactReadByPath: 'artifacts:read-by-path',
  artifactAudio: 'artifacts:audio',
  artifactRename: 'artifacts:rename',
  artifactDelete: 'artifacts:delete',
  artifactsDeleteMany: 'artifacts:delete-many',
  artifactAttachToSession: 'artifacts:attach-to-session',
  mistakesList: 'mistakes:list',
  mistakesGetQuiz: 'mistakes:get-quiz',
  mistakesAnswer: 'mistakes:answer',
} as const

// ========== 答疑阶段进度（通过 Agent WebSocket 推送，见 agent.schema.ts） ==========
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
  'INTERRUPTED',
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
  modelId: z.string(), // 本会话选中的模型 id，空串表示跟随全局当前模型
})
export type LearningSessionDTO = z.infer<typeof LearningSessionDTOSchema>

// 产物（Agent 生成的文档，独立于会话存在）：内容存 SQLite，按库内虚拟路径寻址
export const ArtifactDTOSchema = z.object({
  id: z.string(),
  // 源对话 id；源对话被删除后为 null
  session_id: z.string().nullable(),
  title: z.string(),
  // lesson 讲义（卡片+讲稿） / document 文档（md、html 等）
  kind: z.enum(['lesson', 'document']),
  // 文档格式：lesson / md / html 等
  format: z.string(),
  // 库内虚拟路径：artifacts/<产物id>/<文件名>
  path: z.string(),
  block_count: z.number(),
  created_at: z.number(),
  updated_at: z.number(),
})
export type ArtifactDTO = z.infer<typeof ArtifactDTOSchema>

export const LearningSessionDetailDTOSchema = LearningSessionDTOSchema.extend({
  blocks: z.array(LessonBlockSchema),
  narration: NarrationSchema,
  // 该会话关联的全部产物（一个对话可关联多个产物），按加入时间升序
  artifacts: z.array(ArtifactDTOSchema),
  // 答题进度（随会话落库，刷新/重启后恢复）
  variants: z.array(InteractiveQuizBlockSchema),
  answers: z.record(z.string(), QuizAnswerSchema),
  limit_reached: z.record(z.string(), z.boolean()),
  quiz_queue: z.array(z.string()),
  quiz_index: z.number(),
  quiz_finished: z.boolean(),
  // 当前停住的检查点卡片（刷新后恢复检查点横幅）
  checkpoint_block_id: z.string(),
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
  // 产物卡片消息对应的产物虚拟路径，点击卡片按路径打开
  artifact_path: z.string().optional(),
  created_at: z.number(),
  // AI 回复的思考过程（步骤 / 技能调用 / 思考内容），默认在前端收起展示
  trace: z.array(TraceItemSchema).optional(),
  // 本轮思考过程耗时（毫秒）
  trace_ms: z.number().optional(),
})
export type ChatMessageDTO = z.infer<typeof ChatMessageDTOSchema>

export const ArtifactDetailDTOSchema = ArtifactDTOSchema.extend({
  blocks: z.array(LessonBlockSchema),
  narration: NarrationSchema,
  audio_ready: z.boolean(),
  // 文档正文（md、html 原文），讲义为空
  content: z.string(),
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

// ========== 登录与账户 ==========
export const AccountDTOSchema = z.object({
  id: z.string(),
  username: z.string(),
  created_at: z.number(),
})
export type AccountDTO = z.infer<typeof AccountDTOSchema>

export const AuthStateSchema = z.object({
  account: AccountDTOSchema.nullable(),
  // 当前登录会话的 Agent WebSocket 访问令牌（未登录为空串）
  ws_token: z.string(),
})
export type AuthState = z.infer<typeof AuthStateSchema>

export const LoginInputSchema = z.object({
  username: z.string().trim().min(1).max(30),
  password: z.string().min(1).max(64),
})
export type LoginInput = z.infer<typeof LoginInputSchema>

export const AccountCreateInputSchema = z.object({
  username: z.string().trim().min(1).max(30),
  password: z.string().min(6).max(64),
})
export type AccountCreateInput = z.infer<typeof AccountCreateInputSchema>

export const AccountDeleteInputSchema = z.object({ id: z.string().min(1) })

// ========== preload 暴露给渲染进程的强类型桥接 API ==========
export interface TutorBridgeApi {
  // Agent WebSocket 服务地址（教学流式通信走 WS，不走 IPC）
  readonly agentWsUrl: string

  // 0. 登录与账户管理
  getAuthState: () => Promise<AuthState>
  login: (input: LoginInput) => Promise<AuthState>
  logout: () => Promise<{ success: boolean }>
  listAccounts: () => Promise<AccountDTO[]>
  createAccount: (input: AccountCreateInput) => Promise<{ success: boolean }>
  deleteAccount: (id: string) => Promise<{ success: boolean }>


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

  // Skill 配置（保存后下一次模型调用自动加载）
  listSkills: () => Promise<SkillConfigDTO[]>
  saveSkill: (input: SaveSkillInput) => Promise<SkillConfigDTO>
  deleteSkill: (id: string) => Promise<{ success: boolean }>
  // 导入技能压缩包（zip）；不传 filePath 时主进程弹出文件选择框
  importSkillZip: (input?: SkillImportInput) => Promise<SkillImportResult>
  // MCP 配置（stdio 服务器由主进程拉起子进程并管理生命周期）
  listMcpServers: () => Promise<McpServerConfigDTO[]>
  saveMcpServer: (input: SaveMcpInput) => Promise<McpServerConfigDTO>
  deleteMcpServer: (id: string) => Promise<{ success: boolean }>
  testMcpServer: (input: McpTestInput) => Promise<McpTestResult>
  // MCP JSON 导入（mcp.json 的 mcpServers 格式，按服务器名新增或覆盖）
  importMcpServers: (input: McpImportInput) => Promise<McpImportResult>
  // 模型配置：多条模型，对话框里选择当前使用的模型
  listModels: () => Promise<ModelListDTO>
  saveModel: (input: SaveModelInput) => Promise<ModelDTO>
  deleteModel: (id: string) => Promise<{ success: boolean }>
  selectModel: (input: SelectModelInput) => Promise<{ success: boolean }>
  // Agent 设置：AGENTS.md、压缩阈值、失败重试
  getAgentSettings: () => Promise<AgentSettingsDTO>
  saveAgentSettings: (input: SaveAgentSettingsInput) => Promise<{ success: boolean }>
  // 工具开关：读取/保存内置工具的启用状态
  getTools: () => Promise<ToolConfigDTO[]>
  saveTools: (input: SaveToolsInput) => Promise<{ success: boolean }>
  // 插件配置：读取/保存插件的启用状态
  getPlugins: () => Promise<PluginConfigDTO[]>
  savePlugins: (input: SavePluginsInput) => Promise<{ success: boolean }>

  // 2. 本地学情与错题本
  listSessions: () => Promise<LearningSessionDTO[]>
  getSession: (id: string) => Promise<LearningSessionDetailDTO | null>
  createSessionFromArtifact: (artifactId: string) => Promise<{ sessionId: string }>
  // 把已有产物添加到当前对话；sessionId 为空（新会话）时自动创建会话并返回其 id
  attachArtifactToSession: (
    artifactId: string,
    sessionId: string | null
  ) => Promise<{ success: boolean; sessionId: string }>
  deleteSession: (id: string) => Promise<{ success: boolean }>
  deleteSessions: (ids: string[]) => Promise<{ success: boolean }>
  listSessionMessages: (sessionId: string) => Promise<ChatMessageDTO[]>
  saveSessionQuizUi: (input: SaveQuizUiInput) => Promise<{ success: boolean }>
  listArtifacts: () => Promise<ArtifactDTO[]>
  getArtifact: (id: string) => Promise<ArtifactDetailDTO | null>
  // 按库内虚拟路径读取产物内容（打开文件统一走路径）
  readArtifactByPath: (path: string) => Promise<ArtifactDetailDTO | null>
  // 读取产物已预生成的整份课程讲解音频（按讲稿顺序），用于刷新/重进课程后恢复整课播放
  getArtifactAudio: (id: string) => Promise<AudioReadyPayload[]>
  renameArtifact: (id: string, title: string) => Promise<{ success: boolean }>
  deleteArtifact: (id: string) => Promise<{ success: boolean }>
  deleteArtifacts: (ids: string[]) => Promise<{ success: boolean }>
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

export const AttachArtifactInputSchema = z.object({
  artifactId: z.string().min(1),
  // 新会话还没有会话记录时为 null，由主进程创建会话后再关联产物
  sessionId: z.string().min(1).nullable(),
})

export const ArtifactPathInputSchema = z.object({
  path: z.string().trim().min(1).max(500),
})

export const BatchDeleteInputSchema = z.object({
  ids: z.array(z.string().min(1)).min(1).max(500),
})

export const AnswerMistakeInputSchema = z.object({
  id: z.string(),
  selectedKey: z.enum(['A', 'B', 'C', 'D']),
})

export const InteractionInputSchema = UserEventSchema

export const IpcSchemas = {
  authLogin: LoginInputSchema,
  accountsCreate: AccountCreateInputSchema,
  accountsDelete: AccountDeleteInputSchema,
  sessionSaveQuizUi: SaveQuizUiInputSchema,
  settingsGet: z.undefined(),
  settingsSave: SaveSettingsInputSchema,
  settingsTest: TestConnectionInputSchema,
  speechTest: TestTtsInputSchema,
  speechSpeak: SpeakInputSchema,
  skillSave: SaveSkillInputSchema,
  skillImport: SkillImportInputSchema,
  mcpSave: SaveMcpInputSchema,
  mcpTest: McpTestInputSchema,
  mcpImport: McpImportInputSchema,
  modelSave: SaveModelInputSchema,
  modelSelect: SelectModelInputSchema,
  agentSettingsSave: SaveAgentSettingsInputSchema,
  toolsSave: SaveToolsInputSchema,
  pluginsSave: SavePluginsInputSchema,
  artifactRename: RenameArtifactInputSchema,
  artifactAttach: AttachArtifactInputSchema,
  artifactPath: ArtifactPathInputSchema,
  batchDelete: BatchDeleteInputSchema,
  mistakesAnswer: AnswerMistakeInputSchema,
  interactionResult: InteractionResultSchema,
  appSettingsDTO: AppSettingsDTOSchema,
}
