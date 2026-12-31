import type { SessionTokenUsage } from '@shared/schemas/agent.schema'
import { getLiveSessionUsageSnapshot } from '../agent/chatSession'
import { loadChatConfigForSession } from './models'
import { getPiSessionContent } from './piSessions'
import { getAgentSettings } from './settings'

// 会话 token 用量统计：与 Pi CLI footer 同规则，活跃会话直接读取 Pi 会话条目与上下文占用，
// 历史会话解析 pi_sessions 中保存的 JSONL，避免额外落库

interface UsageTotals {
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null
}

function readNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

// 把一条 Pi usage 对象转为可累加的字段，缺失字段按 0 处理
function readUsage(value: unknown): UsageTotals | null {
  const record = asRecord(value)
  if (!record) return null
  return {
    input: readNumber(record.input),
    output: readNumber(record.output),
    cacheRead: readNumber(record.cacheRead),
    cacheWrite: readNumber(record.cacheWrite),
  }
}

function parseSessionEntries(content: string): unknown[] {
  const entries: unknown[] = []
  for (const line of content.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed) continue
    try {
      entries.push(JSON.parse(trimmed))
    } catch {
      // 损坏行直接跳过，不影响其余统计
    }
  }
  return entries
}

// 汇总整份会话的 token 与最近一次请求的缓存命中率
function summarizeEntries(entries: unknown[]): {
  totals: UsageTotals
  latestCacheHitRate: number | null
} {
  const totals: UsageTotals = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }
  let latestCacheHitRate: number | null = null
  const add = (usage: UsageTotals | null): void => {
    if (!usage) return
    totals.input += usage.input
    totals.output += usage.output
    totals.cacheRead += usage.cacheRead
    totals.cacheWrite += usage.cacheWrite
  }
  for (const raw of entries) {
    const entry = asRecord(raw)
    if (!entry) continue
    if (entry.type === 'usage') {
      add(readUsage(entry.usage))
      continue
    }
    if (entry.type === 'message') {
      const message = asRecord(entry.message)
      if (!message) continue
      if (message.role === 'assistant') {
        const usage = readUsage(message.usage)
        if (!usage) continue
        add(usage)
        const promptTokens = usage.input + usage.cacheRead + usage.cacheWrite
        latestCacheHitRate = promptTokens > 0 ? (usage.cacheRead / promptTokens) * 100 : null
      } else if (message.role === 'toolResult') {
        add(readUsage(message.usage))
      }
      continue
    }
    if (entry.type === 'branch_summary' || entry.type === 'compaction') {
      add(readUsage(entry.usage))
    }
  }
  return { totals, latestCacheHitRate }
}

// 历史会话无活跃 AgentSession 时，用最后一次有效 assistant 回复的 prompt token 估算当前上下文；
// 压缩后没有新回复则为空（与 Pi getContextUsage 行为一致）
function deriveContextTokens(entries: unknown[]): number | null {
  let lastCompactionIndex = -1
  let lastAssistantIndex = -1
  let tokens: number | null = null
  entries.forEach((raw, index) => {
    const entry = asRecord(raw)
    if (!entry) return
    if (entry.type === 'compaction') lastCompactionIndex = index
    if (entry.type !== 'message') return
    const message = asRecord(entry.message)
    if (!message || message.role !== 'assistant') return
    if (message.stopReason === 'aborted' || message.stopReason === 'error') return
    const usage = readUsage(message.usage)
    if (!usage) return
    const promptTokens = usage.input + usage.cacheRead + usage.cacheWrite
    if (promptTokens <= 0) return
    tokens = promptTokens
    lastAssistantIndex = index
  })
  if (lastCompactionIndex >= 0 && lastAssistantIndex < lastCompactionIndex) return null
  return tokens
}

export async function getSessionTokenUsage(sessionId: string): Promise<SessionTokenUsage> {
  const live = getLiveSessionUsageSnapshot(sessionId)
  const entries = live?.entries ?? parseSessionEntries(getPiSessionContent(sessionId))
  const { totals, latestCacheHitRate } = summarizeEntries(entries)

  let contextWindow = live?.contextUsage?.contextWindow ?? 0
  if (contextWindow <= 0) {
    try {
      contextWindow = (await loadChatConfigForSession(sessionId)).contextWindow
    } catch {
      // 未配置模型时仅展示已统计的 token，不展示上下文占用
      contextWindow = 0
    }
  }

  let contextTokens: number | null = null
  let contextPercent: number | null = null
  if (live?.contextUsage && live.contextUsage.contextWindow > 0) {
    contextTokens = live.contextUsage.tokens
    contextPercent = live.contextUsage.percent
    contextWindow = live.contextUsage.contextWindow
  } else if (contextWindow > 0) {
    contextTokens = deriveContextTokens(entries)
    contextPercent = contextTokens !== null ? (contextTokens / contextWindow) * 100 : null
  }

  const agentSettings = getAgentSettings()

  return {
    input_tokens: totals.input,
    output_tokens: totals.output,
    cache_read_tokens: totals.cacheRead,
    cache_write_tokens: totals.cacheWrite,
    cache_hit_rate: latestCacheHitRate,
    context_tokens: contextTokens,
    context_window: contextWindow,
    context_percent: contextPercent,
    auto_compact_threshold: agentSettings.compactionEnabled
      ? agentSettings.compactionThreshold
      : null,
  }
}
