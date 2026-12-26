import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { app } from 'electron'
import type { LessonErrorCode } from '@shared/schemas/ipc'
import type { ChatImage } from '@shared/schemas/event.schema'
import { JsonValueScanner } from '@shared/utils/jsonScan'
import { logger } from '../logger'
import { syncEnabledSkillsToPi } from '../services/skills'
import { syncMcpServersToPiAdapter } from '../services/mcp'
import { resolveEnabledPluginExtensions } from './plugins'
import { getAgentSettings, getEnabledTools } from '../services/settings'
import { BUILTIN_TOOLS, type AgentSettingsDTO } from '@shared/schemas/settings.schema'

export class LessonError extends Error {
  code: LessonErrorCode

  constructor(code: LessonErrorCode, message: string) {
    super(message)
    this.name = 'LessonError'
    this.code = code
  }
}

export interface ChatConfig {
  baseUrl: string
  apiKey: string
  model: string
  // 模型上下文窗口（tokens），来自模型配置
  contextWindow: number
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
  // 需要强制加载的 Pi 技能名列表（如 textbook-tutor-and-quiz、quiz-authoring），通过技能块注入完整技能内容
  skills?: string[]
  // 本轮随消息发送给模型的内联图片（base64）
  images?: ChatImage[]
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

// 把设置里的接口地址规整为 Pi 需要的 API 基地址：去掉 /chat/completions，缺少版本号时补 /v1
export function resolveProviderBaseUrl(baseUrl: string): string {
  let base = baseUrl.trim().replace(/\/+$/, '')
  if (/\/chat\/completions$/i.test(base)) {
    base = base.replace(/\/chat\/completions$/i, '')
  }
  if (!/\/v\d+[a-z]*$/i.test(base)) {
    base = `${base}/v1`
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
  const baseUrl = resolveProviderBaseUrl(config.baseUrl)
  const contextWindowValue = config.contextWindow >= 4096 ? config.contextWindow : 128000
  const maxTokens = Math.min(16384, Math.max(512, Math.floor(contextWindowValue / 4)))
  // 后台子 agent 在独立进程里运行，拿不到主会话内存里注册的 provider；
  // 把当前模型配置放到进程环境变量并生成一个轻量扩展，让子进程按主 agent 的模型配置注册 ai-tutor
  process.env.AI_TUTOR_PI_BASE_URL = baseUrl
  process.env.AI_TUTOR_PI_API_KEY = config.apiKey
  process.env.AI_TUTOR_PI_MODEL = config.model
  process.env.AI_TUTOR_PI_CONTEXT_WINDOW = String(contextWindowValue)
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
    api: 'openai-completions',
    models: [
      {
        id: config.model,
        name: config.model,
        reasoning: true,
        input: ['text', 'image'],
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        contextWindow: contextWindowValue,
        // 输出上限不超过上下文窗口的四分之一，避免小窗口下输入+输出超出上限被上游截断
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

// 生成后台子 agent 可发现的 provider 扩展（不含密钥，密钥通过进程环境变量传入）
function syncPiProviderExtension(agentDir: string): void {
  const extensionDir = join(agentDir, 'extensions')
  const extensionPath = join(extensionDir, 'ai-tutor-provider.js')
  const source = `// 由主进程自动生成：让后台子 agent 进程复用主 agent 当前模型配置
export default function registerAiTutorProvider(pi) {
  const baseUrl = process.env.AI_TUTOR_PI_BASE_URL
  const apiKey = process.env.AI_TUTOR_PI_API_KEY
  const modelId = process.env.AI_TUTOR_PI_MODEL
  const contextWindow = Number(process.env.AI_TUTOR_PI_CONTEXT_WINDOW || 128000)
  if (!baseUrl || !apiKey || !modelId) return
  pi.registerProvider('ai-tutor', {
    name: 'AI Tutor',
    baseUrl,
    apiKey,
    api: 'openai-completions',
    models: [{
      id: modelId,
      name: modelId,
      reasoning: true,
      input: ['text', 'image'],
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      contextWindow,
      maxTokens: Math.min(16384, Math.max(512, Math.floor(contextWindow / 4))),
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

// Pi 的内存设置：上下文压缩与失败重试由设置页「Agent」控制。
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
    retry: { enabled: agentSettings.retryEnabled, maxRetries: 2 },
  })
}

// 系统提示词：设置页自定义系统提示词在前，本次规则文本在后，非空用空行连接
export function buildFinalSystemPrompt(systemPrompt: string): string {
  // preamble 只取本次规则文本（来自启用的技能与代码内协议）；AGENTS.md 由 Pi 注入为 project_context 段
  return systemPrompt.trim()
}

// 构造 Pi 资源加载器：技能来自数据库同步出的目录，AGENTS.md 来自数据库（agentsFilesOverride，不读磁盘、不向上扫描），
// 扩展只加载设置页启用的插件入口（additionalExtensionPaths），不扫描磁盘上的其他扩展
export function buildPiResourceLoader(params: {
  pi: PiSdk
  cwd: string
  agentDir: string
  settingsManager: PiSettingsManager
  skillDirs: string[]
  extensionPaths: string[]
  finalSystemPrompt: string
  agentsMd: string
}): InstanceType<PiSdk['DefaultResourceLoader']> {
  const { pi } = params
  return new pi.DefaultResourceLoader({
    cwd: params.cwd,
    agentDir: params.agentDir,
    settingsManager: params.settingsManager,
    additionalSkillPaths: params.skillDirs,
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
    systemPromptOverride: () => params.finalSystemPrompt,
    appendSystemPromptOverride: () => [],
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
  const systemPrompt = messages
    .filter((m) => m.role === 'system')
    .map((m) => m.content)
    .join('\n\n')
  const promptText = messages
    .filter((m) => m.role !== 'system')
    .map((m) => (m.role === 'user' ? m.content : `（此前回复）${m.content}`))
    .join('\n\n')

  const { agentDir, cwd } = getPiDirs()
  const agentSettings = getAgentSettings()
  const { runtime, model } = await createPiModel(pi, config)
  const settingsManager = createPiSettingsManager(pi, agentSettings, config.contextWindow)
  // 技能内容以数据库为唯一数据源：把启用的技能同步到 Pi 技能目录（内容没变不重写盘），再交给 Pi 原生技能加载
  const skillDirs = syncEnabledSkillsToPi(agentDir)
  // 设置页配置的 MCP 服务器：每次调用前同步到 pi-mcp-adapter 的配置文件，保存后下一次调用自动生效
  await syncMcpServersToPiAdapter(agentDir)
  const extensionPaths = resolveEnabledPluginExtensions()
  const finalSystemPrompt = buildFinalSystemPrompt(systemPrompt)
  const resourceLoader = buildPiResourceLoader({
    pi,
    cwd,
    agentDir,
    settingsManager,
    skillDirs,
    extensionPaths,
    finalSystemPrompt,
    agentsMd: agentSettings.agentsMd,
  })
  await resourceLoader.reload()
  // 已加载的技能对象用于 options.skills 注入技能正文
  const loadedSkills = resourceLoader.getSkills().skills
  const disabledTools = getDisabledTools()
  const { session } = await pi.createAgentSession({
    cwd,
    agentDir,
    modelRuntime: runtime,
    model,
    thinkingLevel: agentSettings.thinkingLevel,
    sessionManager: pi.SessionManager.inMemory(cwd),
    settingsManager,
    resourceLoader,
    tools: getPlatformExtraTools(),
    excludeTools: disabledTools,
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
    // 把 Pi DefaultResourceLoader 加载到的技能正文拼进提示词（支持多个技能同时加载）
    const wantedSkills = options.skills ?? []
    const skillBlocks = wantedSkills
      .map((name) => {
        const skill = loadedSkills.find((item) => item.name === name)
        if (!skill) return ''
        try {
          const body = pi.stripFrontmatter(readFileSync(skill.filePath, 'utf-8')).trim()
          return `<skill name="${skill.name}" location="${skill.filePath}">\nReferences are relative to ${skill.baseDir}.\n\n${body}\n</skill>`
        } catch {
          return ''
        }
      })
      .filter(Boolean)
    const finalPrompt = skillBlocks.length ? `${skillBlocks.join('\n\n')}\n\n${promptText}` : promptText
    await session.prompt(finalPrompt, {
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

// 流式调用（通过 Pi Agent 会话逐段回调正文增量），返回完整正文
export async function streamChat(
  config: ChatConfig,
  messages: ChatMessage[],
  onDelta: (delta: string) => void,
  options: ChatOptions = {}
): Promise<string> {
  return runPiAgent(config, messages, { ...options, onDelta })
}

// 非流式文本调用：不关心增量，只取完整正文
export async function completeText(
  config: ChatConfig,
  messages: ChatMessage[],
  options: ChatOptions = {}
): Promise<string> {
  return runPiAgent(config, messages, options)
}

// 从模型输出中提取 JSON（容错处理代码块包裹与前后说明文字）
export function extractJson(raw: string): string {
  let text = raw.trim()
  const fenceMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/i)
  if (fenceMatch) {
    text = fenceMatch[1].trim()
  }
  const completed = new JsonValueScanner().push(text)
  if (completed.length > 0) return completed[0]
  // 没扫到完整 JSON（例如被截断）：从第一个括号开始原样返回，交由调用方解析失败处理
  const arrayStart = text.indexOf('[')
  const objectStart = text.indexOf('{')
  let start = -1
  if (arrayStart >= 0 && (objectStart < 0 || arrayStart < objectStart)) {
    start = arrayStart
  } else if (objectStart >= 0) {
    start = objectStart
  }
  return start < 0 ? text : text.slice(start)
}
