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

// 设置弹窗读取的配置（apiKey 不回传明文，只回传掩码与是否存在）
export const AppSettingsDTOSchema = z.object({
  baseUrl: z.string(),
  modelName: z.string(),
  speechRate: z.number().min(0.8).max(1.5),
  autoPlayAudio: z.boolean(),
  ttsVoice: z.string(),
  hasApiKey: z.boolean(),
  apiKeyMasked: z.string(),
})

export type AppSettingsDTO = z.infer<typeof AppSettingsDTOSchema>

// 保存设置：apiKey 留空表示保持原有密钥不变
export const SaveSettingsInputSchema = z.object({
  baseUrl: z.string().trim().min(1),
  apiKey: z.string().optional(),
  modelName: z.string().trim().min(1),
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
  dirPath: z.string(),
  enabled: z.boolean(),
  // 是否为随应用内置的技能（内置技能不能删除，只能关闭）
  builtin: z.boolean(),
  createdAt: z.number(),
})
export type SkillConfigDTO = z.infer<typeof SkillConfigDTOSchema>

// 保存技能：id 缺省表示新增；目录由主进程校验必须存在 SKILL.md
export const SaveSkillInputSchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(1).max(60),
  dirPath: z.string().trim().min(1).max(500),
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

// 设置页「提示词」：全局系统提示词，留空表示只用内置内容，保存后下一次模型调用生效
export const SystemPromptSchema = z.object({
  systemPrompt: z.string().max(20000),
})
export type SystemPromptInput = z.infer<typeof SystemPromptSchema>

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
