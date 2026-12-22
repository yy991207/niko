import { useState, type ReactElement } from 'react'
import { BookOpen, Brain, ChevronDown, ListChecks, Loader2 } from 'lucide-react'
import type { TraceItem } from '@shared/schemas/agent.schema'
import { cn } from '@renderer/lib/utils'

interface ChatTraceProps {
  items: TraceItem[]
  durationMs?: number
  // 进行中：标题显示“正在思考…”，结束后显示总用时
  running?: boolean
  className?: string
}

function formatDuration(ms: number): string {
  const total = Math.max(0, Math.round(ms))
  if (total < 60_000) {
    const seconds = total / 1000
    return `${seconds < 10 ? seconds.toFixed(1) : Math.round(seconds)} 秒`
  }
  const minutes = Math.floor(total / 60_000)
  const seconds = Math.round((total % 60_000) / 1000)
  return seconds > 0 ? `${minutes} 分 ${seconds} 秒` : `${minutes} 分钟`
}

function percentOf(current: number, total: number): number {
  if (total <= 0) return 0
  return Math.max(0, Math.min(100, Math.round((current / total) * 100)))
}

function ProgressBar({ current, total }: { current: number; total: number }): ReactElement {
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
      <div
        className="h-full rounded-full bg-primary transition-[width] duration-300 ease-out"
        style={{ width: `${percentOf(current, total)}%` }}
      />
    </div>
  )
}

interface ActiveProgress {
  index: number
  label: string
  current: number
  total: number
}

// 最近一条带进度的条目（进度项优先取最新的，技能进度折成“调用技能 xxx”），用于折叠状态下的进度条
function findActiveProgress(items: TraceItem[]): ActiveProgress | null {
  for (let index = items.length - 1; index >= 0; index--) {
    const item = items[index]
    if (item.kind === 'progress') {
      return { index, label: item.text, current: item.current, total: item.total }
    }
    if (item.kind === 'skill' && item.progress) {
      return { index, label: `调用技能 ${item.label}`, current: item.progress.current, total: item.progress.total }
    }
  }
  return null
}

// AI 回复的“思考过程”折叠面板：步骤 / 调用的技能（含执行进度）/ 进度条 / 模型思考内容，默认收起，点击标题展开
export default function ChatTrace({
  items,
  durationMs = 0,
  running = false,
  className,
}: ChatTraceProps): ReactElement | null {
  const [open, setOpen] = useState(false)
  if (items.length === 0) return null
  const stepCount = items.filter((item) => item.kind !== 'thinking').length
  const title = running ? '正在思考…' : '思考过程'
  const meta = [
    ...(running ? [] : [`共用时 ${formatDuration(durationMs)}`]),
    ...(stepCount > 0 ? [`${stepCount} 步`] : []),
  ].join(' · ')
  const active = running ? findActiveProgress(items) : null

  return (
    <div
      className={cn(
        'w-full rounded-xl border border-border/70 bg-card/70 px-3 py-2 text-xs text-muted-foreground shadow-[0_1px_2px_hsl(var(--foreground)/0.03)]',
        className
      )}
    >
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="flex w-full items-center gap-1.5 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
      >
        <Brain className={cn('h-3.5 w-3.5 shrink-0 text-primary/80', running && 'animate-pulse')} />
        <span className="font-medium text-foreground/80">{title}</span>
        {meta && <span className="text-muted-foreground/80">· {meta}</span>}
        <ChevronDown
          className={cn(
            'ml-auto h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform duration-150',
            open && 'rotate-180'
          )}
        />
      </button>
      {/* 进行中的执行进度：折叠状态下也直接可见（如产物生成 3/8 张卡片、预生成讲解音频 5/12） */}
      {active && (
        <div className="mt-1.5 space-y-1" data-testid="chat-trace-progress">
          <div className="flex items-center gap-2 text-[11px] leading-4">
            <span className="min-w-0 flex-1 truncate text-foreground/70">{active.label}</span>
            <span className="shrink-0 tabular-nums text-muted-foreground">
              {active.current}/{active.total}
              {active.total > 0 && ` · ${percentOf(active.current, active.total)}%`}
            </span>
          </div>
          <ProgressBar current={active.current} total={active.total} />
        </div>
      )}
      {open && (
        <div className="mt-2 space-y-2 border-t border-dashed border-border/70 pt-2">
          {items.map((item, index) => {
            if (item.kind === 'skill') {
              return (
                <div key={index} className="flex items-start gap-1.5">
                  <BookOpen className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary/80" />
                  <div className="min-w-0 flex-1 space-y-1">
                    <span className="block min-w-0 leading-5">
                      调用技能{' '}
                      <span className="font-medium text-foreground/80">{item.label}</span>
                      <span className="text-muted-foreground/70">（{item.name}）</span>
                    </span>
                    {item.progress && item.progress.total > 0 && (
                      <div className="flex items-center gap-1.5">
                        <ProgressBar current={item.progress.current} total={item.progress.total} />
                        <span className="shrink-0 tabular-nums text-[11px] leading-4 text-muted-foreground">
                          {item.progress.current}/{item.progress.total}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              )
            }
            if (item.kind === 'step') {
              return (
                <div key={index} className="flex items-start gap-1.5">
                  <ListChecks className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground/80" />
                  <span className="min-w-0 leading-5 text-foreground/75">{item.text}</span>
                </div>
              )
            }
            if (item.kind === 'progress') {
              const pct = percentOf(item.current, item.total)
              const inProgress = running && pct < 100
              return (
                <div key={index} className="flex items-start gap-1.5">
                  <Loader2
                    className={cn(
                      'mt-0.5 h-3.5 w-3.5 shrink-0 text-primary/80',
                      inProgress && 'animate-spin'
                    )}
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-start gap-2 leading-5">
                      <span className="min-w-0 flex-1 text-foreground/80">{item.text}</span>
                      <span className="shrink-0 tabular-nums text-[11px] leading-5 text-muted-foreground">
                        {item.current}/{item.total}
                        {item.total > 0 && ` · ${pct}%`}
                      </span>
                    </div>
                    <ProgressBar current={item.current} total={item.total} />
                  </div>
                </div>
              )
            }
            return (
              <div key={index} className="flex items-start gap-1.5">
                <Brain className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground/70" />
                <div className="max-h-48 min-w-0 overflow-y-auto whitespace-pre-wrap break-words leading-5 text-muted-foreground/90">
                  {item.text}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}