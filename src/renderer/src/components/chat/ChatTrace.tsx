import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react'
import {
  AlertTriangle,
  Bot,
  Brain,
  CheckCircle2,
  CircleSlash,
  ExternalLink,
  Globe,
  ListChecks,
  Loader2,
  XCircle,
} from 'lucide-react'
import { INTERRUPTED_TRACE_MESSAGE, type TraceItem } from '@shared/schemas/agent.schema'
import { cn } from '@renderer/lib/utils'
import { CHAT_FOLLOW_PAUSE_EVENT } from './ChatAutoScroll'
import {
  readTraceOpen,
  readTraceRowOpen,
  readTraceRowOpenState,
  writeTraceOpen,
  writeTraceRowOpen,
} from '@renderer/utils/chatTraceOpenState'
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from '../ui/trace'

interface ChatTraceProps {
  items: TraceItem[]
  durationMs?: number
  // 进行中：标题固定显示“正在处理...”，结束后按是否出现错误项显示“处理失败/处理完毕”
  running?: boolean
  // 展开态持久化 key：落库消息用 messageId，实时面板用会话内轮次 key
  traceKey?: string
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

type ToolTraceItem = Extract<TraceItem, { kind: 'tool' }>
type SubagentTraceItem = Extract<TraceItem, { kind: 'subagent' }>
type SourceTraceItem = Extract<TraceItem, { kind: 'source' }>
type ErrorTraceItem = Extract<TraceItem, { kind: 'error' }>

function lineStatus(status: ToolTraceItem['status']): 'running' | 'error' | undefined {
  if (status === 'running') return 'running'
  if (status === 'error') return 'error'
  return undefined
}

function statusLabel(status: ToolTraceItem['status']): string {
  if (status === 'running') return '运行中'
  if (status === 'error') return '失败'
  return '已完成'
}

// 展开/收起后逐帧锚定标题的时长：需覆盖 collapsible 展开 220ms / 收起 180ms 动画，避免动画未结束就停止锚定
const PIN_DURATION_MS = 260

const detailPreClass =
  'whitespace-pre-wrap break-words rounded-md border border-border bg-muted/40 p-2 font-mono text-[11px] leading-relaxed text-foreground/80'

function DetailBlock({
  label,
  tone = 'default',
  children,
}: {
  label: string
  tone?: 'default' | 'error'
  children: ReactNode
}): ReactElement {
  return (
    <div className="space-y-1">
      <div
        className={cn(
          'text-[11px] font-medium',
          tone === 'error' ? 'text-destructive' : 'text-foreground/70'
        )}
      >
        {label}
      </div>
      {children}
    </div>
  )
}

// 普通工具调用：折叠行按状态展示图标，展开显示参数与输出/错误；展开态按稳定行 key 持久化
function ToolRow({
  item,
  traceKey,
  rowKey,
}: {
  item: ToolTraceItem
  traceKey?: string
  rowKey: string
}): ReactElement {
  const [open, setOpen] = useState(() => (traceKey ? readTraceRowOpen(traceKey, rowKey) : false))
  const running = item.status === 'running'
  const failed = item.status === 'error'
  const title = failed
    ? `调用工具 ${item.name} 失败`
    : running
      ? `正在调用 ${item.name}`
      : `调用工具 ${item.name}`
  const hasDetail = !!(item.args || item.output || item.error)
  return (
    <TraceCollapsible
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (traceKey) writeTraceRowOpen(traceKey, rowKey, next)
      }}
    >
      <TraceCollapsibleTrigger>
        <TraceLine status={lineStatus(item.status)}>
          <TraceIcon>
            {running ? <Loader2 className="animate-spin" /> : failed ? <XCircle /> : <CheckCircle2 />}
          </TraceIcon>
          <TraceTitle>{title}</TraceTitle>
          {item.durationMs !== undefined && (
            <TraceDescription>{formatDuration(item.durationMs)}</TraceDescription>
          )}
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent scrollable={false}>
        <div className="space-y-2">
          {item.args && (
            <DetailBlock label="参数">
              <pre className={detailPreClass}>{item.args}</pre>
            </DetailBlock>
          )}
          {item.error && (
            <DetailBlock label="错误" tone="error">
              <pre
                className={cn(
                  detailPreClass,
                  'border-destructive/30 bg-destructive/5 text-destructive'
                )}
              >
                {item.error}
              </pre>
            </DetailBlock>
          )}
          {item.output && (
            <DetailBlock label="输出">
              <pre className={detailPreClass}>{item.output}</pre>
            </DetailBlock>
          )}
          {!hasDetail && (
            <div className="text-[11px] text-muted-foreground/70">
              {running ? '执行中，暂无输出' : '暂无详情'}
            </div>
          )}
        </div>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  )
}

