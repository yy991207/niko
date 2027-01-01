import { createHash, randomUUID } from 'node:crypto'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { AgentSession, CompactionResult } from '@earendil-works/pi-coding-agent'
import {
  LessonError,
  CHAT_MARKDOWN_GUIDE,
  buildPiResourceLoader,
  createPiModel,
  createPiSettingsManager,
  resolveEffectiveThinkingLevel,
  getDisabledTools,
  getPlatformExtraTools,
  getPiDirs,
  toPiImages,
  type ChatConfig,
} from './client'
import { getAgentSettings, getEnabledTools } from '../services/settings'
import { resolveSessionThinkingLevel } from '../services/models'
import { a2uiTool } from './tools/a2ui'
import { officeReadTool } from './tools/officeRead'
import { skillInstallTool } from './tools/skillInstall'
import { mcpInstallTool } from './tools/mcpInstall'
import { createSaveArtifactTool } from './tools/saveArtifact'
import { readArtifactTool } from './tools/readArtifact'
import { artifactFolderTool } from './tools/artifactFolder'
import { workspaceManageTool } from './tools/workspaceManage'
import { resolveSessionWorkspacePath } from '../services/workspaces'
import { syncMcpServersToPiAdapter } from '../services/mcp'
import { resolveEnabledPluginExtensions } from './plugins'
import { deletePiSessions, getPiSessionContent, savePiSessionContent } from '../services/piSessions'
import { logger } from '../logger'
import {
  getEnabledSkillsSignature,
  materializeEnabledSkills,
} from '../services/skills'
import { truncatePiSessionJsonl, truncatePiSessionJsonlToTurnEnd } from './piSessionTruncate'
import type {
  TraceSubagentTool,
  CompactingPayload,
  AutoRetryPayload,
  ConversationQueuePayload,
  QueueMessage,
} from '@shared/schemas/agent.schema'
import { INTERRUPTED_TRACE_MESSAGE } from '@shared/schemas/agent.schema'
import type { ChatImage } from '@shared/schemas/event.schema'
import { isModelCallErrorCode } from '@shared/schemas/ipc'
import type { SubagentTracePatch, TraceRecorder, TraceSnapshot } from '../services/trace'

export interface ReplyMetrics {
  ttftMs?: number
  outputTokens?: number
  durationMs?: number
  // 回复所用模型的显示名称，由调用方补上并随消息落库（Pi 事件本身不带）
  modelName?: string
  // 回复所用思考等级，由调用方补上并随消息落库
  thinkingLevel?: string
}

// 一段助手回复：排队消息在下一次模型调用前注入时会把本轮拆成多段分别落库
export interface AssistantSegment {
  text: string
  metrics?: ReplyMetrics
  // 当前分段的回复时间线快照（正文与思考/工具日志按发生顺序交错）
  timeline?: TraceSnapshot
}

// 本轮回复的实时状态（事件回调写、promptChatSession 读）
interface TurnState {
  text: string
  // 本轮通过 a2ui 工具产出的界面消息，结束后拼成 a2ui 围栏交给前端渲染
  a2uiBlocks: string[]
  // 本轮助手消息的完整文本（流式增量没收到时兜底，不能取上一轮的 getLastAssistantText）
  lastAssistantText: string
  lastAssistantError: string
  lastStopReason: string
  // 当前这一段的回复性能指标（分段时随段落一起落库并清空）
  currentMetrics?: ReplyMetrics
  // 段结束回调：排队消息注入前先把已生成的助手内容作为独立一段交给调用方落库
  onSegmentComplete?: (segment: AssistantSegment) => void
  // 本轮请求发出时间与首个模型输出 token 到达时间，用于计算首字延迟
  requestStartedAt: number
  requestTimestampSet: boolean
  firstTokenAt?: number
  onDelta?: (delta: string) => void
  onThinking?: (delta: string) => void
  // token 用量变化回调：每轮模型回复完成或上下文变化后触发，用于页面实时刷新用量
  onUsageChange?: () => void
  // 本轮回复性能统计回调：每收到一条助手消息结束时回传最新指标
  onReplyMetrics?: (metrics: ReplyMetrics) => void
  trace?: TraceRecorder
}

// 常驻的聊天 Pi 会话：每个聊天会话（sessionId）对应一个 AgentSession，上下文由 Pi 自己累积
interface ChatSessionEntry {
  signature: string
  session: AgentSession
  unsubscribe: () => void
  turn: TurnState | null
  busy: boolean
  // 会话产生任意活动事件（流式增量、工具开始/进度/结束、子 agent 进度等）时回调，用于重置本轮空闲超时
  onActivity?: () => void
  // 运行时 JSONL 文件路径（会话结束后内容已同步进数据库，销毁时可删）
  filePath: string | null
  // 排队发言：回复进行中追加、等 Pi 在下一次模型/工具调用前注入的消息
  queue: QueueEntry[]
}

// 排队发言项：展示文本与送达模型文本分开（附件清单、图片说明只影响送达模型的内容）
export interface QueueEntry {
  id: string
  // 排队区展示与落库用的消息文本
  text: string
  // 实际交给 Pi steer 的文本（已按图片/附件规则处理）
  piText: string
  images?: ChatImage[]
  // 消息真正送达模型时回调（此时才把用户消息落库，删除/停止未送达的不产生记录）
  onDelivered?: () => void
}

// 单个会话允许排队发言的最大条数
export const MAX_QUEUED_MESSAGES = 3

const chatSessions = new Map<string, ChatSessionEntry>()
// 正在执行手动压缩的会话：压缩期间禁止 interrupt / stop / 新的 prompt，避免 Pi 内部 abort() 互相打断
const compactingSessions = new Set<string>()
// 压缩状态广播回调（由 wsServer 注入）
type CompactingListener = (payload: CompactingPayload) => void
let compactingListener: CompactingListener | null = null

export function setCompactingListener(listener: CompactingListener | null): void {
  compactingListener = listener
}

function broadcastCompacting(
  sessionId: string,
  running: boolean,
  message?: string,
  extra?: Omit<CompactingPayload, 'session_id' | 'running' | 'message'>
): void {
  compactingListener?.({
    session_id: sessionId,
    running,
    ...(message ? { message } : {}),
    ...extra,
  })
}

export function isCompacting(sessionId: string): boolean {
  return compactingSessions.has(sessionId)
}

// 失败重试状态：记录各会话当前正在进行的自动重试，供 wsServer 广播与刷新后恢复
const activeRetries = new Map<string, AutoRetryPayload>()
// 自动重试状态广播回调（由 wsServer 注入）
type RetryListener = (payload: AutoRetryPayload) => void
let retryListener: RetryListener | null = null

export function setRetryListener(listener: RetryListener | null): void {
  retryListener = listener
}

export function getActiveRetry(sessionId: string): AutoRetryPayload | null {
  return activeRetries.get(sessionId) ?? null
}

