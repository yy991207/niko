import { z } from 'zod'

// 本地系统音色标识：走 Windows 自带朗读引擎，离线合成、不限流
export const LOCAL_TTS_VOICE = 'huihui-local'

// 可选中文音色（前四项为 node-edge-tts 在线音色，最后一项为 Windows 本地音色）
export const TTS_VOICES = [
  { id: 'zh-CN-XiaoxiaoNeural', label: '晓晓（女声，温柔）' },
  { id: 'zh-CN-XiaoyiNeural', label: '晓伊（女声，活泼）' },
  { id: 'zh-CN-YunxiNeural', label: '云希（男声，阳光）' },
  { id: 'zh-CN-YunyangNeural', label: '云扬（男声，专业）' },
  { id: LOCAL_TTS_VOICE, label: '惠惠（本地语音，离线不限流）' },
] as const

export const DEFAULT_TTS_VOICE = TTS_VOICES[0].id

// 设置弹窗「语音」读取的配置（模型配置改由 models 表管理）
export const AppSettingsDTOSchema = z.object({
  speechRate: z.number().min(0.8).max(1.5),
  autoPlayAudio: z.boolean(),
  ttsVoice: z.string(),
})

export type AppSettingsDTO = z.infer<typeof AppSettingsDTOSchema>

// 保存语音设置
export const SaveSettingsInputSchema = z.object({
  speechRate: z.number().min(0.8).max(1.5),
  autoPlayAudio: z.boolean(),
  ttsVoice: z.string().trim().min(1),
})

export type SaveSettingsInput = z.infer<typeof SaveSettingsInputSchema>

// 接口格式枚举：模型调用时传给 Pi 的 api 值，来自配置面板而不是写死在调用代码里
export const API_FORMATS = [
  { value: 'openai-completions', label: 'OpenAI Chat Completions' },
  { value: 'openai-responses', label: 'OpenAI Responses' },
  { value: 'anthropic-messages', label: 'Anthropic Messages' },
  { value: 'google-generative-ai', label: 'Google Generative AI' },
] as const

export const ApiFormatSchema = z.enum([
  'openai-completions',
  'openai-responses',
  'anthropic-messages',
  'google-generative-ai',
])
export type ApiFormatValue = z.infer<typeof ApiFormatSchema>

// 测试连通性：apiKey 缺省时使用已保存的密钥（providerId 指定已保存接口）；其余字段直接取表单当前值
export const TestConnectionInputSchema = z.object({
  providerId: z.string().optional(),
  baseUrl: z.string().trim().min(1),
  apiKey: z.string().optional(),
  apiFormat: ApiFormatSchema,
  modelName: z.string().trim().min(1),
  contextWindow: z.number().int().min(4096).max(4000000),
  maxOutputTokens: z.number().int().min(1).max(2000000),
  supportsReasoning: z.boolean(),
  thinkingLevels: z.array(z.string()),
})

export type TestConnectionInput = z.infer<typeof TestConnectionInputSchema>

// 测试朗读：使用当前表单的音色/语速合成一段固定试听文本
export const TestTtsInputSchema = z.object({
  voice: z.string().trim().min(1),
  rate: z.number().min(0.8).max(1.5),
})

export type TestTtsInput = z.infer<typeof TestTtsInputSchema>

// ========== Skill 配置（压缩包导入，内容存 SQLite，按账户隔离） ==========
export const SkillDTOSchema = z.object({
  id: z.string(),
  name: z.string(),
  // SKILL.md frontmatter 的 description，供设置页展示与 Pi 注入系统提示词
  description: z.string(),
  enabled: z.boolean(),
  // 1=系统内置技能（不可删除、不可编辑，可开关）
  builtin: z.boolean(),
  fileCount: z.number(),
  createdAt: z.number(),
})
export type SkillDTO = z.infer<typeof SkillDTOSchema>

// 单独开关某个已导入的技能
export const SaveSkillEnabledInputSchema = z.object({
  id: z.string().trim().min(1),
  enabled: z.boolean(),
})
export type SaveSkillEnabledInput = z.infer<typeof SaveSkillEnabledInputSchema>

// 读取某个技能的全部文件（相对路径 -> 文本内容）
export const SkillFilesInputSchema = z.object({
  id: z.string().trim().min(1),
})
export type SkillFilesInput = z.infer<typeof SkillFilesInputSchema>

