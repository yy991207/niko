import { createHash } from 'node:crypto'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { AgentSession } from '@earendil-works/pi-coding-agent'
import {
  LessonError,
  buildFinalSystemPrompt,
  buildPiResourceLoader,
  createPiModel,
  createPiSettingsManager,
  getDisabledTools,
  getPiDirs,
  type ChatConfig,
} from './client'
import { getAgentSettings, getEnabledTools } from '../services/settings'
import { a2uiTool } from './tools/a2ui'
import { syncEnabledSkillsToPi } from '../services/skills'
import { syncMcpServersToPiAdapter } from '../services/mcp'
import { resolveEnabledPluginExtensions } from './plugins'
import { deletePiSessions, getPiSessionContent, savePiSessionContent } from '../services/piSessions'
import { chatSystemPrompt } from '../teaching/prompt'
import { logger } from '../logger'

// 本轮回复的实时状态（事件回调写、promptChatSession 读）
interface TurnState {
  text: string
  // 本轮通过 a2ui 工具产出的界面消息，结束后拼成 a2ui 围栏交给前端渲染
  a2uiBlocks: string[]
  // 本轮助手消息的完整文本（流式增量没收到时兜底，不能取上一轮的 getLastAssistantText）
  lastAssistantText: string
  lastAssistantError: string
  lastStopReason: string
  onDelta?: (delta: string) => void
  onThinking?: (delta: string) => void
}

// 常驻的聊天 Pi 会话：每个聊天会话（sessionId）对应一个 AgentSession，上下文由 Pi 自己累积
interface ChatSessionEntry {
  signature: string
  session: AgentSession
  unsubscribe: () => void
  turn: TurnState | null
  busy: boolean
  // 运行时 JSONL 文件路径（会话结束后内容已同步进数据库，销毁时可删）
  filePath: string | null
}

const chatSessions = new Map<string, ChatSessionEntry>()

// 读取技能同步清单（技能内容变化会导致清单变化，用于判断是否需要重建会话）
async function readSkillManifest(agentDir: string): Promise<string> {
  try {
    return await readFile(join(agentDir, 'skills-manifest.json'), 'utf-8')
  } catch {
    return ''
  }
}

// 把会话 JSONL 文件内容同步进数据库（库是唯一数据源，文件只是运行时缓存）。
// 会话文件可能几百 KB，用异步读避免阻塞主进程事件循环。
async function syncSessionFile(sessionId: string, entry: ChatSessionEntry): Promise<void> {
  const filePath = entry.session.sessionFile
  if (!filePath) return
  entry.filePath = filePath
  try {
    const content = await readFile(filePath, 'utf-8')
    if (content.trim()) savePiSessionContent(sessionId, content)
  } catch (err) {
    logger.error('LLM', '同步 Pi 会话文件失败', err instanceof Error ? err.message : String(err))
  }
}

// 销毁/退出路径上的同步版本（只在配置变化重建、删会话、应用退出时调用，可接受同步读）
function syncSessionFileSync(sessionId: string, entry: ChatSessionEntry): void {
  const filePath = entry.session.sessionFile
  if (!filePath) return
  entry.filePath = filePath
  if (!existsSync(filePath)) return
  try {
    const content = readFileSync(filePath, 'utf-8')
    if (content.trim()) savePiSessionContent(sessionId, content)
  } catch {
    // 忽略
  }
}

function disposeEntry(sessionId: string, entry: ChatSessionEntry): void {
  // 销毁前先把最新会话内容同步进数据库，避免丢掉最后几条记录
  syncSessionFileSync(sessionId, entry)
  chatSessions.delete(sessionId)
  try {
    entry.unsubscribe()
  } catch {
    // 忽略
  }
  try {
    entry.session.dispose()
  } catch {
    // 会话已销毁时忽略
  }
  // 内容已在每轮结束时写入数据库，运行时文件可以删掉
  if (entry.filePath) {
    try {
      rmSync(entry.filePath, { force: true })
    } catch {
      // 忽略
    }
  }
}