// 子 agent：展开显示任务、模型、状态、内部工具调用与最终结果/错误；展开态按稳定行 key 持久化
function SubagentRow({
  item,
  traceKey,
  rowKey,
}: {
  item: SubagentTraceItem
  traceKey?: string
  rowKey: string
}): ReactElement {
  const [open, setOpen] = useState(() => (traceKey ? readTraceRowOpen(traceKey, rowKey) : false))
  const running = item.status === 'running'
  const failed = item.status === 'error'
  const label = item.agent || '子 agent'
  const title = failed ? `运行 ${label} 失败` : running ? `运行 ${label}` : `已运行 ${label}`
  return (
    <TraceCollapsible
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (traceKey) writeTraceRowOpen(traceKey, rowKey, next)
      }}
    >
      <TraceCollapsibleTrigger>
        <TraceLine status={lineStatus(item.status)}>
          <TraceIcon>
            {running ? <Loader2 className="animate-spin" /> : failed ? <XCircle /> : <Bot />}
          </TraceIcon>
          <TraceTitle>{title}</TraceTitle>
          {item.durationMs !== undefined && (
            <TraceDescription>{formatDuration(item.durationMs)}</TraceDescription>
          )}
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent scrollable={false}>
        <div className="space-y-2">
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-[11px] leading-5">
            {item.task && (
              <>
                <dt className="text-muted-foreground/70">任务</dt>
                <dd className="min-w-0 whitespace-pre-wrap break-words text-foreground/80">
                  {item.task}
                </dd>
              </>
            )}
            {item.model && (
              <>
                <dt className="text-muted-foreground/70">模型</dt>
                <dd className="min-w-0 break-words text-foreground/80">{item.model}</dd>
              </>
            )}
            <dt className="text-muted-foreground/70">状态</dt>
            <dd className={cn('min-w-0', failed && 'text-destructive')}>
              {statusLabel(item.status)}
            </dd>
            {item.runId && (
              <>
                <dt className="text-muted-foreground/70">运行 ID</dt>
                <dd className="min-w-0 break-all font-mono text-[11px] text-foreground/70">
                  {item.runId}
                </dd>
              </>
            )}
          </dl>
          {item.tools && item.tools.length > 0 && (
            <DetailBlock label="内部工具">
              <div className="space-y-1">
                {item.tools.map((tool, index) => (
                  <div key={`${tool.name}-${index}`} className="space-y-1">
                    <div className="flex items-start gap-1.5 text-[11px] leading-5">
                      {tool.status === 'running' ? (
                        <Loader2 className="mt-0.5 h-3 w-3 shrink-0 animate-spin" />
                      ) : tool.status === 'error' ? (
                        <XCircle className="mt-0.5 h-3 w-3 shrink-0 text-destructive" />
                      ) : (
                        <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0" />
                      )}
                      <span className="min-w-0 flex-1 break-words text-foreground/80">
                        {tool.name}
                      </span>
                      <span className="shrink-0 text-muted-foreground/70">
                        {statusLabel(tool.status)}
                      </span>
                    </div>
                    {tool.output && (
                      <pre className={cn(detailPreClass, 'ml-4')}>{tool.output}</pre>
                    )}
                  </div>
                ))}
              </div>
            </DetailBlock>
          )}
          {item.error && (
            <DetailBlock label="错误" tone="error">
              <pre
                className={cn(
                  detailPreClass,
                  'border-destructive/30 bg-destructive/5 text-destructive'
                )}
              >
                {item.error}
              </pre>
            </DetailBlock>
          )}
          {item.output && (
            <DetailBlock label="最终结果">
              <pre className={detailPreClass}>{item.output}</pre>
            </DetailBlock>
          )}
        </div>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  )
}

