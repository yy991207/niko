import { z } from 'zod'
import {
  AppSettingsDTOSchema,
  SaveSettingsInputSchema,
  TestConnectionInputSchema,
  TestTtsInput,
  TestTtsInputSchema,
  SaveMcpInputSchema,
  McpTestInputSchema,
  SaveModelInputSchema,
  SelectModelInputSchema,
  SetSessionThinkingInputSchema,
  SetSessionModelIsolatedInputSchema,
  ModelListInputSchema,
  FetchModelListInputSchema,
  SaveAgentSettingsInputSchema,
  McpImportInputSchema,
  SaveToolsInputSchema,
  SavePluginsInputSchema,
  SkillDTOSchema,
  SaveSkillEnabledInputSchema,
  SkillFilesInputSchema,
  SaveSkillFileInputSchema,
  ImportSkillZipInputSchema,
} from './settings.schema'
import type {
  AppSettingsDTO,
  SaveSettingsInput,
  TestConnectionInput,
  McpServerConfigDTO,
  SaveMcpInput,
  McpTestInput,
  McpTestResult,
  AgentSettingsDTO,
  SaveAgentSettingsInput,
  ModelProviderDTO,
  SaveModelInput,
  ModelListDTO,
  SelectModelInput,
  SetSessionThinkingInput,
  SetSessionModelIsolatedInput,
  FetchModelListInput,
  FetchModelListResult,
  McpImportInput,
  McpImportResult,
  ToolConfigDTO,
  SaveToolsInput,
  PluginConfigDTO,
  SavePluginsInput,
  SkillDTO,
  SaveSkillEnabledInput,
  SkillFilesInput,
  SaveSkillFileInput,
  ImportSkillZipInput,
  ModelListInput,
} from './settings.schema'
import { ChatTimelineItemSchema, TraceItemSchema, type SessionTokenUsage } from './agent.schema'

// ========== IPC 通道名（invoke：Renderer -> Main） ==========
export type { ChatImage } from './event.schema'
export type { SessionTokenUsage } from './agent.schema'
export type { AppSettingsDTO, SaveSettingsInput, TestConnectionInput, TestTtsInput } from './settings.schema'
export type {
  McpServerConfigDTO,
  SaveMcpInput,
  McpTestInput,
  McpTestResult,
  AgentSettingsDTO,
  SaveAgentSettingsInput,
  ModelProviderDTO,
  ModelEntryDTO,
  SaveModelInput,
  ModelListDTO,
  SelectModelInput,
  SetSessionThinkingInput,
  SetSessionModelIsolatedInput,
  FetchModelListInput,
  FetchModelListResult,
  McpImportInput,
  McpImportResult,
  ToolConfigDTO,
  SaveToolsInput,
  PluginConfigDTO,
  SavePluginsInput,
  SkillDTO,
  SaveSkillEnabledInput,
  SkillFilesInput,
  SaveSkillFileInput,
  ImportSkillZipInput,
  ModelListInput,
} from './settings.schema'

