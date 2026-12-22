import type { TraceItem } from '@shared/schemas/agent.schema'

// AI 回复的“思考过程”记录器：收集步骤、技能调用、执行进度与模型思考内容，
// 变化时节流把快照推给页面（chat:trace），结束时给出可落库的快照。

export interface TraceSnapshot {
  items: TraceItem[]
  duration_ms: number
}

// Pi 技能目录名 -> 页面展示的中文名称
export const SKILL_LABELS: Record<string, string> = {
  'diagnostic-assessment': '开课学情摸底',
  'textbook-tutor-and-quiz': '同步教辅内容生成',
  'quiz-authoring': '统一出题规范',
}

export class TraceRecorder {
  private items: TraceItem[] = []
  private startedAt = Date.now()
  private timer: ReturnType<typeof setTimeout> | null = null
  private finished = false

  constructor(private readonly onEmit: (snapshot: TraceSnapshot, running: boolean) => void) {}

  // 普通步骤（如“判断你的问题类型”）
  step(text: string): void {
    const value = text.trim()
    if (this.finished || !value) return
    const last = this.items[this.items.length - 1]
    if (last && last.kind === 'step' && last.text === value) return
    this.items.push({ kind: 'step', text: value })
    this.emit()
  }

  // 技能调用（name 为 Pi 技能目录名，label 为中文说明）；同一轮内同名技能只记一条
  skill(name: string, label: string): void {
    if (this.finished) return
    const existing = this.items.find((item) => item.kind === 'skill' && item.name === name)
    if (existing) return
    this.items.push({ kind: 'skill', name, label })
    this.emit()
  }

  // 更新某技能的执行进度（如生成课程产物时已产出卡片 / 目录卡片总数）
  skillProgress(name: string, current: number, total: number): void {
    if (this.finished) return
    for (let index = this.items.length - 1; index >= 0; index--) {
      const item = this.items[index]
      if (item.kind !== 'skill' || item.name !== name) continue
      if (item.progress && item.progress.current === current && item.progress.total === total) return
      item.progress = { current, total }
      this.emit()
      return
    }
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
    this.items.push({ kind: 'progress', text: value, current: safeCurrent, total: safeTotal })
    this.emit()
  }

  // 模型思考内容增量：合并进同一段思考文本，节流推送（避免逐字刷屏）
  thinking(delta: string): void {
    if (this.finished || !delta) return
    const last = this.items[this.items.length - 1]
    if (last && last.kind === 'thinking') {
      last.text += delta
    } else {
      this.items.push({ kind: 'thinking', text: delta })
    }
    this.scheduleEmit()
  }

  snapshot(): TraceSnapshot {
    return {
      items: this.items.map((item) =>
        item.kind === 'skill' && item.progress
          ? { ...item, progress: { ...item.progress } }
          : { ...item }
      ),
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

  private emit(): void {
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
    this.onEmit(this.snapshot(), true)
  }

  private scheduleEmit(): void {
    if (this.timer) return
    this.timer = setTimeout(() => {
      this.timer = null
      if (!this.finished) this.onEmit(this.snapshot(), true)
    }, 120)
  }
}

// 记录本次模型调用注入的技能（与 client.ts 的 skills 参数对应）
export function emitSkills(trace: TraceRecorder | undefined, skills: string[]): void {
  for (const name of skills) {
    trace?.skill(name, SKILL_LABELS[name] ?? name)
  }
}