import { mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { app } from 'electron'
import type { LessonErrorCode } from '@shared/schemas/ipc'
import type { ChatImage } from '@shared/schemas/event.schema'
import { logger } from '../logger'
import { syncMcpServersToPiAdapter } from '../services/mcp'
import { getCurrentAccount } from '../services/auth'
import { resolveEnabledPluginExtensions } from './plugins'
import { getAgentSettings, getEnabledTools } from '../services/settings'
import {
  BUILTIN_TOOLS,
  MODEL_THINKING_LEVEL_VALUES,
  type AgentSettingsDTO,
  type ThinkingLevelValue,
} from '@shared/schemas/settings.schema'

export class LessonError extends Error {
  code: LessonErrorCode
  // 停止/报错/超时前已生成的部分正文，供调用方落库（正常返回时为空串）
  partialText: string

  constructor(code: LessonErrorCode, message: string, partialText = '') {
    super(message)
    this.name = 'LessonError'
    this.code = code
    this.partialText = partialText
  }
}

export interface ChatConfig {
  baseUrl: string
  apiKey: string
  // 接口格式，来自设置页「接口格式」配置
  apiFormat: string
  model: string
  // 模型显示名称，注册给 Pi 用于界面展示
  displayName?: string
  // 模型上下文窗口（tokens），来自模型配置
  contextWindow: number
  // 最大输出 Token，来自模型配置
  maxOutputTokens: number
  // 是否支持扩展思考
  supportsReasoning: boolean
  // 是否支持图片输入
  supportsVision: boolean
  // 可用的思考档位（关闭档固定可用）
  thinkingLevels: string[]
  // 本次调用要使用的思考等级：由 services/models 按会话解析得到，缺省时用设置页全局值
  thinkingLevel?: ThinkingLevelValue
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export interface ChatOptions {
  // 打断信号：中断时取消当前 Pi Agent 运行并抛 INTERRUPTED
  signal?: AbortSignal
  timeoutMs?: number
  // 原始文本增量回调（WS 流式输出用）
  onDelta?: (delta: string) => void
  // 模型思考内容增量回调（上游返回 reasoning/thinking 时才有；不改变请求参数）
  onThinking?: (delta: string) => void
  // 本轮随消息发送给模型的内联图片（base64）
  images?: ChatImage[]
  // 工具抑制模式：'all' 关闭全部工具（含 MCP），用于旁路纯文本问答
  noTools?: 'all' | 'builtin'
  // 覆盖 Pi 默认系统提示词（旁路问答等一次性纯文本调用使用）
  systemPrompt?: string
}

// 把共享契约里的内联图片转换为 Pi 需要的 ImageContent 结构
export function toPiImages(
  images?: ChatImage[]
): { type: 'image'; data: string; mimeType: string }[] | undefined {
  if (!images?.length) return undefined
  return images
    .map(({ data, mimeType }) => ({
      type: 'image' as const,
      // Pi 要求纯 base64：防御性去掉可能残留的 data URL 前缀
      data: data.replace(/^data:[^,]*,/, ''),
      mimeType,
    }))
    .filter((image) => image.data.length > 0)
}

// 把设置里的接口地址规整为 Pi 需要的 API 基地址：
// OpenAI 兼容接口去掉 /chat/completions 并在缺少版本号时补 /v1；Anthropic / Google 保持用户填写格式
export function resolveProviderBaseUrl(
  baseUrl: string,
  apiFormat = 'openai-completions'
): string {
  let base = baseUrl.trim().replace(/\/+$/, '')
  if (/\/chat\/completions$/i.test(base)) {
    base = base.replace(/\/chat\/completions$/i, '')
  }
  if (apiFormat === 'openai-completions' || apiFormat === 'openai-responses') {
    if (!/\/v\d+[a-z]*$/i.test(base)) {
      base = `${base}/v1`
    }
  }
  return base
}

// 把 Pi Agent / 上游接口的错误信息映射为统一错误码与中文提示（不记录、不回显密钥）
function mapModelError(message: string): LessonError {
  const lower = message.toLowerCase()
  if (/\b401\b|\b403\b|unauthorized|invalid api key|incorrect api key|authentication/.test(lower)) {
    return new LessonError('INVALID_API_KEY', 'API Key 无效或没有访问权限，请前往设置检查')
  }
  if (/\b402\b|\b429\b|quota|insufficient|balance|rate limit|too many requests/.test(lower)) {
    return new LessonError('INSUFFICIENT_BALANCE', '账户余额不足或请求被限流，请检查账户状态')
  }
  if (/\b404\b|model not found|no such model|not found/.test(lower)) {
    return new LessonError('MODEL_ERROR', '接口地址或模型名称不正确，请检查设置')
  }
  if (/timeout|timed out|etimedout/.test(lower)) {
    return new LessonError('TIMEOUT', '模型接口请求超时，请检查网络后重试')
  }
  if (/enotfound|econnrefused|econnreset|fetch failed|network|socket/.test(lower)) {
    return new LessonError('NETWORK_ERROR', '网络请求失败，请检查接口地址与网络连接')
  }
  const brief = message.slice(0, 120)
  return new LessonError('MODEL_ERROR', `模型接口返回错误${brief ? '：' + brief : ''}`)
}

type PiSdk = typeof import('@earendil-works/pi-coding-agent')
type PiSettingsManager = ReturnType<PiSdk['SettingsManager']['inMemory']>

// Pi 的工作目录与 agent 目录：都放在应用用户数据目录下，避免临时目录向上扫描捡到无关的 AGENTS.md
export function getPiDirs(): { agentDir: string; cwd: string } {
  const agentDir = join(app.getPath('userData'), 'pi-agent')
  const cwd = join(agentDir, 'workspace')
  mkdirSync(cwd, { recursive: true })
  // 让扩展（如 pi-mcp-adapter）读取同一份 agent 目录下的配置
  process.env.PI_CODING_AGENT_DIR = agentDir
  return { agentDir, cwd }
}

// 注册自定义 provider 并取到模型对象（模型声明支持推理，实际思考强度由 thinkingLevel 决定）
export async function createPiModel(
  pi: PiSdk,
  config: ChatConfig
): Promise<{
  runtime: Awaited<ReturnType<PiSdk['ModelRuntime']['create']>>
  model: NonNullable<ReturnType<PiSdk['ModelRuntime']['prototype']['getModel']>>
}> {
  const baseUrl = resolveProviderBaseUrl(config.baseUrl, config.apiFormat)
  const contextWindowValue = config.contextWindow >= 4096 ? config.contextWindow : 1000000
  const maxTokens = Math.max(1, config.maxOutputTokens)
  // 后台子 agent 在独立进程里运行，拿不到主会话内存里注册的 provider；
  // 把当前模型配置放到进程环境变量并生成一个轻量扩展，让子进程按主 agent 的模型配置注册 ai-tutor
  process.env.AI_TUTOR_PI_BASE_URL = baseUrl
  process.env.AI_TUTOR_PI_API_KEY = config.apiKey
  process.env.AI_TUTOR_PI_API_FORMAT = config.apiFormat
  process.env.AI_TUTOR_PI_MODEL = config.model
  process.env.AI_TUTOR_PI_DISPLAY_NAME = config.displayName || config.model
  process.env.AI_TUTOR_PI_CONTEXT_WINDOW = String(contextWindowValue)
  process.env.AI_TUTOR_PI_MAX_OUTPUT_TOKENS = String(maxTokens)
  process.env.AI_TUTOR_PI_SUPPORTS_REASONING = config.supportsReasoning ? '1' : '0'
  process.env.AI_TUTOR_PI_SUPPORTS_VISION = config.supportsVision ? '1' : '0'
  process.env.AI_TUTOR_PI_THINKING_LEVELS = JSON.stringify(config.thinkingLevels)
  syncPiProviderExtension(getPiDirs().agentDir)
  const runtime = await pi.ModelRuntime.create({
    modelsPath: null,
    authPath: join(tmpdir(), 'ai-tutor-pi-agent-auth.json'),
    allowModelNetwork: false,
    refreshOnCreate: false,
  })
  runtime.registerProvider('ai-tutor', {
    name: 'AI Tutor',
    baseUrl,
    apiKey: config.apiKey,
    api: config.apiFormat,
    models: [
      {
        id: config.model,
        name: config.displayName || config.model,
        reasoning: config.supportsReasoning,
        thinkingLevelMap: buildThinkingLevelMap(config),
        input: config.supportsVision ? ['text', 'image'] : ['text'],
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        contextWindow: contextWindowValue,
        maxTokens,
      },
    ],
  })
  const model = runtime.getModel('ai-tutor', config.model)
  if (!model) {
    throw new LessonError('MODEL_ERROR', '模型配置无效，请检查模型名称')
  }
  return { runtime, model }
}

// 把模型可用思考档位转成 Pi 的 thinkingLevelMap：不可用档位标 null，可用档位用 Pi 默认值
function buildThinkingLevelMap(config: ChatConfig): Record<string, null> | undefined {
  const available = new Set(config.supportsReasoning ? config.thinkingLevels : [])
  const map: Record<string, null> = {}
  for (const level of MODEL_THINKING_LEVEL_VALUES) {
    if (!available.has(level)) map[level] = null
  }
  return Object.keys(map).length > 0 ? map : undefined
}

// 计算实际生效的思考档位：模型不支持或未开放的档位回落到「关闭」
export function resolveEffectiveThinkingLevel(level: string, config: ChatConfig): ThinkingLevelValue {
  if (level === 'off') return 'off'
  if (!config.supportsReasoning) return 'off'
  return config.thinkingLevels.includes(level) ? (level as ThinkingLevelValue) : 'off'
}

// 生成后台子 agent 可发现的 provider 扩展（不含密钥，密钥通过进程环境变量传入）
function syncPiProviderExtension(agentDir: string): void {
  const extensionDir = join(agentDir, 'extensions')
  const extensionPath = join(extensionDir, 'ai-tutor-provider.js')
  const source = `// 由主进程自动生成：让后台子 agent 进程复用主 agent 当前模型配置
const ALL_LEVELS = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max']
export default function registerAiTutorProvider(pi) {
  const baseUrl = process.env.AI_TUTOR_PI_BASE_URL
  const apiKey = process.env.AI_TUTOR_PI_API_KEY
  const apiFormat = process.env.AI_TUTOR_PI_API_FORMAT || 'openai-completions'
  const modelId = process.env.AI_TUTOR_PI_MODEL
  const displayName = process.env.AI_TUTOR_PI_DISPLAY_NAME || modelId
  const contextWindow = Number(process.env.AI_TUTOR_PI_CONTEXT_WINDOW || 1000000)
  const maxTokens = Number(process.env.AI_TUTOR_PI_MAX_OUTPUT_TOKENS || 100000)
  const supportsReasoning = process.env.AI_TUTOR_PI_SUPPORTS_REASONING === '1'
  const supportsVision = process.env.AI_TUTOR_PI_SUPPORTS_VISION === '1'
  let availableLevels = []
  try {
    const parsed = JSON.parse(process.env.AI_TUTOR_PI_THINKING_LEVELS || '[]')
    if (Array.isArray(parsed)) availableLevels = parsed
  } catch {
    availableLevels = []
  }
  if (!baseUrl || !apiKey || !modelId) return
  const thinkingLevelMap = {}
  for (const level of ALL_LEVELS) {
    if (!supportsReasoning || !availableLevels.includes(level)) thinkingLevelMap[level] = null
  }
  pi.registerProvider('ai-tutor', {
    name: 'AI Tutor',
    baseUrl,
    apiKey,
    api: apiFormat,
    models: [{
      id: modelId,
      name: displayName,
      reasoning: supportsReasoning,
      thinkingLevelMap: Object.keys(thinkingLevelMap).length > 0 ? thinkingLevelMap : undefined,
      input: supportsVision ? ['text', 'image'] : ['text'],
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      contextWindow,
      maxTokens,
    }],
  })
}
`
  try {
    mkdirSync(extensionDir, { recursive: true })
    writeFileSync(extensionPath, source, 'utf-8')
  } catch (err) {
    logger.error('LLM', '写入 Pi provider 扩展失败', err instanceof Error ? err.message : String(err))
  }
}

// Pi 的内存设置：上下文压缩与失败重试由设置页「大模型 -> 上下文与重试」控制。
// 压缩触发条件为 contextTokens > contextWindow - reserveTokens，这里按阈值百分比反推 reserveTokens：
// 阈值 80 表示上下文用到 80% 时触发压缩（reserveTokens = 上下文窗口的 20%）
export function createPiSettingsManager(
  pi: PiSdk,
  agentSettings: AgentSettingsDTO,
  contextWindow: number
): PiSettingsManager {
  const reserveTokens = Math.max(
    1000,
    Math.round((contextWindow * (100 - agentSettings.compactionThreshold)) / 100)
  )
  const keepRecentTokens = Math.min(20000, Math.round(contextWindow * 0.25))
  return pi.SettingsManager.inMemory({
    compaction: {
      enabled: agentSettings.compactionEnabled,
      reserveTokens,
      keepRecentTokens,
    },
    retry: { enabled: agentSettings.retryEnabled, maxRetries: agentSettings.retryMaxRetries },
  })
}

// 主对话 Markdown 输出规范：追加到系统提示，统一模型输出的排版格式，便于聊天区与文档预览渲染
export const CHAT_MARKDOWN_GUIDE = `回答使用规范、整洁的标准 Markdown 排版：
- 分节使用 ## / ### 小标题，层级不要跳级；
- 要点使用无序或有序列表，对比或结构化信息使用表格；
- 代码、命令、配置使用围栏代码块，并标注语言；
- 段落之间保留一个空行，不要连续堆叠大段加粗文字；
- 不要输出 HTML 标签，不要把整段回答包进代码块，不要用 emoji 装饰标题；
- 直接输出回答内容，不要使用“以下是……”之类的套话。`

// 构造 Pi 资源加载器：不加载默认系统提示词（systemPromptOverride 返回空串），
// AGENTS.md 来自数据库（agentsFilesOverride，不读磁盘、不向上扫描），
// 扩展只加载设置页启用的插件入口（additionalExtensionPaths），不扫描磁盘上的其他扩展
export function buildPiResourceLoader(params: {
  pi: PiSdk
  cwd: string
  agentDir: string
  settingsManager: PiSettingsManager
  extensionPaths: string[]
  // 已物化到磁盘的技能根目录，传给 Pi additionalSkillPaths
  skillPaths?: string[]
  agentsMd: string
  appendSystemPrompt?: string
  // 非空时完全替换 Pi 默认系统提示词（旁路问答等纯文本调用使用）
  systemPrompt?: string
}): InstanceType<PiSdk['DefaultResourceLoader']> {
  const { pi } = params
  return new pi.DefaultResourceLoader({
    cwd: params.cwd,
    agentDir: params.agentDir,
    settingsManager: params.settingsManager,
    additionalSkillPaths: params.skillPaths ?? [],
    additionalExtensionPaths: params.extensionPaths,
    noExtensions: true,
    noPromptTemplates: true,
    noThemes: true,
    // 不扫描磁盘上的 AGENTS.md / CLAUDE.md，上下文文件完全由下面的 agentsFilesOverride 提供
    noContextFiles: true,
    agentsFilesOverride: () => ({
      agentsFiles: params.agentsMd.trim()
        ? [{ path: 'AGENTS.md', content: params.agentsMd }]
        : [],
    }),
    systemPromptOverride: () => params.systemPrompt ?? '',
    appendSystemPromptOverride: () =>
      params.appendSystemPrompt ? [params.appendSystemPrompt] : [],
  })
}

// 设置页「工具」开关：默认全开（read/bash/edit/write + 追加 grep/find/ls/powershell），被关闭的内置工具用 excludeTools 排除
export function getDisabledTools(): string[] {
  const enabledToolSet = new Set(getEnabledTools())
  return BUILTIN_TOOLS.map((tool) => tool.name).filter((name) => !enabledToolSet.has(name))
}

// 追加到 Pi 默认内置工具（read/bash/edit/write）之外的平台工具：
// powershell 只在 Windows 上可用，macOS/Linux 挂上它模型会误调用并报「only available on Windows」
export function getPlatformExtraTools(): string[] {
  return process.platform === 'win32'
    ? ['+grep', '+find', '+ls', '+powershell']
    : ['+grep', '+find', '+ls']
}

// 单次模型调用的 Pi Agent 会话：内存会话、用完即销毁（课程生成、摸底、出题等一次性流程用）
async function runPiAgent(
  config: ChatConfig,
  messages: ChatMessage[],
  options: ChatOptions
): Promise<string> {
  if (!config.baseUrl?.trim() || !config.model?.trim() || !config.apiKey?.trim()) {
    throw new LessonError('NOT_CONFIGURED', '请先在设置中配置大模型接口地址、API Key 与模型名称')
  }
  const pi = await import('@earendil-works/pi-coding-agent')
  const promptText = messages
    .filter((m) => m.role !== 'system')
    .map((m) => (m.role === 'user' ? m.content : `（此前回复）${m.content}`))
    .join('\n\n')

  const { agentDir, cwd } = getPiDirs()
  const agentSettings = getAgentSettings()
  const { runtime, model } = await createPiModel(pi, config)
  const settingsManager = createPiSettingsManager(pi, agentSettings, config.contextWindow)
  // 设置页配置的 MCP 服务器：每次调用前同步到 pi-mcp-adapter 的配置文件，保存后下一次调用自动生效
  // 旁路纯文本问答（noTools='all'）不加载扩展与 MCP，避免任何工具调用
  const noToolsAll = options.noTools === 'all'
  // MCP 配置按当前账户隔离：无登录账户上下文（如未登录时的一次性调用）时跳过同步
  if (!noToolsAll && getCurrentAccount()) await syncMcpServersToPiAdapter(agentDir)
  const extensionPaths = noToolsAll ? [] : resolveEnabledPluginExtensions()
  // 一次性调用也按当前账户加载启用的技能；未登录或物化失败时忽略，不阻断主流程
  let skillPaths: string[] = []
  if (!noToolsAll) {
    try {
      const { materializeEnabledSkills } = await import('../services/skills')
      skillPaths = materializeEnabledSkills()
    } catch {
      skillPaths = []
    }
  }
  const resourceLoader = buildPiResourceLoader({
    pi,
    cwd,
    agentDir,
    settingsManager,
    extensionPaths,
    skillPaths,
    agentsMd: noToolsAll ? '' : agentSettings.agentsMd,
    systemPrompt: options.systemPrompt,
  })
  await resourceLoader.reload()
  const disabledTools = getDisabledTools()
  const { session } = await pi.createAgentSession({
    cwd,
    agentDir,
    modelRuntime: runtime,
    model,
    // 一次性调用拿不到会话上下文，思考等级由 ChatConfig 传入（loadChatConfigForSession 已按会话解析）
    thinkingLevel: resolveEffectiveThinkingLevel(config.thinkingLevel ?? agentSettings.thinkingLevel, config),
    sessionManager: pi.SessionManager.inMemory(cwd),
    settingsManager,
    resourceLoader,
    ...(noToolsAll
      ? { noTools: 'all' as const }
      : { tools: getPlatformExtraTools(), excludeTools: disabledTools }),
  })
  // 触发 session_start，让 MCP 扩展按配置连接服务器（stdio 子进程由主进程拉起，会话销毁时一并回收）
  await session.bindExtensions({})

  let text = ''
  let lastAssistantError = ''
  let lastStopReason = ''
  let abortedByUser = false
  let timedOut = false

  const timeoutMs = options.timeoutMs ?? 180000
  const timer = setTimeout(() => {
    timedOut = true
    void session.abort()
  }, timeoutMs)
  const handleAbort = (): void => {
    abortedByUser = true
    void session.abort()
  }
  options.signal?.addEventListener('abort', handleAbort, { once: true })

  const unsubscribe = session.subscribe((event) => {
    if (
      event.type === 'message_update' &&
      event.assistantMessageEvent.type === 'text_delta'
    ) {
      const delta = event.assistantMessageEvent.delta
      if (delta) {
        text += delta
        options.onDelta?.(delta)
      }
    }
    // 模型思考内容（上游以 reasoning/reasoning_content 返回时 Pi 会转成 thinking_delta）
    if (
      event.type === 'message_update' &&
      event.assistantMessageEvent.type === 'thinking_delta'
    ) {
      const delta = event.assistantMessageEvent.delta
      if (delta) options.onThinking?.(delta)
    }
    if (event.type === 'message_end' && event.message.role === 'assistant') {
      const assistant = event.message as {
        stopReason?: string
        errorMessage?: string
      }
      lastStopReason = assistant.stopReason ?? ''
      if (assistant.stopReason === 'error' && assistant.errorMessage) {
        lastAssistantError = assistant.errorMessage
      }
    }
  })

  try {
    await session.prompt(promptText, {
      expandPromptTemplates: false,
      images: toPiImages(options.images),
    })
    if (abortedByUser) {
      throw new LessonError('INTERRUPTED', '已打断当前回答')
    }
    if (timedOut) {
      throw new LessonError('TIMEOUT', '模型接口请求超时，请检查网络后重试')
    }
    const finalText = text.trim() ? text : (session.getLastAssistantText() ?? '')
    if (lastAssistantError) {
      // 部分兼容接口不返回 finish_reason 但正文完整，这种情况以正文为准
      const recoverable =
        /stream ended without finish_reason/i.test(lastAssistantError) &&
        finalText.trim().length > 0
      if (!recoverable) {
        logger.error('LLM', '模型接口返回错误', lastAssistantError.slice(0, 300))
        throw mapModelError(lastAssistantError)
      }
    }
    if (!finalText.trim()) {
      logger.error('LLM', '模型接口未返回内容', { stopReason: lastStopReason, error: lastAssistantError.slice(0, 200) })
      throw new LessonError('MODEL_ERROR', '模型接口未返回内容')
    }
    return finalText
  } catch (err) {
    if (err instanceof LessonError) throw err
    if (abortedByUser) throw new LessonError('INTERRUPTED', '已打断当前回答')
    if (timedOut) throw new LessonError('TIMEOUT', '模型接口请求超时，请检查网络后重试')
    const raw = err instanceof Error ? err.message : String(err)
    logger.error('LLM', '模型接口请求异常', raw.slice(0, 300))
    throw mapModelError(raw)
  } finally {
    clearTimeout(timer)
    options.signal?.removeEventListener('abort', handleAbort)
    unsubscribe()
    try {
      session.dispose()
    } catch {
      // 会话已销毁时忽略
    }
  }
}

// 非流式文本调用：不关心增量，只取完整正文（连通性测试用）
export async function completeText(
  config: ChatConfig,
  messages: ChatMessage[],
  options: ChatOptions = {}
): Promise<string> {
  return runPiAgent(config, messages, options)
}
