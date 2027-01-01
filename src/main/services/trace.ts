import type {
  ChatTimelineItem,
  TraceItem,
  TraceSubagentTool,
  TraceToolStatus,
} from '@shared/schemas/agent.schema'

// AI 回复的“思考过程”记录器：收集步骤、执行进度、模型思考内容、
// 工具/子 agent 执行与来源、错误，变化时节流把快照推给页面（chat:trace），
// 结束时给出可落库的快照。

// 单个字段的截断上限，避免工具参数/输出把 trace 撑得过大
const MAX_TRACE_FIELD_CHARS = 4000

type ToolTraceItem = Extract<TraceItem, { kind: 'tool' }>
type SubagentTraceItem = Extract<TraceItem, { kind: 'subagent' }>

export interface SubagentTracePatch {
  agent?: string
  task?: string
  model?: string
  runId?: string
  status?: TraceToolStatus
  durationMs?: number
  tools?: TraceSubagentTool[]
  output?: string
  error?: string
}

function clipOptional(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  if (!value.trim()) return undefined
  if (value.length <= MAX_TRACE_FIELD_CHARS) return value
  return `${value.slice(0, MAX_TRACE_FIELD_CHARS - 1)}…`
}

// 参数等任意值转成可读文本（对象走 JSON），并统一截断
function stringifyValue(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined
  if (typeof value === 'string') return clipOptional(value)
  try {
    const json = JSON.stringify(value)
    return json === undefined ? undefined : clipOptional(json)
  } catch {
    return clipOptional(String(value))
  }
}

function safeDuration(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(0, Math.round(value))
    : undefined
}

// 回复时间线快照：正文文本段与思考/工具项按发生顺序交错
export interface TraceSnapshot {
  items: ChatTimelineItem[]
  duration_ms: number
}

export class TraceRecorder {
  private items: ChatTimelineItem[] = []
  private startedAt = Date.now()
  private timer: ReturnType<typeof setTimeout> | null = null
  private finished = false

  constructor(private readonly onEmit: (snapshot: TraceSnapshot, running: boolean) => void) {}

  // 正文增量：追加到时间线末尾的文本段，与思考/工具项按实际发生顺序交错
  text(delta: string): void {
    if (this.finished || !delta) return
    const last = this.items[this.items.length - 1]
    if (last && last.kind === 'text') {
      last.text += delta
    } else {
      // 仅新建文本段时打点，后续追加保留原 atMs
      this.items.push({ kind: 'text', text: delta, atMs: Date.now() })
    }
    this.scheduleEmit(60)
  }

  // 普通步骤（如“判断你的问题类型”）
  step(text: string): void {
    const value = text.trim()
    if (this.finished || !value) return
    const last = this.items[this.items.length - 1]
    if (last && last.kind === 'step' && last.text === value) return
    this.items.push({ kind: 'step', text: value, atMs: Date.now() })
    this.emit()
  }

  // 带进度的执行项（如“生成「知识精讲」模块 1/2”“预生成讲解音频 5/12”）：
  // 同名的进度项只保留一条并原地更新，顺序即首次出现的位置
  progress(text: string, current: number, total: number): void {
    const value = text.trim()
    if (this.finished || !value) return
    const safeTotal = Math.max(0, total)
    const safeCurrent = Math.max(0, Math.min(current, safeTotal || current))
    for (let index = this.items.length - 1; index >= 0; index--) {
      const item = this.items[index]
      if (item.kind !== 'progress' || item.text !== value) continue
      if (item.current === safeCurrent && item.total === safeTotal) return
      item.current = safeCurrent
      item.total = safeTotal
      this.emit()
      return
    }
    // 新建进度项时打点，同名进度项原地更新保留原 atMs
    this.items.push({
      kind: 'progress',
      text: value,
      current: safeCurrent,
      total: safeTotal,
      atMs: Date.now(),
    })
    this.emit()
  }

  // 模型思考内容增量：合并进同一段思考文本，节流推送（避免逐字刷屏）
  thinking(delta: string): void {
    if (this.finished || !delta) return
    const last = this.items[this.items.length - 1]
    if (last && last.kind === 'thinking') {
      last.text += delta
    } else {
      // 仅新建思考段时打点，后续追加保留原 atMs
      this.items.push({ kind: 'thinking', text: delta, atMs: Date.now() })
    }
    this.scheduleEmit()
  }