// 排队列表广播回调（由 wsServer 注入）
type QueueListener = (payload: ConversationQueuePayload) => void
let queueListener: QueueListener | null = null

export function setQueueListener(listener: QueueListener | null): void {
  queueListener = listener
}

function toQueueMessages(entry: ChatSessionEntry): QueueMessage[] {
  return entry.queue.map((item) => ({ id: item.id, text: item.text }))
}

// 推送某会话最新排队列表
function broadcastQueue(sessionId: string, entry: ChatSessionEntry): void {
  queueListener?.({ session_id: sessionId, items: toQueueMessages(entry) })
}

// 清空会话排队（停止/销毁/异常收尾时调用）：本地元数据与 Pi 内部队列一起清掉
function clearEntryQueue(sessionId: string, entry: ChatSessionEntry): void {
  try {
    entry.session.clearQueue()
  } catch {
    // 会话已销毁时忽略
  }
  if (entry.queue.length === 0) return
  entry.queue = []
  broadcastQueue(sessionId, entry)
}

// 读取某会话当前排队列表（会话未打开时返回空）
export function getChatSessionQueue(sessionId: string): QueueMessage[] {
  const entry = chatSessions.get(sessionId)
  return entry ? toQueueMessages(entry) : []
}

// 加入排队发言：把消息交给 Pi 原生 steer 队列，等下一次模型/工具调用前注入
// 仅当会话正在回复中且不在压缩时允许，最多 MAX_QUEUED_MESSAGES 条
export async function enqueueChatSessionMessage(
  sessionId: string,
  config: ChatConfig,
  input: Omit<QueueEntry, 'id'>
): Promise<QueueMessage[]> {
  if (compactingSessions.has(sessionId)) {
    throw new LessonError('UNKNOWN', '上下文压缩进行中，暂不能排队发言')
  }
  const entry = await ensureChatSession(sessionId, config)
  if (!entry.busy) {
    throw new LessonError('UNKNOWN', '当前没有正在生成的回复，请直接发送')
  }
  if (entry.queue.length >= MAX_QUEUED_MESSAGES) {
    throw new LessonError(
      'UNKNOWN',
      `排队发言最多 ${MAX_QUEUED_MESSAGES} 条，请等待当前回复或先删除`
    )
  }
  const item: QueueEntry = { id: randomUUID(), ...input }
  entry.queue.push(item)
  try {
    await entry.session.steer(item.piText, toPiImages(item.images))
  } catch (err) {
    // 入队失败回滚本地元数据，避免界面显示未生效的排队项
    const index = entry.queue.indexOf(item)
    if (index >= 0) entry.queue.splice(index, 1)
    logger.error('LLM', '加入排队发言失败', err instanceof Error ? err.message : String(err))
    throw new LessonError('UNKNOWN', '当前回复已结束或不可排队，请直接发送')
  }
  broadcastQueue(sessionId, entry)
  return toQueueMessages(entry)
}

// 删除单条排队发言：Pi 只能整体清空队列，清空后按原顺序重新入队剩余项
export async function removeQueuedChatSessionMessage(
  sessionId: string,
  itemId: string
): Promise<QueueMessage[]> {
  const entry = chatSessions.get(sessionId)
  if (!entry) return []
  if (compactingSessions.has(sessionId)) {
    throw new LessonError('UNKNOWN', '上下文压缩进行中，暂不能修改排队')
  }
  const index = entry.queue.findIndex((item) => item.id === itemId)
  if (index < 0) return toQueueMessages(entry)
  entry.session.clearQueue()
  entry.queue.splice(index, 1)
  const remaining = entry.queue.slice()
  try {
    for (const item of remaining) {
      await entry.session.steer(item.piText, toPiImages(item.images))
    }
  } catch (err) {
    logger.error('LLM', '重新入队剩余排队发言失败', err instanceof Error ? err.message : String(err))
    // 重新入队失败时本地排队状态已与 Pi 不一致，直接清空并广播，避免界面显示永远不会送达的条目
    entry.queue = []
    broadcastQueue(sessionId, entry)
    throw new LessonError('UNKNOWN', '删除排队发言失败，请重试')
  }
  broadcastQueue(sessionId, entry)
  return toQueueMessages(entry)
}

// 清空某会话全部排队发言
export function clearChatSessionQueue(sessionId: string): QueueMessage[] {
  const entry = chatSessions.get(sessionId)
  if (!entry) return []
  clearEntryQueue(sessionId, entry)
  return []
}

// 从 Pi 用户消息内容中提取纯文本，用于匹配已送达的排队项
function extractUserMessageText(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .map((block) => {
      const record = asRecord(block)
      return record?.type === 'text' && typeof record.text === 'string' ? record.text : ''
    })
    .join('')
}

// 把本轮已生成的正文与 a2ui 围栏拼成最终文本（正常返回、分段落库、中断部分落库共用）
function composeTurnText(turn: Pick<TurnState, 'text' | 'lastAssistantText' | 'a2uiBlocks'>): string {
  const baseText = turn.text.trim() ? turn.text : turn.lastAssistantText
  return turn.a2uiBlocks.length
    ? `${baseText}${baseText.trim() ? '\n\n' : ''}\`\`\`a2ui\n${turn.a2uiBlocks.join('\n')}\n\`\`\``
    : baseText
}

// 分段是否可以落库：正文非空，或时间线里有除占位 step 之外的实际内容（思考/工具/进度/子 agent 等）
// 只有占位「组织回复内容」step 的空段不落库，避免写出空助手消息
function hasSegmentContent(segmentText: string, segmentTimeline?: TraceSnapshot): boolean {
  if (segmentText.trim()) return true
  return Boolean(segmentTimeline?.items.some((item) => item.kind !== 'step'))
}

// 压缩结果记录：手动 /compact 与 Pi 自动压缩（阈值/溢出）统一通过该结构回调
// 触发方式决定落库时 user 气泡的文案
export interface CompactionRecord {
  reason: 'manual' | 'threshold' | 'overflow'
  tokensBefore: number
  tokensAfter?: number
  summary: string
  usage?: CompactionResult['usage']
  durationMs: number
}

// 压缩完成监听（由 wsServer 注入，用于把压缩结果写入聊天消息）
type CompactionListener = (sessionId: string, record: CompactionRecord) => void
let compactionListener: CompactionListener | null = null

// 注入压缩结果监听回调
// 仅保存引用，实际落库由 wsServer 完成，避免本模块反向依赖消息存储
// 避免 chatSession 与 services/library 循环依赖
export function setCompactionListener(listener: CompactionListener | null): void {
  compactionListener = listener
}

// 各会话压缩开始时间：用于计算压缩耗时
const compactionStartedAt = new Map<string, number>()

// 等待某会话当前回复彻底结束：WS interrupt 已触发 abort，但 promptChatSession 的 finally 还在落库，
// 必须等它退出后再压缩，否则 Pi 的 manual compact() 会与运行中的 agent turn 冲突。
async function waitForTurnIdle(sessionId: string, timeoutMs = 10000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const entry = chatSessions.get(sessionId)
    if (!entry || !entry.busy) return
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  throw new LessonError('UNKNOWN', '当前回答尚未结束，请稍后再试')
}