// 构造（或复用）某个聊天会话的常驻 Pi 会话。模型/提示词/技能/MCP/工具/Agent 设置变化时重建，历史从数据库恢复
async function ensureChatSession(sessionId: string, config: ChatConfig): Promise<ChatSessionEntry> {
  const pi = await import('@earendil-works/pi-coding-agent')
  const { agentDir, cwd } = getPiDirs()
  const agentSettings = getAgentSettings()
  const skillDirs = syncEnabledSkillsToPi(agentDir)
  const mcpConfig = await syncMcpServersToPiAdapter(agentDir)
  const extensionPaths = resolveEnabledPluginExtensions()
  const finalSystemPrompt = buildFinalSystemPrompt(chatSystemPrompt())
  const disabledTools = getDisabledTools()
  const signature = createHash('sha1')
    .update(
      JSON.stringify({
        baseUrl: config.baseUrl,
        model: config.model,
        contextWindow: config.contextWindow,
        apiKey: createHash('sha1').update(config.apiKey).digest('hex'),
        finalSystemPrompt,
        skillDirs,
        skillManifest: await readSkillManifest(agentDir),
        mcpConfig,
        extensionPaths,
        disabledTools,
        agentSettings,
      })
    )
    .digest('hex')

  const cached = chatSessions.get(sessionId)
  if (cached && cached.signature === signature) return cached
  if (cached) disposeEntry(sessionId, cached)

  const settingsManager = createPiSettingsManager(pi, agentSettings, config.contextWindow)
  const { runtime, model } = await createPiModel(pi, config)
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

  // 会话持久化：数据库里有 JSONL 就写回运行时文件并恢复（压缩摘要一并恢复），否则新建
  const sessionsDir = join(agentDir, 'sessions')
  await mkdir(sessionsDir, { recursive: true })
  const saved = getPiSessionContent(sessionId)
  let sessionManager
  if (saved.trim()) {
    const file = join(sessionsDir, `${sessionId}.jsonl`)
    await writeFile(file, saved, 'utf-8')
    sessionManager = pi.SessionManager.open(file, sessionsDir, cwd)
  } else {
    sessionManager = pi.SessionManager.create(cwd, sessionsDir)
  }

  const { session } = await pi.createAgentSession({
    cwd,
    agentDir,
    modelRuntime: runtime,
    model,
    thinkingLevel: agentSettings.thinkingLevel,
    sessionManager,
    settingsManager,
    resourceLoader,
    tools: ['+grep', '+find', '+ls', '+powershell'],
    excludeTools: disabledTools,
    // A2UI 开关开启时才注册自定义工具，关闭后模型无法生成新界面
    customTools: getEnabledTools().includes('a2ui') ? [a2uiTool] : undefined,
  })
  // 触发 session_start，让 MCP 扩展按配置连接服务器（stdio 子进程随会话销毁回收）
  await session.bindExtensions({})

  const entry: ChatSessionEntry = {
    signature,
    session,
    unsubscribe: () => {},
    turn: null,
    busy: false,
    filePath: null,
  }
  entry.unsubscribe = session.subscribe((event) => {
    const turn = entry.turn
    if (!turn) return
    if (event.type === 'message_update' && event.assistantMessageEvent.type === 'text_delta') {
      const delta = event.assistantMessageEvent.delta
      if (delta) {
        turn.text += delta
        turn.onDelta?.(delta)
      }
    }
    if (event.type === 'message_update' && event.assistantMessageEvent.type === 'thinking_delta') {
      const delta = event.assistantMessageEvent.delta
      if (delta) turn.onThinking?.(delta)
    }
    // 捕获 a2ui 工具执行结果，把界面消息按顺序挂到本轮回复末尾
    if (
      event.type === 'tool_execution_end' &&
      event.toolName === 'a2ui' &&
      !event.isError
    ) {
      const details = (event.result as { details?: { messages?: unknown } } | undefined)?.details
      const messages = details?.messages
      if (Array.isArray(messages)) {
        for (const item of messages) turn.a2uiBlocks.push(JSON.stringify(item))
      }
    }
    if (event.type === 'message_end' && event.message.role === 'assistant') {
      const assistant = event.message as { stopReason?: string; errorMessage?: string; content?: unknown }
      turn.lastStopReason = assistant.stopReason ?? ''
      if (assistant.stopReason === 'error' && assistant.errorMessage) {
        turn.lastAssistantError = assistant.errorMessage
      }
      const blocks = Array.isArray(assistant.content) ? assistant.content : []
      const text = blocks
        .filter(
          (block): block is { type: 'text'; text: string } =>
            !!block &&
            typeof block === 'object' &&
            (block as { type?: string }).type === 'text' &&
            typeof (block as { text?: unknown }).text === 'string'
        )
        .map((block) => block.text)
        .join('')
      if (text) turn.lastAssistantText = text
    }
  })
  chatSessions.set(sessionId, entry)
  return entry
}

export interface ChatTurnOptions {
  signal?: AbortSignal
  timeoutMs?: number
  onDelta?: (delta: string) => void
  onThinking?: (delta: string) => void
}

// 把模型/网络错误映射为统一错误码与中文提示（与一次性流程保持一致）
function mapTurnError(err: unknown, abortedByUser: boolean, timedOut: boolean): LessonError {
  if (err instanceof LessonError) return err
  if (abortedByUser) return new LessonError('INTERRUPTED', '已打断当前回答')
  if (timedOut) return new LessonError('TIMEOUT', '模型接口请求超时，请检查网络后重试')
  const raw = err instanceof Error ? err.message : String(err)
  logger.error('LLM', '模型接口请求异常', raw.slice(0, 300))
  const lower = raw.toLowerCase()
  if (/\b401\b|\b403\b|unauthorized|invalid api key|incorrect api key|authentication/.test(lower)) {
    return new LessonError('INVALID_API_KEY', 'API Key 无效或没有访问权限，请前往设置检查')
  }
  if (/\b402\b|\b429\b|quota|insufficient|balance|rate limit|too many requests/.test(lower)) {
    return new LessonError('INSUFFICIENT_BALANCE', '账户余额不足或请求被限流，请检查账户状态')
  }
  if (/timeout|timed out|etimedout/.test(lower)) {
    return new LessonError('TIMEOUT', '模型接口请求超时，请检查网络后重试')
  }
  if (/enotfound|econnrefused|econnreset|fetch failed|network|socket/.test(lower)) {
    return new LessonError('NETWORK_ERROR', '网络请求失败，请检查接口地址与网络连接')
  }
  const brief = raw.slice(0, 120)
  return new LessonError('MODEL_ERROR', `模型接口返回错误${brief ? '：' + brief : ''}`)
}