// 来源列表：同轮多个 source 项合并为一行，展开后可点击跳转；展开态按稳定行 key 持久化
function SourcesRow({
  items,
  traceKey,
  rowKey,
}: {
  items: SourceTraceItem[]
  traceKey?: string
  rowKey: string
}): ReactElement {
  const [open, setOpen] = useState(() => (traceKey ? readTraceRowOpen(traceKey, rowKey) : false))
  return (
    <TraceCollapsible
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (traceKey) writeTraceRowOpen(traceKey, rowKey, next)
      }}
    >
      <TraceCollapsibleTrigger>
        <TraceLine>
          <TraceIcon>
            <Globe />
          </TraceIcon>
          <TraceTitle>使用了 {items.length} 个来源</TraceTitle>
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent scrollable={false}>
        <ul className="space-y-1.5">
          {items.map((source, index) => (
            <li key={`${source.url}-${index}`} className="flex items-start gap-1.5">
              <ExternalLink className="mt-0.5 h-3 w-3 shrink-0" />
              <a
                href={source.url}
                target="_blank"
                rel="noreferrer"
                className="min-w-0 break-all text-foreground/80 underline decoration-border underline-offset-2 transition-colors hover:text-foreground"
              >
                {source.title || source.url}
              </a>
            </li>
          ))}
        </ul>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  )
}

// 错误项：失败行，展开显示完整错误详情；默认展开（错误详情直接在思考过程里可见），展开态按稳定行 key 持久化
function ErrorRow({
  item,
  traceKey,
  rowKey,
}: {
  item: ErrorTraceItem
  traceKey?: string
  rowKey: string
}): ReactElement {
  const [open, setOpen] = useState(() =>
    traceKey ? (readTraceRowOpenState(traceKey, rowKey) ?? true) : true
  )
  return (
    <TraceCollapsible
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (traceKey) writeTraceRowOpen(traceKey, rowKey, next)
      }}
    >
      <TraceCollapsibleTrigger>
        <TraceLine status="error">
          <TraceIcon>
            <AlertTriangle />
          </TraceIcon>
          <TraceTitle>{item.message}</TraceTitle>
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent scrollable={false}>
        {/* 错误详情不加外框：与思考过程其余内容保持一致的纯文本展示 */}
        <pre className="whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed text-destructive">
          {item.detail || item.message}
        </pre>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  )
}

// 最近一条带进度的条目（进度项优先取最新的），用于折叠状态下的进度条
function findActiveProgress(items: TraceItem[]): ActiveProgress | null {
  for (let index = items.length - 1; index >= 0; index--) {
    const item = items[index]
    if (item.kind === 'progress') {
      return { index, label: item.text, current: item.current, total: item.total }
    }
  }
  return null
}