export const IpcInvoke = {
  // 登录与账户管理
  authCurrent: 'auth:current',
  authLogin: 'auth:login',
  authLogout: 'auth:logout',
  accountsList: 'accounts:list',
  accountsCreate: 'accounts:create',
  accountsDelete: 'accounts:delete',
  // 应用外观：把主进程原生外观（毛玻璃材质深浅）同步为当前肤色
  nativeThemeSet: 'app:native-theme',
  settingsGet: 'settings:get',
  settingsSave: 'settings:save',
  settingsTest: 'settings:test',
  speechTest: 'speech:test',
  speechSpeak: 'speech:speak',
  // MCP 配置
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
  sessionThinkingSet: 'models:set-session-thinking',
  sessionModelIsolatedSet: 'models:set-session-isolated',
  modelsFetchAvailable: 'models:fetch-available',
  agentSettingsGet: 'agent:settings:get',
  agentSettingsSave: 'agent:settings:save',
  // 工具开关（内置工具逐项开关）
  toolsGet: 'tools:get',
  toolsSave: 'tools:save',
  // 插件配置（随应用安装的 Pi 扩展包逐项开关）
  pluginsGet: 'plugins:get',
  pluginsSave: 'plugins:save',
  // Skill 配置（zip 导入、逐项开关、编辑文件内容，存数据库按账户隔离）
  skillsList: 'skills:list',
  skillsFiles: 'skills:files',
  skillsSaveFile: 'skills:save-file',
  skillsImport: 'skills:import',
  skillsSetEnabled: 'skills:set-enabled',
  skillsDelete: 'skills:delete',
  sessionsList: 'sessions:list',
  sessionGet: 'sessions:get',
  sessionDelete: 'sessions:delete',
  sessionsDeleteMany: 'sessions:delete-many',
  sessionRename: 'sessions:rename',
  sessionSetWorkspace: 'sessions:set-workspace',
  workspacesList: 'workspaces:list',
  workspaceCreate: 'workspaces:create',
  workspacesDelete: 'workspaces:delete',
  workspacePickFolder: 'workspaces:pick-folder',
  sessionMessages: 'sessions:messages',
  sessionUsage: 'sessions:usage',
  sessionExport: 'sessions:export',
  artifactsList: 'artifacts:list',
  artifactGet: 'artifacts:get',
  artifactReadByPath: 'artifacts:read-by-path',
  artifactRename: 'artifacts:rename',
  artifactDelete: 'artifacts:delete',
  artifactsDeleteMany: 'artifacts:delete-many',
  artifactFoldersList: 'artifacts:folders:list',
  artifactFolderCreate: 'artifacts:folders:create',
  artifactFolderRename: 'artifacts:folders:rename',
  artifactFolderDelete: 'artifacts:folders:delete',
  artifactMoveToFolder: 'artifacts:move-to-folder',
  // 对话图片（data URL 存本地 SQLite，按消息 id 读取用于查看大图）
  chatImageGet: 'chat:image:get',
  // 用系统默认程序打开本机文件（仅传绝对路径，不传文件内容）
  localFileOpen: 'local-file:open',
  // 列出可打开该本机文件的应用（仅 macOS 返回列表，其它平台为空）
  localFileOpenWays: 'local-file:open-ways',
  // 用指定应用打开本机文件
  localFileOpenWith: 'local-file:open-with',
  // 在系统文件管理器中定位该本机文件（文件夹中打开）
  localFileReveal: 'local-file:reveal',
  // 把会话开成独立窗口（同一会话已开独立窗口时恢复聚焦原窗口，不新建）
  sessionWindowOpen: 'session-window:open',
  // 聚焦指定会话的独立窗口（返回是否找到存活窗口，用于主窗口判断是否跳过自身切换）
  sessionWindowFocus: 'session-window:focus',
  // 以某条消息为界分支创建新会话（携带该条及之前的历史）
  sessionBranch: 'sessions:branch',
  // 会话置顶/取消置顶
  sessionSetPinned: 'sessions:set-pinned',
  // 产物置顶/取消置顶
  artifactSetPinned: 'artifacts:set-pinned',
  // 会话标记已读（清未读提示）
  sessionMarkRead: 'sessions:mark-read',
} as const

// ========== 下行语音载荷（主对话朗读） ==========
export const AudioReadyPayloadSchema = z.object({
  audio_id: z.string(),
  block_id: z.string().nullable(), // 关联的消息/卡片 ID；为空表示无关联
  section: z.string().nullable().optional(), // 关联的区块 ID（如 definition / analysis / solution）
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
  // 该段播完是否为知识点检查点
  checkpoint: z.boolean().optional(),
})
export type AudioReadyPayload = z.infer<typeof AudioReadyPayloadSchema>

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

// 模型调用失败类错误码：错误详情已写入回复的思考过程（模型调用失败），界面在思考过程内展示，不再弹顶部提示条
export const MODEL_CALL_ERROR_CODES: readonly LessonErrorCode[] = [
  'MODEL_ERROR',
  'INVALID_API_KEY',
  'INSUFFICIENT_BALANCE',
  'NETWORK_ERROR',
  'TIMEOUT',
]

// 判断错误码是否属于模型调用失败
export function isModelCallErrorCode(code: string | null | undefined): boolean {
  return !!code && (MODEL_CALL_ERROR_CODES as readonly string[]).includes(code)
}