  // 普通工具开始执行
  toolStart(id: string, name: string, args?: unknown): void {
    if (this.finished) return
    const key = id.trim() || name
    const argsText = stringifyValue(args)
    const existing = this.findTool(key)
    if (existing) {
      existing.name = name || existing.name
      if (argsText !== undefined) existing.args = argsText
      existing.status = 'running'
      this.emit()
      return
    }
    // 仅新建工具项时打点，已存在项原地更新不改 atMs
    const item: ToolTraceItem = { kind: 'tool', id: key, name, status: 'running', atMs: Date.now() }
    if (argsText !== undefined) item.args = argsText
    this.items.push(item)
    this.emit()
  }

  // 工具流式输出（节流推送，避免高频更新刷屏）
  toolUpdate(id: string, name: string, output?: string): void {
    if (this.finished) return
    const key = id.trim() || name
    const existing = this.findTool(key)
    if (!existing) {
      this.toolStart(key, name)
    }
    const item = this.findTool(key)
    if (!item) return
    const outputText = clipOptional(output)
    if (outputText === undefined || item.output === outputText) return
    item.output = outputText
    this.scheduleEmit()
  }

  // 工具结束：写入最终输出/错误与耗时
  toolEnd(
    id: string,
    name: string,
    result: { output?: string; error?: string; isError?: boolean; durationMs?: number }
  ): void {
    if (this.finished) return
    const key = id.trim() || name
    let item = this.findTool(key)
    if (!item) {
      item = { kind: 'tool', id: key, name, status: 'running', atMs: Date.now() }
      this.items.push(item)
    }
    if (name) item.name = name
    item.status = result.isError ? 'error' : 'success'
    const output = clipOptional(result.output)
    if (output !== undefined) item.output = output
    const error = clipOptional(result.error)
    if (error !== undefined) item.error = error
    const durationMs = safeDuration(result.durationMs)
    if (durationMs !== undefined) item.durationMs = durationMs
    this.emit()
  }

  // 子 agent 开始执行（agent/task/model 来自工具参数）
  subagentStart(
    id: string,
    info: { agent?: string; task?: string; model?: string; runId?: string }
  ): void {
    if (this.finished) return
    const key = id.trim() || 'subagent'
    const existing = this.findSubagent(key)
    if (existing) {
      this.applySubagentPatch(existing, info)
      this.emit()
      return
    }
    const item: SubagentTraceItem = {
      kind: 'subagent',
      id: key,
      status: 'running',
      atMs: Date.now(),
    }
    this.applySubagentPatch(item, info)
    this.items.push(item)
    this.emit()
  }

  // 子 agent 运行中更新（内部工具、部分输出等），节流推送
  subagentUpdate(id: string, patch: SubagentTracePatch): void {
    if (this.finished) return
    const key = id.trim() || 'subagent'
    let item = this.findSubagent(key)
    if (!item) {
      // 补建子 agent 项时打点，已有项由 applySubagentPatch 原地更新
      item = { kind: 'subagent', id: key, status: 'running', atMs: Date.now() }
      this.items.push(item)
    }
    this.applySubagentPatch(item, patch)
    this.scheduleEmit()
  }

  // 子 agent 结束（异步后台运行时由调用方显式传入 running）
  subagentEnd(id: string, patch: SubagentTracePatch): void {
    if (this.finished) return
    const key = id.trim() || 'subagent'
    let item = this.findSubagent(key)
    if (!item) {
      item = { kind: 'subagent', id: key, status: 'running', atMs: Date.now() }
      this.items.push(item)
    }
    this.applySubagentPatch(item, {
      ...patch,
      status: patch.status ?? (patch.error ? 'error' : 'success'),
    })
    this.emit()
  }

