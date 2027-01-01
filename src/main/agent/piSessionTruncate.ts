// Pi 会话 JSONL 截断（纯函数，不依赖 electron，可单独测试）：
// 编辑历史用户消息后重发时，把 Pi 会话上下文截断到目标用户消息之前，保留更早的上下文、丢弃目标及其后的全部内容；
// 会话分支时保留到目标用户消息所在轮次结束（含该轮的助手输出与工具调用），供新会话复制上下文。

type UnknownRecord = Record<string, unknown>

interface PiChainItem {
  raw: string
  parsed: UnknownRecord
}

function asRecord(value: unknown): UnknownRecord | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as UnknownRecord)
    : undefined
}

function asString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed ? trimmed : undefined
}

function asNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

// 读取 Pi 会话条目里用户消息的文本（content 可能是字符串，或 [{type:'text', text}, ...] 数组）
function piUserMessageText(message: UnknownRecord | undefined): string | undefined {
  const content = message?.content
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return undefined
  const texts = content
    .map((part) => asRecord(part))
    .filter(
      (part): part is UnknownRecord => !!part && part.type === 'text' && typeof part.text === 'string'
    )
    .map((part) => part.text as string)
  return texts.length > 0 ? texts.join('') : undefined
}

function piEntryTimestampMs(entry: UnknownRecord): number | undefined {
  const ts = entry.timestamp
  if (typeof ts === 'number' && Number.isFinite(ts)) return ts
  if (typeof ts === 'string') {
    const parsed = Date.parse(ts)
    if (Number.isFinite(parsed)) return parsed
  }
  return asNumber(asRecord(entry.message)?.timestamp)
}

// 解析 Pi JSONL 的头行与当前生效的上下文链（Pi 会话是「头行 + parentId 串联的条目链」，从叶子回溯后反转）
function parsePiChain(content: string): { header: string; chain: PiChainItem[] } | null {
  const lines = content.split('\n').filter((line) => line.trim())
  if (lines.length === 0) return null
  const header = lines[0]
  const entries: PiChainItem[] = []
  for (const line of lines.slice(1)) {
    try {
      const record = asRecord(JSON.parse(line) as unknown)
      if (record) entries.push({ raw: line, parsed: record })
    } catch {
      // 跳过无法解析的行
    }
  }
  if (entries.length === 0) return null
  const byId = new Map<string, PiChainItem>()
  for (const item of entries) {
    const id = asString(item.parsed.id)
    if (id) byId.set(id, item)
  }
  // 从最后一条条目（当前叶子）沿 parentId 回溯出当前生效的上下文链路
  const chain: PiChainItem[] = []
  const visited = new Set<string>()
  let cursor: PiChainItem | undefined = entries[entries.length - 1]
  while (cursor) {
    const id = asString(cursor.parsed.id) ?? ''
    if (id && visited.has(id)) break
    if (id) visited.add(id)
    chain.push(cursor)
    const parentId = asString(cursor.parsed.parentId)
    cursor = parentId ? byId.get(parentId) : undefined
  }
  chain.reverse()
  return { header, chain }
}

// 在链上找与目标用户消息匹配的条目位置（文本一致；多条同文本时取发送时间最接近的一条）
function findUserMessageIndex(
  chain: PiChainItem[],
  target: { content: string; createdAt: number }
): number {
  let bestIndex = -1
  let bestDistance = Number.POSITIVE_INFINITY
  chain.forEach((item, index) => {
    if (item.parsed.type !== 'message') return
    const message = asRecord(item.parsed.message)
    if (message?.role !== 'user') return
    if (piUserMessageText(message) !== target.content) return
    const ts = piEntryTimestampMs(item.parsed)
    const distance = ts === undefined ? Number.POSITIVE_INFINITY : Math.abs(ts - target.createdAt)
    if (bestIndex < 0 || distance < bestDistance) {
      bestIndex = index
      bestDistance = distance
    }
  })
  return bestIndex
}

function serializePiChain(header: string, chain: PiChainItem[]): string {
  return `${[header, ...chain.map((item) => item.raw)].join('\n')}\n`
}

/**
 * 把 Pi 会话 JSONL 截断到目标用户消息之前。
 * 找不到对应条目（或内容为空）时返回 null，由调用方决定清空整个会话。
 */
export function truncatePiSessionJsonl(
  content: string,
  target: { content: string; createdAt: number }
): string | null {
  const parsed = parsePiChain(content)
  if (!parsed) return null
  const bestIndex = findUserMessageIndex(parsed.chain, target)
  if (bestIndex < 0) return null
  return serializePiChain(parsed.header, parsed.chain.slice(0, bestIndex))
}

/**
 * 会话分支用：把 Pi 会话 JSONL 保留到目标用户消息所在轮次结束
 * （含该用户消息及其后的助手输出、工具调用，直到下一个用户消息条目之前）。
 * 找不到对应条目时返回 null，由调用方按“新会话无 Pi 上下文”处理。
 */
export function truncatePiSessionJsonlToTurnEnd(
  content: string,
  target: { content: string; createdAt: number }
): string | null {
  const parsed = parsePiChain(content)
  if (!parsed) return null
  const index = findUserMessageIndex(parsed.chain, target)
  if (index < 0) return null
  let end = parsed.chain.length
  for (let i = index + 1; i < parsed.chain.length; i += 1) {
    const item = parsed.chain[i]
    if (item.parsed.type !== 'message') continue
    const message = asRecord(item.parsed.message)
    if (message?.role === 'user') {
      end = i
      break
    }
  }
  return serializePiChain(parsed.header, parsed.chain.slice(0, end))
}