// ========== 本地学情 DTO ==========
export const LearningSessionDTOSchema = z.object({
  id: z.string(),
  subject: z.string(),
  chapter: z.string(),
  status: z.enum(['IN_PROGRESS', 'MASTERED']),
  artifact_id: z.string(),
  // 会话绑定的工作空间 id，空串表示不在项目中工作
  workspace_id: z.string(),
  created_at: z.number(),
  updated_at: z.number(),
  accuracy: z.number().nullable(), // 本节正确率（0~1），无答题记录时为 null
  modelId: z.string(), // 本会话选中的模型 id，空串表示跟随全局当前模型
  replyState: z.enum(['idle', 'ing', 'success', 'error']), // 最近一次 AI 回复状态，供左侧列表展示
  parent_session_id: z.string(), // 父会话 id（分支会话指向来源会话），空串表示顶层普通会话
  branch_from_message_id: z.string(), // 分叉点消息 id，空串表示非分支会话
  pinned_at: z.number(), // 置顶时间戳（毫秒），0 表示未置顶
  unread_at: z.number(), // 未读时间戳（毫秒），0 表示已读；回复结束后写入，打开会话后清零
})
export type LearningSessionDTO = z.infer<typeof LearningSessionDTOSchema>

// 产物（Agent 生成的文档，独立于会话存在）：内容存 SQLite，按库内虚拟路径寻址
// 工作空间（项目目录）：每个会话独立绑定一个，可为空
export const WorkspaceDTOSchema = z.object({
  id: z.string(),
  name: z.string(),
  path: z.string(),
  created_at: z.number(),
})
export type WorkspaceDTO = z.infer<typeof WorkspaceDTOSchema>

export const ArtifactDTOSchema = z.object({
  id: z.string(),
  // 源对话 id；源对话被删除后为 null
  session_id: z.string().nullable(),
  title: z.string(),
  // lesson 讲义 / document 文档（md、html 等）
  kind: z.enum(['lesson', 'document']),
  // 文档格式：lesson / md / html 等
  format: z.string(),
  // 库内虚拟路径：artifacts/<产物id>/<文件名>
  path: z.string(),
  block_count: z.number(),
  // 所属自定义文件夹 id，空串表示未归类
  folder_id: z.string(),
  // 置顶时间戳（毫秒），0 表示未置顶
  pinned_at: z.number(),
  created_at: z.number(),
  updated_at: z.number(),
})
export type ArtifactDTO = z.infer<typeof ArtifactDTOSchema>

export const ArtifactFolderDTOSchema = z.object({
  id: z.string(),
  name: z.string(),
  parent_id: z.string(),
  created_at: z.number(),
  updated_at: z.number(),
})
export type ArtifactFolderDTO = z.infer<typeof ArtifactFolderDTOSchema>

export const LearningSessionDetailDTOSchema = LearningSessionDTOSchema.extend({
  // 该会话关联的全部产物（一个对话可关联多个产物），按加入时间升序
  artifacts: z.array(ArtifactDTOSchema),
})
export type LearningSessionDetailDTO = z.infer<typeof LearningSessionDetailDTOSchema>

// 会话聊天消息（持久化在本地数据库）
// 消息附带的图片缩略图/原图标识：id 对应 chat_images 表的数据 URL
const ChatImageMetaSchema = z.object({
  id: z.string(),
  name: z.string(),
})
export type ChatImageMeta = z.infer<typeof ChatImageMetaSchema>

export const ChatMessageDTOSchema = z.object({
  id: z.string(),
  session_id: z.string(),
  role: z.enum(['user', 'assistant']),
  kind: z.enum(['text', 'artifact', 'compact']),
  content: z.string(),
  artifact_id: z.string().nullable(),
  // 产物卡片消息对应的产物虚拟路径，点击卡片按路径打开
  artifact_path: z.string().optional(),
  // 用户消息附带的图片（可点击查看大图）
  images: z.array(ChatImageMetaSchema).optional(),
  created_at: z.number(),
  // AI 回复的思考过程（步骤 / 思考内容 / 工具调用等），默认在前端收起展示
  trace: z.array(TraceItemSchema).optional(),
  // 助手回复时间线：正文与思考/工具日志按发生顺序交错保存
  timeline: z.array(ChatTimelineItemSchema).optional(),
  // 本轮思考过程耗时（毫秒）
  trace_ms: z.number().optional(),
  // 助手回复首字延迟（毫秒，请求发出到第一个模型输出 token）
  ttft_ms: z.number().optional(),
  // 助手回复输出 token 数（Pi usage.output）
  output_tokens: z.number().optional(),
  // 助手回复生成耗时（毫秒，Pi durationMs）
  duration_ms: z.number().optional(),
  // 助手回复所使用的模型显示名称
  model_name: z.string().optional(),
  // 助手回复所使用的思考等级（off/minimal/low/medium/high/xhigh/max）
  thinking_level: z.string().optional(),
})
export type ChatMessageDTO = z.infer<typeof ChatMessageDTOSchema>