  // 网页来源（按 URL 去重，多次搜索命中同一来源只记一条）
  source(title: string | undefined, url: string): void {
    if (this.finished) return
    const cleanUrl = url.trim()
    if (!cleanUrl) return
    if (this.items.some((item) => item.kind === 'source' && item.url === cleanUrl)) return
    const item: Extract<TraceItem, { kind: 'source' }> = {
      kind: 'source',
      url: cleanUrl,
      atMs: Date.now(),
    }
    const cleanTitle = clipOptional(title)
    if (cleanTitle !== undefined) item.title = cleanTitle
    this.items.push(item)
    this.emit()
  }

  // 是否已记录过指定标题的错误项（同一轮只保留一条同名错误，避免与 message_end 的早期记录重复）
  hasError(message: string): boolean {
    return this.items.some((item) => item.kind === 'error' && item.message === message)
  }

  // 错误项（相邻重复的错误只记一条）
  error(message: string, detail?: string): void {
    if (this.finished) return
    const cleanMessage = clipOptional(message) ?? '执行出错'
    const cleanDetail = clipOptional(detail)
    const last = this.items[this.items.length - 1]
    if (
      last &&
      last.kind === 'error' &&
      last.message === cleanMessage &&
      last.detail === cleanDetail
    ) {
      return
    }
    const item: Extract<TraceItem, { kind: 'error' }> = {
      kind: 'error',
      message: cleanMessage,
      atMs: Date.now(),
    }
    if (cleanDetail !== undefined) item.detail = cleanDetail
    this.items.push(item)
    this.emit()
  }

  // 浅拷贝各条目即可保留 atMs，仅子 agent 内部工具需单独深拷贝
  snapshot(): TraceSnapshot {
    return {
      items: this.items.map((item) => {
        if (item.kind === 'subagent' && item.tools) {
          return { ...item, tools: item.tools.map((tool) => ({ ...tool })) }
        }
        return { ...item }
      }),
      duration_ms: Date.now() - this.startedAt,
    }
  }

  // 结束本轮：补发一次 running=false 的最终快照，返回可落库的快照（重复调用只返回不再推送）
  finish(): TraceSnapshot {
    if (this.finished) return this.snapshot()
    this.finished = true
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
    const snap = this.snapshot()
    this.onEmit(snap, false)
    return snap
  }

  private findTool(id: string): ToolTraceItem | undefined {
    for (let index = this.items.length - 1; index >= 0; index--) {
      const item = this.items[index]
      if (item.kind === 'tool' && item.id === id) return item
    }
    return undefined
  }

  private findSubagent(id: string): SubagentTraceItem | undefined {
    for (let index = this.items.length - 1; index >= 0; index--) {
      const item = this.items[index]
      if (item.kind === 'subagent' && item.id === id) return item
    }
    return undefined
  }

  private applySubagentPatch(item: SubagentTraceItem, patch: SubagentTracePatch): void {
    const agent = clipOptional(patch.agent)
    if (agent !== undefined) item.agent = agent
    const task = clipOptional(patch.task)
    if (task !== undefined) item.task = task
    const model = clipOptional(patch.model)
    if (model !== undefined) item.model = model
    const runId = clipOptional(patch.runId)
    if (runId !== undefined) item.runId = runId
    if (patch.status !== undefined) item.status = patch.status
    const durationMs = safeDuration(patch.durationMs)
    if (durationMs !== undefined) item.durationMs = durationMs
    if (patch.tools !== undefined) {
      item.tools = patch.tools.map((tool) => {
        const output = clipOptional(tool.output)
        return output === undefined
          ? { name: tool.name, status: tool.status }
          : { name: tool.name, status: tool.status, output }
      })
    }
    const output = clipOptional(patch.output)
    if (output !== undefined) item.output = output
    const error = clipOptional(patch.error)
    if (error !== undefined) item.error = error
  }

  // 分段落库后清空时间线，下一段回复从新的时间线开始记录
  reset(): void {
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
    this.items = []
    this.startedAt = Date.now()
    this.finished = false
  }

  private emit(): void {
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
    this.onEmit(this.snapshot(), true)
  }

  private scheduleEmit(delay = 120): void {
    if (this.timer) return
    this.timer = setTimeout(() => {
      this.timer = null
      if (!this.finished) this.onEmit(this.snapshot(), true)
    }, delay)
  }
}