// 保存技能中的单个文件内容（用于设置页直接编辑）
export const SaveSkillFileInputSchema = z.object({
  id: z.string().trim().min(1),
  path: z.string().trim().min(1).max(500),
  content: z.string().max(2_000_000),
})
export type SaveSkillFileInput = z.infer<typeof SaveSkillFileInputSchema>

// Skill 压缩包导入：base64 编码的 zip 内容（可由渲染进程读文件后直传，无需弹窗）
export const ImportSkillZipInputSchema = z.object({
  base64: z.string().min(1).max(20_000_000),
  fileName: z.string().trim().max(260).optional(),
})
export type ImportSkillZipInput = z.infer<typeof ImportSkillZipInputSchema>

// ========== MCP 配置（stdio 走命令 + 参数，http 走 URL + 请求头） ==========
export const McpServerConfigDTOSchema = z.object({
  id: z.string(),
  name: z.string(),
  transport: z.enum(['stdio', 'http']),
  command: z.string(),
  args: z.array(z.string()),
  env: z.record(z.string(), z.string()),
  url: z.string(),
  headers: z.record(z.string(), z.string()),
  enabled: z.boolean(),
  createdAt: z.number(),
})
export type McpServerConfigDTO = z.infer<typeof McpServerConfigDTOSchema>

// 服务器名只允许字母、数字、下划线、连字符（Pi 用它拼工具名 mcp__<server>__<tool>）
const McpServerNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(40)
  .regex(/^[A-Za-z0-9_-]+$/, '名称只能包含字母、数字、下划线和连字符')

export const McpServerInputSchema = z.object({
  name: McpServerNameSchema,
  transport: z.enum(['stdio', 'http']),
  command: z.string().trim().max(500),
  args: z.array(z.string().max(500)).max(50),
  env: z.record(z.string(), z.string()).default({}),
  url: z.string().trim().max(1000),
  headers: z.record(z.string(), z.string()).default({}),
  enabled: z.boolean().default(true),
})
export type McpServerInput = z.infer<typeof McpServerInputSchema>

export const SaveMcpInputSchema = McpServerInputSchema.extend({
  id: z.string().optional(),
})
export type SaveMcpInput = z.infer<typeof SaveMcpInputSchema>

// 测试连接：直接传表单当前值，不要求先保存
export const McpTestInputSchema = McpServerInputSchema
export type McpTestInput = z.infer<typeof McpTestInputSchema>

export const McpTestResultSchema = z.object({
  ok: z.boolean(),
  message: z.string(),
  tools: z.array(z.string()),
})
export type McpTestResult = z.infer<typeof McpTestResultSchema>

// MCP JSON 导入：粘贴 mcp.json 内容（mcpServers 对象），按名称新增或覆盖
export const McpImportInputSchema = z.object({
  json: z.string().trim().min(1).max(200000),
})
export type McpImportInput = z.infer<typeof McpImportInputSchema>

export const McpImportResultSchema = z.object({
  imported: z.array(z.string()),
  errors: z.array(z.string()),
})
export type McpImportResult = z.infer<typeof McpImportResultSchema>

// ========== 插件配置（随应用安装的 Pi 扩展包，设置页可逐项开关） ==========
export const PLUGIN_DEFINITIONS = [
  {
    id: 'subagents',
    label: '子 Agent 协作',
    packageName: 'pi-subagents',
    entry: 'bundle/index.js',
    description: '把复杂任务派给子 Agent 并行处理，内置多种协作工作流。',
  },
  {
    id: 'web-access',
    label: '联网访问',
    packageName: 'pi-web-access',
    entry: 'dist/index.js',
    description: '提供网页搜索、网页抓取、视频理解等联网能力。',
  },
  {
    id: 'mcp-adapter',
    label: 'MCP 扩展',
    packageName: 'pi-mcp-adapter',
    entry: 'index.ts',
    description: '连接「MCP 配置」里保存的服务器，并把 MCP 工具暴露给模型。',
  },
] as const

export const PluginConfigDTOSchema = z.object({
  id: z.string(),
  label: z.string(),
  description: z.string(),
  enabled: z.boolean(),
})
export type PluginConfigDTO = z.infer<typeof PluginConfigDTOSchema>