export const ArtifactDetailDTOSchema = ArtifactDTOSchema.extend({
  audio_ready: z.boolean(),
  // 文档正文（md、html 原文）
  content: z.string(),
})
export type ArtifactDetailDTO = z.infer<typeof ArtifactDetailDTOSchema>

export const TestTtsResultSchema = z.object({
  ok: z.boolean(),
  message: z.string(),
  audio: AudioReadyPayloadSchema.nullable(),
})
export type TestTtsResult = z.infer<typeof TestTtsResultSchema>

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
  // Agent WebSocket 服务地址（主对话流式通信走 WS，不走 IPC）
  readonly agentWsUrl: string

  // 0. 登录与账户管理
  getAuthState: () => Promise<AuthState>
  login: (input: LoginInput) => Promise<AuthState>
  logout: () => Promise<{ success: boolean }>
  listAccounts: () => Promise<AccountDTO[]>
  createAccount: (input: AccountCreateInput) => Promise<{ success: boolean }>
  deleteAccount: (id: string) => Promise<{ success: boolean }>

  // 0.1 应用外观：同步主进程原生外观，使 macOS 毛玻璃材质跟随深/浅肤色
  setNativeTheme: (source: 'dark' | 'light') => Promise<{ success: boolean }>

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

  // MCP 配置（stdio 服务器由主进程拉起子进程并管理生命周期）
  listMcpServers: () => Promise<McpServerConfigDTO[]>
  saveMcpServer: (input: SaveMcpInput) => Promise<McpServerConfigDTO>
  deleteMcpServer: (id: string) => Promise<{ success: boolean }>
  testMcpServer: (input: McpTestInput) => Promise<McpTestResult>
  // MCP JSON 导入（mcp.json 的 mcpServers 格式，按服务器名新增或覆盖）
  importMcpServers: (input: McpImportInput) => Promise<McpImportResult>
  // 模型配置：接口配置 + 每个模型独立配置，对话框里选择当前使用的模型
  // sessionId 为空时返回全局值；开关打开时按该会话保存的模型与思考等级解析
  listModels: (sessionId?: ModelListInput) => Promise<ModelListDTO>
  saveModel: (input: SaveModelInput) => Promise<ModelProviderDTO>
  deleteModel: (id: string) => Promise<{ success: boolean }>
  selectModel: (input: SelectModelInput) => Promise<{ success: boolean }>
  // 对话框切换思考等级（按开关决定写会话还是全局）
  setSessionThinkingLevel: (input: SetSessionThinkingInput) => Promise<{ success: boolean }>
  // 设置页「大模型」开关：是否每个会话独立选择模型与思考等级
  setSessionModelIsolated: (input: SetSessionModelIsolatedInput) => Promise<{ success: boolean }>
  // 从接口拉取可用模型列表
  fetchModelList: (input: FetchModelListInput) => Promise<FetchModelListResult>
  // Agent 设置：AGENTS.md、压缩阈值、失败重试
  getAgentSettings: () => Promise<AgentSettingsDTO>
  saveAgentSettings: (input: SaveAgentSettingsInput) => Promise<{ success: boolean }>
  // 工具开关：读取/保存内置工具的启用状态
  getTools: () => Promise<ToolConfigDTO[]>
  saveTools: (input: SaveToolsInput) => Promise<{ success: boolean }>
  // 插件配置：读取/保存插件的启用状态
  getPlugins: () => Promise<PluginConfigDTO[]>
  savePlugins: (input: SavePluginsInput) => Promise<{ success: boolean }>
  // Skill 配置：zip 导入、逐项开关、删除（按当前账户隔离）
  listSkills: () => Promise<SkillDTO[]>
  getSkillFiles: (input: SkillFilesInput) => Promise<Record<string, string>>
  saveSkillFile: (input: SaveSkillFileInput) => Promise<{ success: boolean }>
  importSkillZip: (input: ImportSkillZipInput) => Promise<SkillDTO[]>
  setSkillEnabled: (input: SaveSkillEnabledInput) => Promise<{ success: boolean }>
  deleteSkill: (id: string) => Promise<{ success: boolean }>

  // 2. 本地学情与产物
  listSessions: () => Promise<LearningSessionDTO[]>
  getSession: (id: string) => Promise<LearningSessionDetailDTO | null>
  deleteSession: (id: string) => Promise<{ success: boolean }>
  deleteSessions: (ids: string[]) => Promise<{ success: boolean }>
  // 重命名会话（修改会话标题）
  renameSession: (id: string, title: string) => Promise<{ success: boolean }>
  // 为会话绑定/解除工作空间（workspaceId 空串表示不在项目中工作）
  setSessionWorkspace: (id: string, workspaceId: string) => Promise<{ success: boolean }>
  // 工作空间列表、选择系统文件夹与基于已有文件夹新建
  listWorkspaces: () => Promise<WorkspaceDTO[]>
  pickWorkspaceFolder: () => Promise<string>
  createWorkspace: (input: { name: string; path: string }) => Promise<WorkspaceDTO>
  // 删除项目记录（不删磁盘文件夹），绑定它的会话自动变为未分类
  deleteWorkspace: (id: string) => Promise<{ success: boolean }>
  listSessionMessages: (sessionId: string) => Promise<ChatMessageDTO[]>
  // 会话级 token 用量统计（底部输入框下方展示）
  getSessionUsage: (sessionId: string) => Promise<SessionTokenUsage>
  // 导出会话记录：弹出系统另存为，把会话与聊天记录写成 JSON 文件
  exportSession: (sessionId: string) => Promise<{ success: boolean; path?: string; message?: string }>
  listArtifacts: () => Promise<ArtifactDTO[]>
  getArtifact: (id: string) => Promise<ArtifactDetailDTO | null>
  // 按库内虚拟路径读取产物内容（打开文件统一走路径）
  readArtifactByPath: (path: string) => Promise<ArtifactDetailDTO | null>
  renameArtifact: (id: string, title: string) => Promise<{ success: boolean }>
  deleteArtifact: (id: string) => Promise<{ success: boolean }>
  deleteArtifacts: (ids: string[]) => Promise<{ success: boolean }>
  listArtifactFolders: () => Promise<ArtifactFolderDTO[]>
  createArtifactFolder: (name: string, parentId?: string) => Promise<ArtifactFolderDTO>
  renameArtifactFolder: (id: string, name: string) => Promise<{ success: boolean }>
  deleteArtifactFolder: (id: string) => Promise<{ success: boolean }>
  moveArtifactToFolder: (id: string, folderId: string) => Promise<{ success: boolean }>
  // 读取用户消息图片（大图查看）
  getChatImage: (imageId: string) => Promise<string | null>
  // 获取浏览器 File 对象对应的本机绝对路径（附件路径直传）
  getFilePathForFile: (file: File) => string
  // 用系统默认程序打开本机文件
  openLocalFile: (path: string) => Promise<{ success: boolean; error?: string }>
  // 列出可打开该本机文件的应用（应用名、应用路径与图标 data URL）
  getLocalFileOpenWays: (path: string) => Promise<LocalFileOpenWaysResult>
  // 用指定应用（.app 路径）打开本机文件
  openLocalFileWith: (path: string, appPath: string) => Promise<{ success: boolean; error?: string }>
  // 在系统文件管理器中显示该本机文件
  revealLocalFile: (path: string) => Promise<{ success: boolean; error?: string }>
  // 把指定会话开成独立窗口（同一会话已开独立窗口时恢复聚焦原窗口，existing 为 true）
  openSessionWindow: (
    sessionId: string
  ) => Promise<{ success: boolean; existing?: boolean }>
  // 聚焦指定会话的独立窗口：found 为 true 表示该会话正在独立窗口打开
  focusSessionWindow: (
    sessionId: string
  ) => Promise<{ success: boolean; found: boolean }>
  // 以某条消息为界分支创建新会话，返回新会话 id
  branchSession: (sessionId: string, messageId: string) => Promise<{ sessionId: string }>
  // 会话置顶/取消置顶（置顶项在侧栏各视图与工作空间分组内排最前）
  setSessionPinned: (id: string, pinned: boolean) => Promise<{ success: boolean }>
  // 产物置顶/取消置顶（置顶项在资料库列表与文件夹分组内排最前）
  setArtifactPinned: (id: string, pinned: boolean) => Promise<{ success: boolean }>
  // 标记会话已读（清未读提示）
  markSessionRead: (id: string) => Promise<{ success: boolean }>
}