type UnknownRecord = Record<string, unknown>

function asRecord(value: unknown): UnknownRecord | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as UnknownRecord)
    : undefined
}

function recordList(value: unknown): UnknownRecord[] {
  if (!Array.isArray(value)) return []
  return value.map(asRecord).filter((item): item is UnknownRecord => !!item)
}

function asString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed ? trimmed : undefined
}

function asNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

// 从工具 result / partialResult 的 content 中提取文本输出
function extractToolOutput(result: unknown): string | undefined {
  if (typeof result === 'string') return result.trim() ? result : undefined
  const record = asRecord(result)
  if (!record) return undefined
  const content = record.content
  if (Array.isArray(content)) {
    const texts = content
      .map((part) => asRecord(part))
      .filter(
        (part): part is UnknownRecord =>
          !!part && part.type === 'text' && typeof part.text === 'string'
      )
      .map((part) => part.text as string)
    if (texts.length > 0 && texts.join('').trim()) return texts.join('\n')
  }
  const text = asString(record.text)
  if (text) return text
  return undefined
}

function extractErrorText(result: unknown): string | undefined {
  const record = asRecord(result)
  const details = asRecord(record?.details)
  return asString(details?.error) ?? extractToolOutput(result)
}

// 子 agent 流式快照里的占位文本不写入 trace
function cleanSubagentOutput(value: string | undefined): string | undefined {
  const text = value?.trim()
  if (!text || text === '(running...)' || text === '(no output)') return undefined
  return value
}

// 从子 agent progress 中提取真实拿到的内部工具调用（recentTools 已结束，currentTool 运行中）
function extractSubagentTools(progressRecords: UnknownRecord[]): TraceSubagentTool[] | undefined {
  const tools: TraceSubagentTool[] = []
  for (const progress of progressRecords) {
    const failedTool = asString(progress.failedTool)
    for (const entry of recordList(progress.recentTools)) {
      const name = asString(entry.tool) ?? asString(entry.name)
      if (!name) continue
      tools.push({ name, status: failedTool === name ? 'error' : 'success' })
    }
    const currentTool = asString(progress.currentTool)
    if (currentTool) tools.push({ name: currentTool, status: 'running' })
  }
  return tools.length > 0 ? tools : undefined
}

// 思考强度英文值 -> 设置页使用的中文标签
const THINKING_LEVEL_LABELS: Record<string, string> = {
  off: '关闭',
  minimal: '最小',
  low: '低',
  medium: '中',
  high: '高',
  xhigh: '极高',
  max: '最大',
}

