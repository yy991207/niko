import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactElement } from 'react'
import { BookOpen, Brain, ListChecks, Loader2 } from 'lucide-react'
import type { TraceItem } from '@shared/schemas/agent.schema'
import { cn } from '@renderer/lib/utils'
import { ScrollArea } from '../ui/scroll-area'
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceLine,
  TraceTitle,
} from '../ui/trace'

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
    <div className="h-1 w-full overflow-hidden rounded-full bg-muted">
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
      return {
        index,
        label: `调用技能 ${item.label}`,
        current: item.progress.current,
        total: item.progress.total,
      }
    }
  }
  return null
}

// AI 回复的思考过程（AI Elements Reasoning/Trace 模式）：默认收起，点击标题展开步骤、技能进度与思考内容
export default function ChatTrace({
  items,
  durationMs = 0,
  running = false,
  className,
}: ChatTraceProps): ReactElement | null {
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  // 展开/收起前记录标题相对视口的位置，内容变化后把滚动条补回差值，保证标题固定不动
  const pinRef = useRef<{ viewport: HTMLElement; top: number } | null>(null)
  const pinCleanupRef = useRef<(() => void) | null>(null)

  const pinTrigger = useCallback((): void => {
    const pin = pinRef.current
    const trigger = triggerRef.current
    if (!pin || !trigger) return
    const delta = trigger.getBoundingClientRect().top - pin.top
    if (Math.abs(delta) > 0.5) pin.viewport.scrollTop += delta
  }, [])

  const stopPin = useCallback((): void => {
    pinCleanupRef.current?.()
    pinCleanupRef.current = null
  }, [])

  // 展开/收起后持续锚定一段时间：消息列表会在尺寸变化时自动贴底，逐帧 + 滚动事件纠正，避免时序竞态把标题顶走
  const startPin = useCallback((): void => {
    stopPin()
    const pin = pinRef.current
    if (!pin) return
    const startedAt = performance.now()
    const onScroll = (): void => {
      pinTrigger()
    }
    // 用户主动滚轮/触控滚动时立即停止锚定，不干扰正常浏览
    const onUserScroll = (): void => {
      pinRef.current = null
      stopPin()
    }
    pin.viewport.addEventListener('scroll', onScroll, { passive: true })
    pin.viewport.addEventListener('wheel', onUserScroll, { passive: true, once: true })
    pin.viewport.addEventListener('touchmove', onUserScroll, { passive: true, once: true })
    let frame = 0
    const step = (): void => {
      pinTrigger()
      if (performance.now() - startedAt < 600) {
        frame = requestAnimationFrame(step)
        return
      }
      pin.viewport.removeEventListener('scroll', onScroll)
      pin.viewport.removeEventListener('wheel', onUserScroll)
      pin.viewport.removeEventListener('touchmove', onUserScroll)
      pinRef.current = null
      pinCleanupRef.current = null
    }
    frame = requestAnimationFrame(step)
    pinCleanupRef.current = () => {
      cancelAnimationFrame(frame)
      pin.viewport.removeEventListener('scroll', onScroll)
      pin.viewport.removeEventListener('wheel', onUserScroll)
      pin.viewport.removeEventListener('touchmove', onUserScroll)
    }
  }, [pinTrigger, stopPin])

  const handleOpenChange = (next: boolean): void => {
    const trigger = triggerRef.current
    const viewport = trigger?.closest('[data-slot="message-scroller-viewport"]') as HTMLElement | null
    pinRef.current =
      trigger && viewport ? { viewport, top: trigger.getBoundingClientRect().top } : null
    setOpen(next)
  }

  useLayoutEffect(() => {
    if (!pinRef.current) return
    pinTrigger()
    startPin()
  }, [open, pinTrigger, startPin])

  useEffect(() => stopPin, [stopPin])

  if (items.length === 0) return null
  const stepCount = items.filter((item) => item.kind !== 'thinking').length
  const title = running ? '正在思考…' : '思考过程'
  const meta = [
    ...(running ? [] : [`共用时 ${formatDuration(durationMs)}`]),
    ...(stepCount > 0 ? [`${stepCount} 步`] : []),
  ].join(' · ')
  const active = running ? findActiveProgress(items) : null

  return (
    <Trace className={className}>
      <TraceCollapsible open={open} onOpenChange={handleOpenChange}>
        <TraceCollapsibleTrigger ref={triggerRef}>
          <TraceLine status={running ? 'running' : undefined}>
            <TraceTitle>{title}</TraceTitle>
            {meta && <TraceDescription>{meta}</TraceDescription>}
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent>
          <div className="space-y-2">
            {items.map((item, index) => {
              if (item.kind === 'skill') {
                return (
                  <div key={index} className="flex items-start gap-1.5">
                    <BookOpen className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <div className="min-w-0 flex-1 space-y-1">
                      <span className="block min-w-0 leading-5">
                        调用技能{' '}
                        <span className="font-medium text-foreground">{item.label}</span>
                        <span className="text-muted-foreground/70">（{item.name}）</span>
                      </span>
                      {item.progress && item.progress.total > 0 && (
                        <div className="flex items-center gap-1.5">
                          <ProgressBar
                            current={item.progress.current}
                            total={item.progress.total}
                          />
                          <span className="shrink-0 text-[11px] leading-4 tabular-nums">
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
                    <ListChecks className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span className="min-w-0 leading-5 text-foreground/80">{item.text}</span>
                  </div>
                )
              }
              if (item.kind === 'progress') {
                const pct = percentOf(item.current, item.total)
                const inProgress = running && pct < 100
                return (
                  <div key={index} className="flex items-start gap-1.5">
                    <Loader2
                      className={cn('mt-0.5 h-3.5 w-3.5 shrink-0', inProgress && 'animate-spin')}
                    />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-start gap-2 leading-5">
                        <span className="min-w-0 flex-1 text-foreground/80">{item.text}</span>
                        <span className="shrink-0 tabular-nums text-[11px] leading-5">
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
                  <Brain className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  {/* 视口需要自身限高才能形成滚动容器，只给 Root 限高时视口会被内容撑开 */}
                  <ScrollArea
                    className="min-w-0 max-h-48"
                    viewportClassName="max-h-48 whitespace-pre-wrap break-words leading-5"
                  >
                    {item.text}
                  </ScrollArea>
                </div>
              )
            })}
          </div>
        </TraceCollapsibleContent>
      </TraceCollapsible>
      {/* 进行中的执行进度：折叠状态下也直接可见（如产物生成 3/8 张卡片、预生成讲解音频 5/12） */}
      {active && (
        <div className="mt-1 space-y-1" data-testid="chat-trace-progress">
          <div className="flex items-center gap-2 text-[11px] leading-4">
            <span className="min-w-0 flex-1 truncate text-foreground/80">{active.label}</span>
            <span className="shrink-0 tabular-nums text-muted-foreground">
              {active.current}/{active.total}
              {active.total > 0 && ` · ${percentOf(active.current, active.total)}%`}
            </span>
          </div>
          <ProgressBar current={active.current} total={active.total} />
        </div>
      )}
    </Trace>
  )
}