// 可打开某文件的单个应用：icon 为空串表示未取到图标
// 说明：类型定义放在 Bridge 接口之后由调用方按需 import，避免与上方类型顺序耦合
export interface LocalFileOpenApp {
  name: string
  path: string
  icon: string
}

// 打开方式列表查询结果（失败时 apps 为空并附错误原因）
export interface LocalFileOpenWaysResult {
  success: boolean
  apps: LocalFileOpenApp[]
  error?: string
}

// 运行时校验用的输入 Schema（主进程 IPC 入口统一用它们校验）
export const SpeakInputSchema = z.object({
  text: z.string().trim().min(1),
  blockId: z.string().nullable(),
  section: z.string().nullable().optional(),
})

export const RenameArtifactInputSchema = z.object({
  id: z.string().min(1),
  title: z.string().trim().min(1).max(100),
})

export const RenameSessionInputSchema = z.object({
  id: z.string().min(1),
  title: z.string().trim().min(1).max(60),
})

// 会话分支入参：源会话与分叉点消息（该条及之前的历史复制到新会话）
export const SessionBranchInputSchema = z.object({
  sessionId: z.string().min(1),
  messageId: z.string().min(1),
})

// 会话/产物置顶入参（两者结构相同：id + pinned 开关）
export const SetPinnedInputSchema = z.object({
  id: z.string().min(1),
  pinned: z.boolean(),
})

