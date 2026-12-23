import { existsSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { app } from 'electron'
import type { LessonErrorCode } from '@shared/schemas/ipc'
import { JsonValueScanner } from '@shared/utils/jsonScan'
import { logger } from '../logger'
import { listEnabledSkillDirs, listSkillSummaries } from '../services/skills'
import { getEnabledMcpEntries } from '../services/mcp'
import { getSystemPrompt } from '../services/settings'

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

// 单次模型调用的 Pi Agent 会话：内存会话、禁用工具、不加载用户全局配置，用完即销毁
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

  const baseUrl = resolveProviderBaseUrl(config.baseUrl)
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
        reasoning: false,
        input: ['text'],
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        contextWindow: 128000,
        maxTokens: 16384,
      },
    ],
  })
  const model = runtime.getModel('ai-tutor', config.model)
  if (!model) {
    throw new LessonError('MODEL_ERROR', '模型配置无效，请检查模型名称')
  }

  const cwd = tmpdir()
  const agentDir = join(tmpdir(), 'ai-tutor-pi-agent')
  const settingsManager = pi.SettingsManager.inMemory({
    compaction: { enabled: false },
    retry: { enabled: false },
  })
  // 技能目录全部来自技能配置表（内置技能启动时已登记，可在设置页开关；压缩包导入的也在这里），代码不写死内置技能
  const skillDirs = listEnabledSkillDirs()
  // 设置页配置的 MCP 服务器：每次调用前从数据库读取，保存后下一次调用自动生效
  const mcpEntries = await getEnabledMcpEntries()

  // 组装本次系统提示词。Pi 在 resourceLoader.reload() 时调用 systemPromptOverride 并把结果固定下来，
  // 所以必须在 reload 之前拼好；技能清单直接从技能目录读 frontmatter，不依赖 reload 的结果。
  // 规则为空时（例如对应技能被关闭）给一段应用基础角色说明，避免 Pi 回退成自带的编码助手提示词。
  let finalSystemPrompt = systemPrompt.trim()
    ? systemPrompt
    : '你是「AI 同步教辅伴学」桌面端里的伴学助手，面向中小学生，用亲切、简洁的中文口语回答。'
  const skillSummaries = listSkillSummaries(skillDirs)
  if (skillSummaries.length > 0) {
    const skillLines = skillSummaries.map(
      (skill) => `- ${skill.name}：${skill.description}（路径：${skill.filePath}）`
    )
    finalSystemPrompt = `${systemPrompt}\n\n可用技能（已加载，可在请求开头用 /skill:技能名 强制展开）：\n${skillLines.join('\n')}`
  }
  finalSystemPrompt = `${finalSystemPrompt}\n\n可用工具：read（读文件）、bash（执行命令）、powershell（Windows 命令）、edit/write（改文件/写文件）、grep/find/ls（搜索与列目录），以及已配置的 MCP 工具（名称形如 mcp__服务器__工具）。需要读写文件、执行脚本或调用外部服务时直接调用工具，不需要时直接回答。`
  // 设置页「提示词」里配置的系统提示词（留空则不加），每次调用实时读库；
  // 放在系统提示词最前面并声明最高优先级，避免被后面的内置规则压过
  const customSystemPrompt = getSystemPrompt().trim()
  if (customSystemPrompt) {
    finalSystemPrompt = `【用户自定义系统提示词（最高优先级，与下文规则冲突时以本段为准）】\n${customSystemPrompt}\n\n${finalSystemPrompt}`
  }

  const resourceLoader = new pi.DefaultResourceLoader({
    cwd,
    agentDir,
    settingsManager,
    additionalSkillPaths: skillDirs,
    // 只加载进程内联的 MCP 扩展，不从磁盘加载任何第三方扩展
    extensionFactories: [
      pi.createMcpExtension({
        loadConfig: () => ({ servers: mcpEntries, errors: [] }),
      }),
    ],
    noExtensions: true,
    noPromptTemplates: true,
    noThemes: true,
    noContextFiles: true,
    systemPromptOverride: () => finalSystemPrompt,
    appendSystemPromptOverride: () => [],
  })
  await resourceLoader.reload()
  // 已加载的技能对象用于 options.skills 注入技能正文
  const loadedSkills = resourceLoader.getSkills().skills

  const { session } = await pi.createAgentSession({
    cwd,
    agentDir,
    modelRuntime: runtime,
    model,
    thinkingLevel: 'off',
    sessionManager: pi.SessionManager.inMemory(cwd),
    settingsManager,
    resourceLoader,
    // 开放全部内置工具：默认 read/bash/edit/write，用 + 形式追加 grep/find/ls/powershell（纯 + 列表不会过滤 MCP 工具）
    tools: ['+grep', '+find', '+ls', '+powershell'],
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
    await session.prompt(finalPrompt, { expandPromptTemplates: false })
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