export const SavePluginsInputSchema = z.object({
  enabled: z.array(z.string()),
})
export type SavePluginsInput = z.infer<typeof SavePluginsInputSchema>

// ========== 工具开关（内置工具，设置页可逐项开关；关闭的工具不会声明给模型） ==========
export const BUILTIN_TOOLS = [
  { name: 'read', label: '读文件' },
  { name: 'write', label: '写文件' },
  { name: 'edit', label: '修改文件' },
  { name: 'bash', label: '执行命令（bash）' },
  { name: 'powershell', label: 'Windows 命令（PowerShell）' },
  { name: 'grep', label: '搜索文件内容' },
  { name: 'find', label: '查找文件' },
  { name: 'ls', label: '列出目录' },
  { name: 'a2ui', label: 'A2UI 界面' },
  { name: 'save_artifact', label: '生成文档产物' },
  { name: 'read_artifact', label: '查询资料库产物' },
  { name: 'artifact_folder', label: '资料库文件夹归类' },
  { name: 'workspace_create', label: '创建工作空间' },
  { name: 'office_read', label: 'office文件读写' },
  { name: 'skill_install', label: '安装技能' },
  { name: 'mcp_install', label: '安装 MCP' },
] as const

export const ToolConfigDTOSchema = z.object({
  name: z.string(),
  label: z.string(),
  enabled: z.boolean(),
})
export type ToolConfigDTO = z.infer<typeof ToolConfigDTOSchema>

export const SaveToolsInputSchema = z.object({
  enabled: z.array(z.string()),
})
export type SaveToolsInput = z.infer<typeof SaveToolsInputSchema>

// ========== Agent 设置（AGENTS.md 上下文文件、思考强度、上下文压缩、失败重试） ==========
export const THINKING_LEVELS = [
  { value: 'off', label: '关闭' },
  { value: 'minimal', label: '最小' },
  { value: 'low', label: '低' },
  { value: 'medium', label: '中' },
  { value: 'high', label: '高' },
  { value: 'xhigh', label: '极高' },
  { value: 'max', label: '最大' },
] as const

export const ThinkingLevelSchema = z.enum([
  'off',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
])
export type ThinkingLevelValue = z.infer<typeof ThinkingLevelSchema>

export const AgentSettingsDTOSchema = z.object({
  // AGENTS.md 内容：每次模型调用作为 Pi 上下文文件注入系统提示词，空串表示不注入
  agentsMd: z.string(),
  thinkingLevel: ThinkingLevelSchema,
  // 上下文压缩（Pi compaction）：多轮会话接近上下文上限时自动摘要
  compactionEnabled: z.boolean(),
  // 失败重试（Pi retry）：网络抖动或上游临时错误自动重试
  retryEnabled: z.boolean(),
  // 失败重试的最大重试次数（1~5 次，默认 2）
  retryMaxRetries: z.number().int().min(1).max(5),
  // 压缩触发阈值（百分比）：上下文用量超过模型上下文窗口的该比例时自动压缩，默认 80
  compactionThreshold: z.number().int().min(10).max(95),
})
export type AgentSettingsDTO = z.infer<typeof AgentSettingsDTOSchema>

export const SaveAgentSettingsInputSchema = AgentSettingsDTOSchema.extend({
  agentsMd: z.string().max(50000),
})
export type SaveAgentSettingsInput = z.infer<typeof SaveAgentSettingsInputSchema>

// ========== 模型配置（设置页「大模型」：接口配置 + 多个模型配置） ==========
// 可勾选的思考档位（关闭档固定可用，不在此列表）
export const MODEL_THINKING_LEVEL_VALUES = [
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
] as const

// 接口配置（一个接口 = 一套接口格式 / Base URL / API Key，可挂多个模型）
export const ModelProviderDTOSchema = z.object({
  id: z.string(),
  name: z.string(),
  apiFormat: ApiFormatSchema,
  baseUrl: z.string(),
  hasApiKey: z.boolean(),
  apiKeyMasked: z.string(),
  createdAt: z.number(),
  models: z.array(z.lazy(() => ModelEntryDTOSchema)),
})
export type ModelProviderDTO = z.infer<typeof ModelProviderDTOSchema>