export const SetSessionWorkspaceInputSchema = z.object({
  id: z.string().min(1),
  workspace_id: z.string(),
})

export const WorkspaceCreateInputSchema = z.object({
  name: z.string().trim().min(1).max(60),
  path: z.string().trim().min(1).max(1000),
})

export const WorkspaceDeleteInputSchema = z.object({
  id: z.string().min(1),
})

export const ArtifactPathInputSchema = z.object({
  path: z.string().trim().min(1).max(500),
})

export const BatchDeleteInputSchema = z.object({
  ids: z.array(z.string().min(1)).min(1).max(500),
})

export const ArtifactFolderNameInputSchema = z.object({
  name: z.string().trim().min(1).max(30),
  parent_id: z.string().optional(),
})

export const ArtifactFolderRenameInputSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1).max(30),
})

export const ArtifactMoveToFolderInputSchema = z.object({
  id: z.string().min(1),
  folder_id: z.string(),
})

export const IpcSchemas = {
  authLogin: LoginInputSchema,
  accountsCreate: AccountCreateInputSchema,
  accountsDelete: AccountDeleteInputSchema,
  settingsGet: z.undefined(),
  settingsSave: SaveSettingsInputSchema,
  settingsTest: TestConnectionInputSchema,
  speechTest: TestTtsInputSchema,
  speechSpeak: SpeakInputSchema,
  mcpSave: SaveMcpInputSchema,
  mcpTest: McpTestInputSchema,
  mcpImport: McpImportInputSchema,
  modelSave: SaveModelInputSchema,
  modelSelect: SelectModelInputSchema,
  modelsList: ModelListInputSchema,
  sessionThinkingSet: SetSessionThinkingInputSchema,
  sessionModelIsolatedSet: SetSessionModelIsolatedInputSchema,
  modelFetchList: FetchModelListInputSchema,
  agentSettingsSave: SaveAgentSettingsInputSchema,
  toolsSave: SaveToolsInputSchema,
  pluginsSave: SavePluginsInputSchema,
  skillsList: z.undefined(),
  skillsFiles: SkillFilesInputSchema,
  skillsSaveFile: SaveSkillFileInputSchema,
  skillsImport: ImportSkillZipInputSchema,
  skillsSetEnabled: SaveSkillEnabledInputSchema,
  skillsDelete: z.string().min(1),
  artifactRename: RenameArtifactInputSchema,
  sessionRename: RenameSessionInputSchema,
  sessionBranch: SessionBranchInputSchema,
  sessionSetPinned: SetPinnedInputSchema,
  artifactSetPinned: SetPinnedInputSchema,
  sessionMarkRead: z.string().min(1),
  sessionSetWorkspace: SetSessionWorkspaceInputSchema,
  workspaceCreate: WorkspaceCreateInputSchema,
  workspaceDelete: WorkspaceDeleteInputSchema,
  artifactPath: ArtifactPathInputSchema,
  batchDelete: BatchDeleteInputSchema,
  artifactFolderCreate: ArtifactFolderNameInputSchema,
  artifactFolderRename: ArtifactFolderRenameInputSchema,
  artifactMoveToFolder: ArtifactMoveToFolderInputSchema,
  appSettingsDTO: AppSettingsDTOSchema,
}
