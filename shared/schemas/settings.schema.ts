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

// 测试连通性：apiKey 缺省时使用已保存的密钥
export const TestConnectionInputSchema = z.object({
  baseUrl: z.string().trim().min(1),
  apiKey: z.string().optional(),
  modelName: z.string().trim().min(1),
})

export type TestConnectionInput = z.infer<typeof TestConnectionInputSchema>

// 测试朗读：使用当前表单的音色/语速合成一段固定试听文本
export const TestTtsInputSchema = z.object({
  voice: z.string().trim().min(1),
  rate: z.number().min(0.8).max(1.5),
})

export type TestTtsInput = z.infer<typeof TestTtsInputSchema>

// ========== Skill 配置（用户自定义技能目录，保存后下一次模型调用自动加载） ==========
export const SkillConfigDTOSchema = z.object({
  id: z.string(),
  name: z.string(),
  enabled: z.boolean(),
  // 是否为随应用内置的技能（内置技能不能删除，只能关闭）
  builtin: z.boolean(),
  // 技能包含的文件数量（文件内容存数据库）
  fileCount: z.number(),
  createdAt: z.number(),
})
export type SkillConfigDTO = z.infer<typeof SkillConfigDTOSchema>

// 切换技能启用状态（技能内容只通过压缩包导入写入数据库，不再手填目录）
export const SaveSkillInputSchema = z.object({
  id: z.string().trim().min(1),
  enabled: z.boolean(),
})
export type SaveSkillInput = z.infer<typeof SaveSkillInputSchema>

// Skill 压缩包导入：filePath 缺省时由主进程弹出文件选择框；导入到 Pi Agent 的技能目录
export const SkillImportInputSchema = z.object({
  filePath: z.string().trim().min(1).optional(),
})
export type SkillImportInput = z.infer<typeof SkillImportInputSchema>

export const SkillImportResultSchema = z.object({
  canceled: z.boolean(),
  skill: SkillConfigDTOSchema.nullable(),
})
export type SkillImportResult = z.infer<typeof SkillImportResultSchema>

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
  // 压缩触发阈值（百分比）：上下文用量超过模型上下文窗口的该比例时自动压缩，默认 80
  compactionThreshold: z.number().int().min(10).max(95),
})
export type AgentSettingsDTO = z.infer<typeof AgentSettingsDTOSchema>

export const SaveAgentSettingsInputSchema = AgentSettingsDTOSchema.extend({
  agentsMd: z.string().max(50000),
})
export type SaveAgentSettingsInput = z.infer<typeof SaveAgentSettingsInputSchema>

// ========== 模型配置（设置页「大模型」：一条接口配置可挂多个模型名） ==========
export const ModelDTOSchema = z.object({
  id: z.string(),
  // 配置显示名
  name: z.string(),
  baseUrl: z.string(),
  // 该配置下的多个模型名
  modelNames: z.array(z.string()),
  // 上下文窗口（tokens），整条配置共用，用于模型注册与压缩阈值计算
  contextWindow: z.number(),
  hasApiKey: z.boolean(),
  apiKeyMasked: z.string(),
  createdAt: z.number(),
})
export type ModelDTO = z.infer<typeof ModelDTOSchema>

// 单条配置最多挂载的模型名数量
export const MAX_MODEL_NAMES = 20

export const SaveModelInputSchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(1).max(60),
  baseUrl: z.string().trim().min(1).max(500),
  // 编辑时留空表示不修改已保存的密钥；新增时必填（由服务层校验）
  apiKey: z.string().optional(),
  modelNames: z
    .array(z.string().trim().min(1).max(200))
    .min(1, '至少填写一个模型名称')
    .max(MAX_MODEL_NAMES, `最多添加 ${MAX_MODEL_NAMES} 个模型名称`),
  contextWindow: z.number().int().min(4096).max(4000000),
})
export type SaveModelInput = z.infer<typeof SaveModelInputSchema>

export const ModelListDTOSchema = z.object({
  models: z.array(ModelDTOSchema),
  // 当前选中的配置 id + 模型名
  currentModelId: z.string(),
  currentModelName: z.string(),
})
export type ModelListDTO = z.infer<typeof ModelListDTOSchema>

// 对话框选择模型：传 sessionId 时同时记住到该会话，并更新全局当前模型
export const SelectModelInputSchema = z.object({
  sessionId: z.string().nullable().optional(),
  modelId: z.string().trim().min(1),
  modelName: z.string().trim().min(1).max(200),
})
export type SelectModelInput = z.infer<typeof SelectModelInputSchema>