// 模型配置：每个模型独立配置能力与窗口
export const ModelEntryDTOSchema = z.object({
  id: z.string(),
  providerId: z.string(),
  modelId: z.string(),
  displayName: z.string(),
  contextWindow: z.number(),
  maxOutputTokens: z.number(),
  supportsReasoning: z.boolean(),
  supportsVision: z.boolean(),
  // 该模型可用的思考档位（关闭档固定可用）
  thinkingLevels: z.array(z.string()),
  createdAt: z.number(),
})
export type ModelEntryDTO = z.infer<typeof ModelEntryDTOSchema>

// 每个接口配置下最多挂载的模型数量
export const MAX_MODEL_ENTRIES = 20

export const SaveModelEntryInputSchema = z.object({
  id: z.string().optional(),
  modelId: z.string().trim().min(1).max(200),
  displayName: z.string().trim().min(1).max(200),
  contextWindow: z.number().int().min(4096).max(4000000),
  maxOutputTokens: z.number().int().min(1).max(2000000),
  supportsReasoning: z.boolean(),
  supportsVision: z.boolean(),
  thinkingLevels: z.array(z.enum(MODEL_THINKING_LEVEL_VALUES)),
})
export type SaveModelEntryInput = z.infer<typeof SaveModelEntryInputSchema>

export const SaveModelInputSchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(1).max(60),
  apiFormat: ApiFormatSchema,
  baseUrl: z.string().trim().min(1).max(500),
  // 编辑时留空表示不修改已保存的密钥；新增时必填（由服务层校验）
  apiKey: z.string().optional(),
  models: z
    .array(SaveModelEntryInputSchema)
    .min(1, '至少添加一个模型')
    .max(MAX_MODEL_ENTRIES, `最多添加 ${MAX_MODEL_ENTRIES} 个模型`),
})
export type SaveModelInput = z.infer<typeof SaveModelInputSchema>

// 读取模型列表：可选传会话 id，按该会话解析当前生效的模型与思考等级（不传返回全局值）
export const ModelListInputSchema = z.string().nullable().optional()
export type ModelListInput = z.infer<typeof ModelListInputSchema>

export const ModelListDTOSchema = z.object({
  providers: z.array(ModelProviderDTOSchema),
  // 当前选中的模型配置 id 与模型名（已按传入的会话与开关规则解析）
  currentEntryId: z.string(),
  currentModelId: z.string(),
  // 是否开启了「不同会话独立模型选择」开关
  sessionModelIsolated: z.boolean(),
  // 当前生效的思考等级（已按传入的会话与开关规则解析）
  thinkingLevel: ThinkingLevelSchema,
})
export type ModelListDTO = z.infer<typeof ModelListDTOSchema>

// 对话框选择模型：开关关闭时写全局当前模型；开关打开时传 sessionId 只写该会话，不传写全局（新会话初始值）
export const SelectModelInputSchema = z.object({
  sessionId: z.string().nullable().optional(),
  entryId: z.string().trim().min(1),
})
export type SelectModelInput = z.infer<typeof SelectModelInputSchema>

// 对话框切换思考等级：开关关闭时写全局；开关打开时传 sessionId 只写该会话，不传写全局（新会话初始值）
export const SetSessionThinkingInputSchema = z.object({
  sessionId: z.string().nullable().optional(),
  thinkingLevel: ThinkingLevelSchema,
})
export type SetSessionThinkingInput = z.infer<typeof SetSessionThinkingInputSchema>

// 设置页「大模型」开关：是否每个会话独立保存模型与思考等级
export const SetSessionModelIsolatedInputSchema = z.object({
  on: z.boolean(),
})
export type SetSessionModelIsolatedInput = z.infer<typeof SetSessionModelIsolatedInputSchema>

// 从接口拉取可用模型列表（apiKey 缺省时用 providerId 已保存的密钥）
export const FetchModelListInputSchema = z.object({
  providerId: z.string().optional(),
  baseUrl: z.string().trim().min(1).max(500),
  apiKey: z.string().optional(),
  apiFormat: ApiFormatSchema,
})
export type FetchModelListInput = z.infer<typeof FetchModelListInputSchema>

export const FetchModelListResultSchema = z.object({
  models: z.array(z.string()),
})
export type FetchModelListResult = z.infer<typeof FetchModelListResultSchema>