// 普通对话走 Pi 原生多轮：每轮只把新消息交给常驻会话，上下文与压缩由 Pi 管理；结束后把会话同步进数据库
export async function promptChatSession(
  sessionId: string,
  message: string,
  config: ChatConfig,
  options: ChatTurnOptions = {}
): Promise<string> {
  if (!config.baseUrl?.trim() || !config.model?.trim() || !config.apiKey?.trim()) {
    throw new LessonError('NOT_CONFIGURED', '请先在设置中配置大模型接口地址、API Key 与模型名称')
  }
  const entry = await ensureChatSession(sessionId, config)
  if (entry.busy) {
    // 同一会话上一轮还在生成：先打断，再开始本轮
    try {
      await entry.session.abort()
    } catch {
      // 忽略
    }
  }
  const turn: TurnState = {
    text: '',
    a2uiBlocks: [],
    lastAssistantText: '',
    lastAssistantError: '',
    lastStopReason: '',
    onDelta: options.onDelta,
    onThinking: options.onThinking,
  }
  entry.turn = turn
  entry.busy = true

  let abortedByUser = false
  let timedOut = false
  const timeoutMs = options.timeoutMs ?? 180000
  const timer = setTimeout(() => {
    timedOut = true
    void entry.session.abort()
  }, timeoutMs)
  const handleAbort = (): void => {
    abortedByUser = true
    void entry.session.abort()
  }
  options.signal?.addEventListener('abort', handleAbort, { once: true })

  try {
    await entry.session.prompt(message, { expandPromptTemplates: false })
    if (abortedByUser) throw new LessonError('INTERRUPTED', '已打断当前回答')
    if (timedOut) throw new LessonError('TIMEOUT', '模型接口请求超时，请检查网络后重试')
    const baseText = turn.text.trim() ? turn.text : turn.lastAssistantText
    // 工具产出的 A2UI 消息统一拼成 ```a2ui 围栏，复用现有前端解析与渲染链路
    const finalText = turn.a2uiBlocks.length
      ? `${baseText}${baseText.trim() ? '\n\n' : ''}\`\`\`a2ui\n${turn.a2uiBlocks.join('\n')}\n\`\`\``
      : baseText
    if (turn.lastAssistantError) {
      // 部分兼容接口不返回 finish_reason 但正文完整，这种情况以正文为准
      const recoverable =
        /stream ended without finish_reason/i.test(turn.lastAssistantError) &&
        finalText.trim().length > 0
      if (!recoverable) {
        logger.error('LLM', '模型接口返回错误', turn.lastAssistantError.slice(0, 300))
        throw new LessonError('MODEL_ERROR', `模型接口返回错误：${turn.lastAssistantError.slice(0, 120)}`)
      }
    }
    if (!finalText.trim()) {
      logger.error('LLM', '模型接口未返回内容', {
        stopReason: turn.lastStopReason,
        error: turn.lastAssistantError.slice(0, 200),
      })
      throw new LessonError('MODEL_ERROR', '模型接口未返回内容')
    }
    return finalText
  } catch (err) {
    throw mapTurnError(err, abortedByUser, timedOut)
  } finally {
    clearTimeout(timer)
    options.signal?.removeEventListener('abort', handleAbort)
    entry.turn = null
    entry.busy = false
    await syncSessionFile(sessionId, entry)
    // Pi 在 prompt 返回后可能还有尾部落盘，稍后再同步一次兜底
    const delayed = setTimeout(() => {
      if (chatSessions.get(sessionId) === entry) void syncSessionFile(sessionId, entry)
    }, 1000)
    delayed.unref?.()
  }
}

// 删除聊天会话时调用：销毁常驻会话、删除运行时文件、清掉数据库里的会话 JSONL
export function disposeChatSession(sessionId: string): void {
  const entry = chatSessions.get(sessionId)
  if (entry) disposeEntry(sessionId, entry)
  deletePiSessions([sessionId])
}

// 应用退出时销毁全部常驻会话（回收 MCP 子进程）
export function disposeAllChatSessions(): void {
  for (const [sessionId, entry] of [...chatSessions]) {
    disposeEntry(sessionId, entry)
  }
}