// AI 回复的思考过程（AI Elements Reasoning/Trace 模式）：默认收起，点击标题展开步骤与思考内容
export default function ChatTrace({
  items,
  durationMs = 0,
  running = false,
  traceKey,
  className,
}: ChatTraceProps): ReactElement | null {
  // 实时面板（running）无用户偏好时默认展开，便于直接看到执行进度；历史面板含错误项时也默认展开，
  // 使模型调用失败等错误详情无需点击即可看到；其余历史面板默认收起
  const defaultOpen = running || items.some((item) => item.kind === 'error')
  const [open, setOpen] = useState(() =>
    traceKey ? (readTraceOpen(traceKey) ?? defaultOpen) : defaultOpen
  )
  // traceKey 就绪前用户已手动展开/收起：记录意图，等 key 到来后落盘并沿用
  const pendingOpenRef = useRef<boolean | null>(null)
  // 会话内切换不同思考过程时，同步切换到对应 key 的展开态
  useEffect(() => {
    if (traceKey) {
      const pending = pendingOpenRef.current
      pendingOpenRef.current = null
      const next = pending ?? readTraceOpen(traceKey) ?? defaultOpen
      if (pending !== null) writeTraceOpen(traceKey, pending)
      setOpen(next)
      return
    }
    setOpen(pendingOpenRef.current ?? defaultOpen)
  }, [traceKey, defaultOpen])
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  // 思考过程滚动视口：流式输出时自动跟随到底部
  const viewportRef = useRef<HTMLDivElement | null>(null)
  // 是否跟随到底部；用户手动向上滚动即暂停跟随，滚回底部后自动恢复
  const followRef = useRef(true)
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

  // 展开/收起后持续锚定 PIN_DURATION_MS（覆盖折叠动画时长）：消息列表会在尺寸变化时自动贴底，逐帧 + 滚动事件纠正，避免时序竞态把标题顶走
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
      if (performance.now() - startedAt < PIN_DURATION_MS) {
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
    // 暂停对话区自动贴底：展开/收起动画期间内容高度持续变化，若同时贴底会与下面的标题锚定抢 scrollTop，
    // 出现「先滚走再回到原位」；历史消息（running=false）同样暂停，展开历史思考过程也不应把页面拽到底部
    window.dispatchEvent(new Event(CHAT_FOLLOW_PAUSE_EVENT))
    const trigger = triggerRef.current
    const viewport = trigger?.closest('[data-slot="message-scroller-viewport"]') as HTMLElement | null
    // 仅实时面板需要锚定标题；已结束的历史面板展开/收起不做锚定，避免把对话视口顶到上方
    pinRef.current =
      running && trigger && viewport
        ? { viewport, top: trigger.getBoundingClientRect().top }
        : null
    setOpen(next)
    // 用户显式点开/收起后写入 localStorage，切换会话再回来仍保留展开态；traceKey 未就绪时先暂存
    if (traceKey) writeTraceOpen(traceKey, next)
    else pendingOpenRef.current = next
  }

  useLayoutEffect(() => {
    if (!running || !pinRef.current) {
      stopPin()
      return
    }
    pinTrigger()
    startPin()
  }, [open, running, pinTrigger, startPin, stopPin])

  useEffect(() => stopPin, [stopPin])

  // 展开思考过程或开始新一轮思考时，恢复跟随并滚到底部（已结束的历史记录展开后仍停在顶部）
  useEffect(() => {
    if (!open) return
    followRef.current = true
    const el = viewportRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [open, running])

  // 步骤、思考内容、工具输出或回复完成时的内容变化时，仍在跟随就继续贴底，避免完成后进度条露在顶部
  useEffect(() => {
    if (!open || !followRef.current) return
    const el = viewportRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [open, running, items, durationMs])

  // 用户打断自动跟随：向上滚轮或触摸即暂停，滚回底部后恢复
  useEffect(() => {
    const el = viewportRef.current
    if (!open || !el) return
    const onWheel = (event: WheelEvent): void => {
      if (event.deltaY < 0) followRef.current = false
    }
    const onTouchMove = (): void => {
      followRef.current = false
    }
    const onScroll = (): void => {
      if (el.scrollHeight - el.scrollTop - el.clientHeight <= 24) followRef.current = true
    }
    el.addEventListener('wheel', onWheel, { passive: true })
    el.addEventListener('touchmove', onTouchMove, { passive: true })
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      el.removeEventListener('wheel', onWheel)
      el.removeEventListener('touchmove', onTouchMove)
      el.removeEventListener('scroll', onScroll)
    }
  }, [open])

  // 进行中但快照还没到（items 为空）也渲染标题行，等待期间直接显示思考过程面板
  if (items.length === 0 && !running) return null
  const sourceItems = items.filter((item): item is SourceTraceItem => item.kind === 'source')
  const firstSourceIndex = items.findIndex((item) => item.kind === 'source')
  // 来源合并为一行计入步数；思考内容不算步骤
  const stepCount =
    items.filter((item) => item.kind !== 'thinking' && item.kind !== 'source').length +
    (sourceItems.length > 0 ? 1 : 0)
  // 一级标题跟随当前真实执行项：子 agent > 工具 > 进度 > 思考内容 > 固定文案
  const liveItem = running
    ? [...items].reverse().find((item) =>
        (item.kind === 'subagent' || item.kind === 'tool') && item.status === 'running'
      ) ??
      [...items].reverse().find((item) => item.kind === 'progress') ??
      [...items].reverse().find((item) => item.kind === 'thinking')
    : undefined
  // 标题四态：进行中「正在处理...」；结束后被用户中断「处理被中断」（优先于失败）、有错误项「处理失败」否则「处理完毕」
  const hasError = items.some((item) => item.kind === 'error')
  const interrupted =
    !running &&
    items.some((item) => item.kind === 'error' && item.message === INTERRUPTED_TRACE_MESSAGE)
  const title = running
    ? '正在处理...'
    : interrupted
      ? '处理被中断'
      : hasError
        ? '处理失败'
        : '处理完毕'
  // 一级状态图标同步当前执行项：运行中旋转、失败显示叉号、被中断显示斜杠、完成显示勾选
  const liveStatus = (() => {
    if (!running) return hasError && !interrupted ? ('error' as const) : undefined
    if (liveItem && (liveItem.kind === 'subagent' || liveItem.kind === 'tool')) {
      return liveItem.status === 'error' ? ('error' as const) : ('running' as const)
    }
    return 'running' as const
  })()
  const meta = [
    ...(durationMs > 0 ? [running ? `已用 ${formatDuration(durationMs)}` : `共用时 ${formatDuration(durationMs)}`] : []),
    ...(stepCount > 0 ? [`${stepCount} 步`] : []),
  ].join(' · ')
  const active = running ? findActiveProgress(items) : null

  return (
    <Trace className={className}>
      <TraceCollapsible open={open} onOpenChange={handleOpenChange}>
        <TraceCollapsibleTrigger ref={triggerRef}>
          <TraceLine status={liveStatus}>
            <TraceIcon>
              {liveStatus === 'running' ? (
                <Loader2 className="animate-spin" />
              ) : interrupted ? (
                <CircleSlash />
              ) : liveStatus === 'error' ? (
                <XCircle />
              ) : (
                <CheckCircle2 />
              )}
            </TraceIcon>
            <TraceTitle>{title}</TraceTitle>
            {meta && <TraceDescription>{meta}</TraceDescription>}
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent viewportRef={viewportRef}>
          <div className="space-y-2">
            {items.map((item, index) => {
              if (item.kind === 'source') {
                if (index !== firstSourceIndex) return null
                // 来源合并为一行，按首次出现位置作为稳定行 key
                return <SourcesRow key="sources" items={sourceItems} traceKey={traceKey} rowKey={`source-${firstSourceIndex}`} />
              }
              if (item.kind === 'tool') {
                const rowKey = `tool-${item.id}`
                return <ToolRow key={rowKey} item={item} traceKey={traceKey} rowKey={rowKey} />
              }
              if (item.kind === 'subagent') {
                const rowKey = `subagent-${item.id}`
                return <SubagentRow key={rowKey} item={item} traceKey={traceKey} rowKey={rowKey} />
              }
              if (item.kind === 'error') {
                // 错误项无 id，用消息文本 + 序号标识，避免同类错误行串用展开态
                const rowKey = `error-${index}-${item.message}`
                return <ErrorRow key={rowKey} item={item} traceKey={traceKey} rowKey={rowKey} />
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
                  {/* 整块思考过程由外层 TraceCollapsibleContent 统一限高滚动，这里不再单独套滚动容器 */}
                  <div className="min-w-0 whitespace-pre-wrap break-words leading-5">{item.text}</div>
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