// 子 agent 不单独配置模型提供商，直接沿用主 agent 的模型配置。
// pi 内部把模型记为「provider/模型名:思考强度」（如 ai-tutor/hy4.1-flash:low），
// 展示时去掉内部 provider 前缀，只保留模型名与思考强度
function normalizeSubagentModel(raw: string | undefined): string | undefined {
  const value = raw?.trim()
  if (!value || /^inherit$/i.test(value)) return undefined
  let name = value.replace(/^ai-tutor\//, '')
  const match = /^(.*):([a-z]+)$/i.exec(name)
  const label = match ? THINKING_LEVEL_LABELS[match[2].toLowerCase()] : undefined
  if (match && label) name = `${match[1]} · ${label}`
  return name
}

// 解析 pi-subagents 的 details（results / progress / async 启动信息），缺失字段不伪造
function parseSubagentDetails(
  details: UnknownRecord | undefined,
  fallback: { agent?: string; task?: string; model?: string }
): SubagentTracePatch {
  const patch: SubagentTracePatch = {}
  if (!details) return patch
  const results = recordList(details.results)
  const progressList = recordList(details.progress)
  const firstResult = results[0]
  const firstProgress = progressList[0] ?? asRecord(firstResult?.progress)

  const agent = asString(firstResult?.agent) ?? asString(firstProgress?.agent) ?? fallback.agent
  if (agent) patch.agent = agent
  const taskFromResult = asString(firstResult?.task)
  // 结果里的任务可能是脱敏占位符，不能覆盖启动参数里的真实任务
  const isRedactedTask = (value: string | undefined): boolean =>
    !!value && /^\[?prompt redacted\]?$/i.test(value)
  const task =
    fallback.task ?? (isRedactedTask(taskFromResult) ? undefined : taskFromResult)
  if (task) patch.task = task
  const model = normalizeSubagentModel(
    asString(firstResult?.model) ?? asString(firstProgress?.model) ?? fallback.model
  )
  if (model) patch.model = model
  const runId = asString(details.runId) ?? asString(details.asyncId) ?? asString(firstResult?.runId)
  if (runId) patch.runId = runId

  const durations = [
    ...results.map((result) => asNumber(result.durationMs)),
    ...results.map((result) => asNumber(asRecord(result.progress)?.durationMs)),
    ...progressList.map((progress) => asNumber(progress.durationMs)),
  ].filter((value): value is number => value !== undefined)
  if (durations.length > 0) patch.durationMs = Math.max(...durations)
  else if (asNumber(details.durationMs) !== undefined) patch.durationMs = asNumber(details.durationMs)

  const failed =
    details.startFailed === true ||
    results.some(
      (result) =>
        asString(result.error) !== undefined ||
        (typeof result.exitCode === 'number' && result.exitCode !== 0) ||
        asString(asRecord(result.progress)?.status) === 'failed'
    )
  const active =
    progressList.some((progress) => {
      const status = asString(progress.status)
      return status === 'running' || status === 'pending'
    }) ||
    results.some((result) => {
      const status = asString(asRecord(result.progress)?.status)
      return status === 'running' || status === 'pending'
    })
  // 后台异步调用时 results 为空，只有 runId/asyncId：保持 running，不伪造内部工具
  const asyncWaiting =
    results.length === 0 && !!(asString(details.asyncId) || asString(details.asyncDir))
  if (failed) patch.status = 'error'
  else if (active || asyncWaiting) patch.status = 'running'
  else if (results.length > 0) patch.status = 'success'

  const errors = results
    .map((result) => asString(result.error))
    .filter((value): value is string => !!value)
  const error =
    errors.length > 0
      ? errors.join('\n')
      : asString(details.error) ?? (details.startFailed === true ? '子 agent 启动失败' : undefined)
  if (error) patch.error = error

  const outputs = results
    .map((result) => cleanSubagentOutput(asString(result.finalOutput)))
    .filter((value): value is string => !!value)
  if (outputs.length > 0) patch.output = outputs.join('\n\n')

  const progressRecords =
    progressList.length > 0
      ? progressList
      : results
          .map((result) => asRecord(result.progress))
          .filter((value): value is UnknownRecord => !!value)
  const tools = extractSubagentTools(progressRecords)
  if (tools) patch.tools = tools

  return patch
}

const WEB_TOOL_NAME_PATTERN = /^(web_|fetch_content$|source_check$|get_search_content$)/

function isWebTool(name: string): boolean {
  return WEB_TOOL_NAME_PATTERN.test(name)
}

interface TraceSourceCandidate {
  title?: string
  url: string
}

function normalizeSourceUrl(raw: string): string | undefined {
  // 去掉文本里 URL 尾部常见的标点
  const value = raw.trim().replace(/[),.;，。；）】]+$/u, '')
  if (!/^https?:\/\//i.test(value)) return undefined
  try {
    new URL(value)
  } catch {
    return undefined
  }
  return value
}

function pushSource(
  list: TraceSourceCandidate[],
  rawUrl: string | undefined,
  title?: string
): void {
  if (!rawUrl) return
  const url = normalizeSourceUrl(rawUrl)
  if (!url) return
  if (list.some((source) => source.url === url)) return
  const cleanTitle = title?.trim()
  list.push(cleanTitle ? { title: cleanTitle, url } : { url })
}

// 从联网工具结果中提取可识别的 URL 来源；识别不到就返回空数组
function extractWebSources(result: unknown): TraceSourceCandidate[] {
  const sources: TraceSourceCandidate[] = []
  const record = asRecord(result)
  const details = asRecord(record?.details)
  if (details) {
    // web_search 精选结果
    for (const query of recordList(details.curatedQueries)) {
      for (const source of recordList(query.sources)) {
        pushSource(sources, asString(source.url), asString(source.title))
      }
    }
    // source_check 的 artifact.sources
    const artifact = asRecord(details.artifact)
    for (const source of recordList(artifact?.sources)) {
      pushSource(sources, asString(source.url), asString(source.title))
    }
    // fetch_content 的 urls（单条时 details.title 是页面标题）
    const urls = Array.isArray(details.urls) ? details.urls : []
    const singleTitle = urls.length === 1 ? asString(details.title) : undefined
    for (const entry of urls) {
      if (typeof entry === 'string') {
        pushSource(sources, entry, singleTitle)
      } else {
        const item = asRecord(entry)
        pushSource(sources, asString(item?.url), asString(item?.title) ?? singleTitle)
      }
    }
    // 通用 results 数组
    for (const entry of recordList(details.results)) {
      pushSource(sources, asString(entry.url), asString(entry.title))
    }
  }
  const text = extractToolOutput(result)
  if (text) {
    // markdown 链接
    const linkPattern = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g
    let match: RegExpExecArray | null
    while ((match = linkPattern.exec(text)) !== null) pushSource(sources, match[2], match[1])
    // web_search 文本结果：序号标题 + 缩进 URL
    const pairPattern = /^\s*\d+\.\s+(.+?)\s*\n\s+(https?:\/\/\S+)/gm
    while ((match = pairPattern.exec(text)) !== null) pushSource(sources, match[2], match[1])
    // 剩余裸链接
    const urlPattern = /https?:\/\/[^\s<>"'）)\]]+/g
    while ((match = urlPattern.exec(text)) !== null) pushSource(sources, match[0])
  }
  return sources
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
  activeRetries.delete(sessionId)
  clearEntryQueue(sessionId, entry)
  chatSessions.delete(sessionId)
  try {
    entry.unsubscribe()
  } catch (err) {
    logger.warn('LLM', '取消会话事件订阅失败', err)
  }
  try {
    entry.session.dispose()
  } catch (err) {
    // 会话已销毁时忽略
    logger.warn('LLM', '销毁会话实例失败', err)
  }
  // 内容已在每轮结束时写入数据库，运行时文件可以删掉
  if (entry.filePath) {
    try {
      rmSync(entry.filePath, { force: true })
    } catch (err) {
      logger.warn('LLM', '删除会话运行时文件失败', err)
    }
  }
}

// 强制打断后丢弃卡死的 Pi 会话实例：不把半截会话写回数据库，下一轮按上次正常保存的内容重建
function dropStuckEntry(sessionId: string, entry: ChatSessionEntry): void {
  clearEntryQueue(sessionId, entry)
  if (chatSessions.get(sessionId) === entry) chatSessions.delete(sessionId)
  try {
    entry.unsubscribe()
  } catch (err) {
    logger.warn('LLM', '取消卡死会话事件订阅失败', err)
  }
  try {
    entry.session.dispose()
  } catch (err) {
    // 会话已销毁时忽略
    logger.warn('LLM', '销毁卡死会话实例失败', err)
  }
  const filePath = entry.session.sessionFile ?? entry.filePath
  if (filePath) {
    try {
      rmSync(filePath, { force: true })
    } catch (err) {
      logger.warn('LLM', '删除卡死会话运行时文件失败', err)
    }
  }
}

// 对话会话的读写/命令工具完全遵循设置页「工具」开关：开启的工具（含 read/write/edit/bash/grep/find/ls 等）
// 都会挂给模型，关闭的工具由 disabledTools 通过 excludeTools 排除；默认内置工具只含 read/bash/edit/write，
// 这里把 grep/find/ls（Windows 另加 powershell）追加进默认选择，再由 excludeTools 按开关剔除

// 构造（或复用）某个聊天会话的常驻 Pi 会话。模型/MCP/工具/Agent 设置变化时重建，历史从数据库恢复
// 按设置页工具开关组装自定义工具：文档产物工具需要绑定当前会话 id，所以按会话创建
function buildCustomTools(sessionId: string) {
  const enabledTools = getEnabledTools()
  const tools = [
    ...(enabledTools.includes('a2ui') ? [a2uiTool] : []),
    ...(enabledTools.includes('save_artifact') ? [createSaveArtifactTool(sessionId)] : []),
    ...(enabledTools.includes('read_artifact') ? [readArtifactTool] : []),
    ...(enabledTools.includes('artifact_folder') ? [artifactFolderTool] : []),
    ...(enabledTools.includes('workspace_manage') ? [workspaceManageTool] : []),
    ...(enabledTools.includes('office_read') ? [officeReadTool] : []),
    ...(enabledTools.includes('skill_install') ? [skillInstallTool] : []),
    ...(enabledTools.includes('mcp_install') ? [mcpInstallTool] : []),
  ]
  return tools.length > 0 ? tools : undefined
}

async function ensureChatSession(sessionId: string, config: ChatConfig): Promise<ChatSessionEntry> {
  const pi = await import('@earendil-works/pi-coding-agent')
  const { agentDir, cwd: defaultCwd } = getPiDirs()
  // 会话绑定项目时用项目记录里的 path，未绑定才用默认工作区；
  // 目录不存在时保持该路径，让文件工具自然报错，由模型在正文提示用户，不静默切换到默认工作区
  const cwd = resolveSessionWorkspacePath(sessionId) ?? defaultCwd
  const agentSettings = getAgentSettings()
  // 该会话实际生效的思考等级（开关关闭时为全局值），同时进签名：变化后重建 Pi 会话
  const sessionThinkingLevel = resolveSessionThinkingLevel(sessionId)
  const mcpConfig = await syncMcpServersToPiAdapter(agentDir)
  const extensionPaths = resolveEnabledPluginExtensions()
  const disabledTools = getDisabledTools()
  const signature = createHash('sha1')
    .update(
      JSON.stringify({
        baseUrl: config.baseUrl,
        apiFormat: config.apiFormat,
        model: config.model,
        contextWindow: config.contextWindow,
        maxOutputTokens: config.maxOutputTokens,
        supportsReasoning: config.supportsReasoning,
        supportsVision: config.supportsVision,
        thinkingLevels: config.thinkingLevels,
        apiKey: createHash('sha1').update(config.apiKey).digest('hex'),
        mcpConfig,
        extensionPaths,
        disabledTools,
        agentSettings,
        sessionThinkingLevel,
        cwd,
        skillsSignature: getEnabledSkillsSignature(),
      })
    )
    .digest('hex')

  const cached = chatSessions.get(sessionId)
  if (cached && cached.signature === signature) return cached
  if (cached) disposeEntry(sessionId, cached)

  const settingsManager = createPiSettingsManager(pi, agentSettings, config.contextWindow)
  const { runtime, model } = await createPiModel(pi, config)
  // 每次重建会话时把当前账户启用的技能物化到磁盘，交给 Pi 原生加载
  const skillPaths = materializeEnabledSkills()
  const resourceLoader = buildPiResourceLoader({
    pi,
    cwd,
    agentDir,
    settingsManager,
    extensionPaths,
    skillPaths,
    agentsMd: agentSettings.agentsMd,
    // 仅主对话追加 Markdown 输出规范，一次性任务不注入该提示
    appendSystemPrompt: CHAT_MARKDOWN_GUIDE,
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
    thinkingLevel: resolveEffectiveThinkingLevel(sessionThinkingLevel, config),
    sessionManager,
    settingsManager,
    resourceLoader,
    tools: getPlatformExtraTools(),
    excludeTools: disabledTools,
    // 自定义工具按设置页开关注册：关闭后模型无法调用（A2UI 界面、生成文档产物）
    customTools: buildCustomTools(sessionId),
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
    queue: [],
  }
  entry.unsubscribe = session.subscribe((event) => {
    // 所有压缩（手动 /compact 与自动阈值/溢出压缩）都会触发以下事件：
    // 记录开始时间并在成功结束时回调压缩结果，供上层落库展示
    if (event.type === 'compaction_start') {
      compactionStartedAt.set(sessionId, Date.now())
    } else if (event.type === 'compaction_end') {
      const startedAt = compactionStartedAt.get(sessionId)
      compactionStartedAt.delete(sessionId)
      // 被取消或没有结果（失败）的压缩不记录
      if (event.result && !event.aborted) {
        compactionListener?.(sessionId, {
          reason: event.reason,
          tokensBefore: event.result.tokensBefore,
          tokensAfter: event.result.estimatedTokensAfter,
          summary: event.result.summary,
          usage: event.result.usage,
          durationMs: startedAt ? Date.now() - startedAt : 0,
        })
      }
    }
    // 压缩期间没有进行中的轮次：转发 Pi 的真实压缩事件（开始摘要、重试等待、重试开始）供前端展示
    if (compactingSessions.has(sessionId)) {
      if (event.type === 'compaction_start') {
        broadcastCompacting(sessionId, true, '正在生成上下文摘要…', { phase: 'summarizing' })
      } else if (event.type === 'summarization_retry_scheduled') {
        const delaySec = Math.max(1, Math.round(event.delayMs / 1000))
        broadcastCompacting(
          sessionId,
          true,
          `摘要生成失败，${delaySec} 秒后重试（第 ${event.attempt}/${event.maxAttempts} 次）`,
          {
            phase: 'retrying',
            attempt: event.attempt,
            maxAttempts: event.maxAttempts,
            delayMs: event.delayMs,
          }
        )
      } else if (
        event.type === 'summarization_retry_attempt_start' &&
        event.source === 'compaction'
      ) {
        broadcastCompacting(sessionId, true, '正在重新生成上下文摘要…', { phase: 'summarizing' })
      }
    }
    // 模型请求失败后的自动重试：广播当前重试次数，页面在对话区展示「第 X/Y 次」提示
    if (event.type === 'auto_retry_start') {
      const payload: AutoRetryPayload = {
        session_id: sessionId,
        running: true,
        attempt: event.attempt,
        max_attempts: event.maxAttempts,
        delay_ms: event.delayMs,
        error_message: event.errorMessage,
      }
      activeRetries.set(sessionId, payload)
      retryListener?.(payload)
    } else if (event.type === 'auto_retry_end') {
      const current = activeRetries.get(sessionId)
      activeRetries.delete(sessionId)
      retryListener?.({
        session_id: sessionId,
        running: false,
        attempt: event.attempt,
        max_attempts: current?.max_attempts ?? Math.max(1, event.attempt),
        ...(event.success ? {} : { error_message: event.finalError }),
      })
    }
    const turn = entry.turn
    // 排队消息送达：Pi 在下一次模型调用前注入 steered 用户消息（message_start role=user）
    // 此时移除排队项、广播列表并落库用户消息；若此前已有助手内容则作为独立一段先落库
    if (event.type === 'message_start' && event.message.role === 'user' && entry.queue.length > 0) {
      const deliveredText = extractUserMessageText(event.message.content)
      const index = entry.queue.findIndex(
        (item) => item.piText === deliveredText || item.text === deliveredText
      )
      if (index >= 0) {
        const [item] = entry.queue.splice(index, 1)
        if (turn) {
          // 先把此前已生成的助手回复作为独立一段落库，再落库新送达的用户消息，
          // 保证消息顺序为「旧回复 -> 新用户发言」，不会把旧回复排到新发言后面
          const segmentText = composeTurnText(turn)
          const segmentTimeline = turn.trace?.snapshot()
          if (hasSegmentContent(segmentText, segmentTimeline)) {
            turn.onSegmentComplete?.({
              text: segmentText,
              ...(turn.currentMetrics ? { metrics: turn.currentMetrics } : {}),
              ...(segmentTimeline ? { timeline: segmentTimeline } : {}),
            })
          }
          // 重置本轮累计状态，下一段助手回复从零开始计数
          turn.text = ''
          turn.a2uiBlocks = []
          turn.lastAssistantText = ''
          turn.lastAssistantError = ''
          turn.lastStopReason = ''
          turn.currentMetrics = undefined
          turn.requestStartedAt = Date.now()
          turn.requestTimestampSet = false
          turn.firstTokenAt = undefined
          // 分段已落库，时间线重新开始记录下一段回复
          turn.trace?.reset()
          turn.trace?.step('组织回复内容')
        }
        // 用户消息落库后再广播排队变化，保证页面收到队列更新后回拉消息能看到这条用户发言
        item.onDelivered?.()
        broadcastQueue(sessionId, entry)
      }
    }
    if (!turn) return
    // 任何会话事件都说明本轮仍在推进：重置空闲超时计时器（子 agent 运行时会每秒推送进度）
    entry.onActivity?.()
    if (event.type === 'message_start' && event.message.role === 'assistant') {
      // Pi 的 timestamp 为模型请求开始时间，首条助手消息用它校准本轮请求起点
      if (!turn.requestTimestampSet) {
        const timestamp = asNumber((event.message as { timestamp?: unknown }).timestamp)
        if (timestamp) turn.requestStartedAt = timestamp
        turn.requestTimestampSet = true
      }
    }
    if (event.type === 'message_update') {
      const ame = event.assistantMessageEvent
      // 第一个模型输出 token（含思考首 token）到达时间，用于计算首字延迟
      if (turn.firstTokenAt === undefined) {
        const delta =
          ame.type === 'text_delta' || ame.type === 'thinking_delta' || ame.type === 'toolcall_delta'
            ? ame.delta
            : ''
        if (delta) turn.firstTokenAt = Date.now()
      }
      if (ame.type === 'text_delta') {
        const delta = ame.delta
        if (delta) {
          turn.text += delta
          // 正文增量同步写入时间线，与思考/工具项按发生顺序交错
          turn.trace?.text(delta)
          turn.onDelta?.(delta)
        }
      }
      if (ame.type === 'thinking_delta') {
        const delta = ame.delta
        if (delta) turn.onThinking?.(delta)
      }
    }
    // 工具执行：普通工具写 tool 项，subagent 写 subagent 项（含真实拿到的内部工具与结果）
    if (event.type === 'tool_execution_start') {
      if (event.toolName === 'subagent') {
        const args = asRecord(event.args)
        turn.trace?.subagentStart(event.toolCallId, {
          agent: asString(args?.agent),
          task: asString(args?.task),
          model: normalizeSubagentModel(asString(args?.model)),
        })
      } else {
        turn.trace?.toolStart(event.toolCallId, event.toolName, event.args)
      }
    }
    if (event.type === 'tool_execution_update') {
      if (event.toolName === 'subagent') {
        const args = asRecord(event.args)
        const details = asRecord(asRecord(event.partialResult)?.details)
        const patch = parseSubagentDetails(details, {
          agent: asString(args?.agent),
          task: asString(args?.task),
          model: normalizeSubagentModel(asString(args?.model)),
        })
        const output = patch.output ?? cleanSubagentOutput(extractToolOutput(event.partialResult))
        if (output !== undefined) patch.output = output
        turn.trace?.subagentUpdate(event.toolCallId, patch)
      } else {
        const output = extractToolOutput(event.partialResult)
        if (output !== undefined) turn.trace?.toolUpdate(event.toolCallId, event.toolName, output)
      }
    }
    if (event.type === 'tool_execution_end') {
      const output = extractToolOutput(event.result)
      if (event.toolName === 'subagent') {
        const details = asRecord(asRecord(event.result)?.details)
        const patch = parseSubagentDetails(details, {})
        if (event.isError) {
          patch.status = 'error'
          patch.error = patch.error ?? extractErrorText(event.result) ?? '子 agent 执行失败'
        }
        if (event.durationMs !== undefined) patch.durationMs = event.durationMs
        const finalOutput = patch.output ?? cleanSubagentOutput(output)
        if (finalOutput !== undefined) patch.output = finalOutput
        turn.trace?.subagentEnd(event.toolCallId, patch)
        if (patch.status === 'error') {
          turn.trace?.error('子 agent 执行失败', patch.error ?? finalOutput)
        }
      } else {
        const errorText = event.isError
          ? extractErrorText(event.result) ?? '工具执行失败'
          : undefined
        turn.trace?.toolEnd(event.toolCallId, event.toolName, {
          output: event.isError ? undefined : output,
          error: errorText,
          isError: event.isError,
          durationMs: event.durationMs,
        })
        if (event.isError) {
          turn.trace?.error(`${event.toolName} 执行失败`, errorText)
        } else if (isWebTool(event.toolName)) {
          // 联网工具结果中可识别的 URL 写入 source 项；识别不到不写
          for (const source of extractWebSources(event.result)) {
            turn.trace?.source(source.title, source.url)
          }
        }
      }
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
        const serialized = messages.map((item) => JSON.stringify(item))
        for (const item of serialized) turn.a2uiBlocks.push(item)
        // a2ui 围栏也按发生顺序写入时间线，保证界面消息出现在工具结果之后
        if (serialized.length > 0) {
          turn.trace?.text(`\n\n\`\`\`a2ui\n${serialized.join('\n')}\n\`\`\`\n`)
        }
      }
    }
    if (event.type === 'message_end' && event.message.role === 'assistant') {
      const assistant = event.message as {
        stopReason?: string
        errorMessage?: string
        content?: unknown
        usage?: { output?: unknown }
        durationMs?: unknown
      }
      turn.lastStopReason = assistant.stopReason ?? ''
      // 从 Pi 助手消息取输出 token 与生成耗时，结合首 token 到达时间计算回复性能指标
      const outputTokens = asNumber(assistant.usage?.output)
      const durationMs = asNumber(assistant.durationMs)
      const ttftMs =
        turn.firstTokenAt !== undefined
          ? Math.max(0, Math.round(turn.firstTokenAt - turn.requestStartedAt))
          : undefined
      const metrics: ReplyMetrics = {}
      if (ttftMs !== undefined && ttftMs > 0) metrics.ttftMs = ttftMs
      if (outputTokens !== undefined && outputTokens > 0) metrics.outputTokens = Math.round(outputTokens)
      if (durationMs !== undefined && durationMs > 0) metrics.durationMs = Math.round(durationMs)
      turn.currentMetrics = metrics
      if (
        turn.onReplyMetrics &&
        (metrics.ttftMs !== undefined ||
          (metrics.outputTokens !== undefined && metrics.durationMs !== undefined))
      ) {
        turn.onReplyMetrics(metrics)
      }
      // Pi 在 message_end 回调返回后才把消息写入会话记录，延后到微任务再通知用量刷新
      if (turn.onUsageChange) {
        const notifyUsage = turn.onUsageChange
        queueMicrotask(() => notifyUsage())
      }
      if (assistant.stopReason === 'error' && assistant.errorMessage) {
        turn.lastAssistantError = assistant.errorMessage
        turn.trace?.error('模型调用失败', assistant.errorMessage)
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
      if (text) {
        // 流式增量未收到时用完整助手文本补齐时间线，避免只有思考过程没有正文
        if (!turn.text.trim()) turn.trace?.text(text)
        turn.lastAssistantText = text
      }
    }
    // 上下文压缩 / 独立用量条目变化后同样刷新用量
    if (
      event.type === 'entry_appended' &&
      (event.entry.type === 'compaction' ||
        event.entry.type === 'branch_summary' ||
        event.entry.type === 'usage') &&
      turn.onUsageChange
    ) {
      const notifyUsage = turn.onUsageChange
      queueMicrotask(() => notifyUsage())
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
  onUsageChange?: () => void
  onReplyMetrics?: (metrics: ReplyMetrics) => void
  // 分段回复：排队消息注入前的助手内容先作为独立一段回调出去落库
  onSegmentComplete?: (segment: AssistantSegment) => void
  trace?: TraceRecorder
  images?: ChatImage[]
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
  let entry = await ensureChatSession(sessionId, config)
  if (entry.busy) {
    // 同一会话上一轮还在生成：先尝试打断；1 秒内仍未结束说明会话已卡死，丢弃后按数据库内容重建
    await Promise.race([
      entry.session.abort().catch(() => undefined),
      new Promise((resolve) => setTimeout(resolve, 1000)),
    ])
    if (entry.busy) {
      dropStuckEntry(sessionId, entry)
      entry = await ensureChatSession(sessionId, config)
    }
  }
  const turn: TurnState = {
    text: '',
    a2uiBlocks: [],
    lastAssistantText: '',
    lastAssistantError: '',
    lastStopReason: '',
    onSegmentComplete: options.onSegmentComplete,
    requestStartedAt: Date.now(),
    requestTimestampSet: false,
    onDelta: options.onDelta,
    onThinking: options.onThinking,
    onUsageChange: options.onUsageChange,
    onReplyMetrics: options.onReplyMetrics,
    trace: options.trace,
  }
  // 拼接本轮已生成的部分正文（含 a2ui 围栏），正常返回与中断/报错落库共用
  const composeFinalText = (): string => composeTurnText(turn)
  entry.turn = turn
  entry.busy = true

  let abortedByUser = false
  let timedOut = false
  // 强制结束标记：打断/超时后 Pi 会话迟迟不返回（如后台异步子 agent 仍在运行）时置为 true 并丢弃会话
  let forceClosed = false
  let rejectForce: ((err: LessonError) => void) | null = null
  const forceAbortPromise = new Promise<never>((_, reject) => {
    rejectForce = reject
  })
  // 打断/超时后等 Pi 正常收尾的宽限时间，超过就强制结束，避免界面一直卡在“正在思考”
  const ABORT_GRACE_MS = 1500
  let abortGraceTimer: NodeJS.Timeout | null = null
  const requestAbort = (): void => {
    void entry.session.abort().catch(() => undefined)
    if (abortGraceTimer) return
    abortGraceTimer = setTimeout(() => {
      if (forceClosed) return
      forceClosed = true
      rejectForce?.(
        new LessonError(
          abortedByUser ? 'INTERRUPTED' : 'TIMEOUT',
          abortedByUser ? '已打断当前回答' : '模型接口请求超时，请检查网络后重试'
        )
      )
    }, ABORT_GRACE_MS)
    abortGraceTimer.unref?.()
  }
  const timeoutMs = options.timeoutMs ?? 180000
  // 空闲超时：从本轮开始计时，模型流式输出、工具执行、子 agent 进度等任意会话事件都会重新计时。
  // 不能用整轮固定超时：子 agent 可能连续运行数分钟（期间模型并未卡住），固定超时会在中途打断并误报超时。
  let timer: NodeJS.Timeout | null = null
  const armIdleTimer = (): void => {
    if (timedOut || abortedByUser) return
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => {
      timedOut = true
      requestAbort()
    }, timeoutMs)
    timer.unref?.()
  }
  entry.onActivity = armIdleTimer
  armIdleTimer()
  const handleAbort = (): void => {
    abortedByUser = true
    // 停止 = 放弃本轮及排队：清空尚未送达的排队发言
    clearEntryQueue(sessionId, entry)
    requestAbort()
  }
  if (options.signal?.aborted) {
    // 请求在进入模型调用前就已被用户中止
    abortedByUser = true
  } else {
    options.signal?.addEventListener('abort', handleAbort, { once: true })
  }

  try {
    if (abortedByUser) {
      throw new LessonError('INTERRUPTED', '已打断当前回答')
    }
    const promptPromise = entry.session.prompt(message, {
      expandPromptTemplates: false,
      images: toPiImages(options.images),
    })
    // 强制打断后迟到的 rejection 不再向外抛，避免未处理异常
    promptPromise.catch(() => undefined)
    await Promise.race([promptPromise, forceAbortPromise])
    if (abortedByUser) {
      throw new LessonError('INTERRUPTED', '已打断当前回答')
    }
    if (timedOut) throw new LessonError('TIMEOUT', '模型接口请求超时，请检查网络后重试')
    // 工具产出的 A2UI 消息统一拼成 ```a2ui 围栏，复用现有前端解析与渲染链路
    const finalText = composeFinalText()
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
    const mapped = mapTurnError(err, abortedByUser, timedOut)
    // 模型调用失败统一记入思考过程（界面在「思考过程 → 模型调用失败」展示错误详情），
    // 未走到 message_end 的失败（超时、网络异常等）也在这里补记一条，已有同名错误则不重复记
    if (isModelCallErrorCode(mapped.code) && turn.trace && !turn.trace.hasError('模型调用失败')) {
      turn.trace.error('模型调用失败', mapped.message)
    }
    // 用户中断不是模型错误：写入固定中断项供渲染层显示「处理被中断」（已存在同名则不重复记）
    if (mapped.code === 'INTERRUPTED' && turn.trace && !turn.trace.hasError(INTERRUPTED_TRACE_MESSAGE)) {
      turn.trace.error(INTERRUPTED_TRACE_MESSAGE)
    }
    // 中断/报错/超时时把已生成的部分正文带出去，供调用方落库
    if (!mapped.partialText) mapped.partialText = composeFinalText()
    throw mapped
  } finally {
    if (timer) clearTimeout(timer)
    if (entry.onActivity === armIdleTimer) entry.onActivity = undefined
    if (abortGraceTimer) clearTimeout(abortGraceTimer)
    options.signal?.removeEventListener('abort', handleAbort)
    // 本轮结束后仍未送达的排队发言一并放弃，避免残留到下一轮
    clearEntryQueue(sessionId, entry)
    entry.turn = null
    if (forceClosed) {
      // 会话卡死被强制结束：丢弃该实例，不把半截会话写回数据库
      dropStuckEntry(sessionId, entry)
    } else if (chatSessions.get(sessionId) === entry) {
      await syncSessionFile(sessionId, entry)
      // Pi 在 prompt 返回后可能还有尾部落盘，稍后再同步一次兜底；
      // 压缩流程会在 compact() 后再次同步最终 JSONL，所以这里不覆盖压缩结果
      const delayed = setTimeout(() => {
        if (chatSessions.get(sessionId) === entry && !compactingSessions.has(sessionId)) {
          void syncSessionFile(sessionId, entry)
        }
      }, 1000)
      delayed.unref?.()
    }
    // 同步落库完成后再解除 busy，等待压缩的流程才能确保拿到最终会话文件
    entry.busy = false
  }
}

// 手动上下文压缩（/compact）：停掉进行中的回复后调用 Pi 原生 compact()，压缩期间不可被中断。
// 返回 Pi 压缩结果并同步最新会话 JSONL 到数据库，保证刷新后压缩摘要仍在。
export async function compactChatSession(
  sessionId: string,
  config: ChatConfig,
  stopActive?: () => void
): Promise<{
  tokensBefore: number
  estimatedTokensAfter?: number
  summary?: string
  usage?: { input: number; output: number; totalTokens: number }
  durationMs?: number
}> {
  if (compactingSessions.has(sessionId)) {
    throw new LessonError('UNKNOWN', '上下文压缩正在进行中，请稍候')
  }
  const startedAt = Date.now()
  compactingSessions.add(sessionId)
  broadcastCompacting(sessionId, true, '正在压缩上下文，不可中断…')
  try {
    let entry = await ensureChatSession(sessionId, config)
    if (entry.busy) {
      // 回复进行中：先走与 stop 相同的打断逻辑（部分正文照常落库），等本轮彻底退出后再压缩
      if (stopActive) stopActive()
      else void entry.session.abort().catch(() => undefined)
      await waitForTurnIdle(sessionId)
      entry = await ensureChatSession(sessionId, config)
    }
    if (entry.session.isCompacting) {
      throw new LessonError('UNKNOWN', '上下文压缩正在进行中，请稍候')
    }
    // 压缩开始前读取 Pi 的真实上下文占用，作为进行中阶段的实时数据展示
    const usage = entry.session.getContextUsage()
    broadcastCompacting(sessionId, true, '正在压缩上下文，不可中断…', {
      phase: 'preparing',
      contextTokens: usage?.tokens ?? null,
      contextWindow: usage?.contextWindow,
    })
    const result = await entry.session.compact()
    await syncSessionFile(sessionId, entry)
    // Pi 压缩后可能还有尾随的条目写入，稍后再同步一次并跳过已结束的会话，避免摘要丢失
    if (chatSessions.get(sessionId) === entry) {
      const delayed = setTimeout(() => {
        if (chatSessions.get(sessionId) === entry && !compactingSessions.has(sessionId)) {
          void syncSessionFile(sessionId, entry)
        }
      }, 1000)
      delayed.unref?.()
    }
    return {
      tokensBefore: result.tokensBefore,
      estimatedTokensAfter: result.estimatedTokensAfter,
      summary: result.summary,
      // 只保留前端展示需要的用量字段，避免把完整 cost 明细写进消息记录
      usage: result.usage
        ? {
            input: result.usage.input,
            output: result.usage.output,
            totalTokens: result.usage.totalTokens,
          }
        : undefined,
      durationMs: Date.now() - startedAt,
    }
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err)
    if (/Nothing to compact/i.test(raw)) {
      throw new LessonError('UNKNOWN', '当前会话内容较少，无需压缩')
    }
    if (/Already compacted/i.test(raw)) {
      throw new LessonError('UNKNOWN', '上下文刚刚压缩过，暂无新内容可压缩')
    }
    if (/Compaction cancelled/i.test(raw)) {
      throw new LessonError('UNKNOWN', '上下文压缩已取消')
    }
    throw new LessonError('UNKNOWN', `上下文压缩失败：${raw.slice(0, 160)}`)
  } finally {
    compactingSessions.delete(sessionId)
    broadcastCompacting(sessionId, false)
  }
}

// 删除聊天会话时调用：销毁常驻会话、删除运行时文件、清掉数据库里的会话 JSONL
export function disposeChatSession(sessionId: string): void {
  const entry = chatSessions.get(sessionId)
  if (entry) disposeEntry(sessionId, entry)
  deletePiSessions([sessionId])
}

// 编辑历史用户消息后重发：销毁常驻 Pi 会话，把库内会话 JSONL 截断到目标消息之前（保留更早的上下文），
// 再删除运行时文件；下一轮 ensureChatSession 会用截断后的内容重建，只追加修改后的新消息。
export function truncateChatSession(
  sessionId: string,
  target: { content: string; createdAt: number }
): void {
  const entry = chatSessions.get(sessionId)
  if (entry) {
    // 先把常驻会话的最新内容同步进库，再丢弃实例（不能把截断前的完整内容再写回）
    syncSessionFileSync(sessionId, entry)
    dropStuckEntry(sessionId, entry)
  }
  const saved = getPiSessionContent(sessionId)
  const truncated = saved.trim() ? truncatePiSessionJsonl(saved, target) : null
  if (truncated) {
    savePiSessionContent(sessionId, truncated)
  } else {
    deletePiSessions([sessionId])
  }
  try {
    rmSync(join(getPiDirs().agentDir, 'sessions', `${sessionId}.jsonl`), { force: true })
  } catch (err) {
    logger.warn('LLM', '删除截断后的会话运行时文件失败', err)
  }
}

// 会话是否正在生成（分支等操作前校验，避免复制到半截上下文）
export function isChatSessionBusy(sessionId: string): boolean {
  return Boolean(chatSessions.get(sessionId)?.busy)
}

// 分支会话：把源会话的 Pi 上下文截断到目标用户消息所在轮次结束，写到新会话名下。
// 新会话首次加载时用这份 JSONL 恢复模型上下文；源会话无上下文或截断失败时不写，新会话按空上下文处理。
export function saveBranchPiContext(
  sourceSessionId: string,
  newSessionId: string,
  targetUser: { content: string; createdAt: number }
): void {
  // 源会话可能常驻内存：先同步最新 JSONL 进库，避免分支拿到旧内容
  const entry = chatSessions.get(sourceSessionId)
  if (entry) syncSessionFileSync(sourceSessionId, entry)
  const saved = getPiSessionContent(sourceSessionId)
  if (!saved.trim()) return
  const truncated = truncatePiSessionJsonlToTurnEnd(saved, targetUser)
  if (truncated) savePiSessionContent(newSessionId, truncated)
}

// 活跃会话的原始用量数据：供 sessionUsage 服务聚合统计（历史会话直接解析库内 JSONL）
export interface LiveSessionUsageSnapshot {
  entries: unknown[]
  contextUsage?: { tokens: number | null; contextWindow: number; percent: number | null }
}

// 取常驻 Pi 会话的条目与上下文占用；会话未打开时返回 undefined
export function getLiveSessionUsageSnapshot(
  sessionId: string
): LiveSessionUsageSnapshot | undefined {
  const entry = chatSessions.get(sessionId)
  if (!entry) return undefined
  return {
    entries: entry.session.sessionManager.getEntries(),
    contextUsage: entry.session.getContextUsage(),
  }
}

// 应用退出时销毁全部常驻会话（回收 MCP 子进程）
export function disposeAllChatSessions(): void {
  for (const [sessionId, entry] of [...chatSessions]) {
    disposeEntry(sessionId, entry)
  }
}
