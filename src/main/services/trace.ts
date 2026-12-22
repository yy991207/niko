import type { TraceItem } from '@shared/schemas/agent.schema'

// AI 回复的“思考过程”记录器：收集步骤、技能调用与模型思考内容，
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

  // 技能调用（name 为 Pi 技能目录名，label 为中文说明）；连续重复调用只记一次
  skill(name: string, label: string): void {
    if (this.finished) return
    const last = this.items[this.items.length - 1]
    if (last && last.kind === 'skill' && last.name === name) return
    this.items.push({ kind: 'skill', name, label })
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
      items: this.items.map((item) => ({ ...item })),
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