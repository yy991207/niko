import { Fragment, useEffect, useState, type ReactElement } from 'react'
import Markdown from '../Markdown'
import A2uiBlock from '../a2ui/A2uiBlock'
import ChatTrace from './ChatTrace'
import { splitA2uiSegments, type A2uiActionPayload } from '@renderer/utils/a2ui'
import type { ChatTimelineItem, TraceItem } from '@shared/schemas/agent.schema'

interface ChatTimelineProps {
  // 正文文本段与思考/工具日志按发生顺序交错的时间线
  items: ChatTimelineItem[]
  // 本轮耗时（毫秒）
  durationMs?: number
  // 是否仍在生成中，用于实时面板的进行中样式
  running?: boolean
  // 展开态持久化 key（实时面板用 liveTraceKey，落库消息用消息 id）
  traceKey?: string
  onA2uiAction?: (action: A2uiActionPayload) => void
}

type TextBlock = { type: 'text'; text: string; atMs?: number }
// durationMs / running 在渲染时按块填充，groupTimeline 先产出无计时字段的 trace 块
type TraceBlock = {
  type: 'trace'
  items: TraceItem[]
  durationMs: number | undefined
  running: boolean
}
type TimelineBlock = TextBlock | TraceBlock
type GroupedBlock = TextBlock | { type: 'trace'; items: TraceItem[] }

// 把相邻的思考/工具项合并成一个折叠面板块，文本段独立展示
function groupTimeline(items: ChatTimelineItem[]): GroupedBlock[] {
  const blocks: GroupedBlock[] = []
  for (const item of items) {
    if (item.kind === 'text') {
      blocks.push({ type: 'text', text: item.text, atMs: item.atMs })
      continue
    }
    const last = blocks[blocks.length - 1]
    if (last && last.type === 'trace') {
      last.items.push(item)
    } else {
      blocks.push({ type: 'trace', items: [item] })
    }
  }
  return blocks
}

// 按块首尾条目时间戳计算每个思考/工具块自己的耗时；缺 atMs 的旧数据交由调用方回退
function resolveTraceDurationMs(
  blocks: GroupedBlock[],
  index: number,
  running: boolean,
  nowMs: number
): number | undefined {
  const block = blocks[index]
  if (block.type !== 'trace') return undefined
  const timestamps = block.items
    .map((item) => item.atMs)
    .filter((atMs): atMs is number => typeof atMs === 'number')
  if (timestamps.length === 0) return undefined
  const startMs = timestamps[0]
  const next = blocks[index + 1]
  // 后接正文段时，以正文开始作为本块结束时间（思考结束、正文开始）
  const endMs =
    next?.type === 'text' && typeof next.atMs === 'number'
      ? next.atMs
      : timestamps[timestamps.length - 1]
  return Math.max(0, (running ? nowMs : endMs) - startMs)
}

// 单段正文：按 a2ui 围栏拆分，普通文本走 markdown，A2UI 块走原生组件
function TimelineText({
  text,
  onA2uiAction,
}: {
  text: string
  onA2uiAction?: (action: A2uiActionPayload) => void
}): ReactElement | null {
  if (!text.trim()) return null
  return (
    <div className="min-w-0 text-sm leading-relaxed text-foreground">
      {splitA2uiSegments(text).map((segment, index) =>
        segment.type === 'a2ui' ? (
          <A2uiBlock
            key={index}
            code={segment.content}
            closed={segment.closed}
            onAction={onA2uiAction}
          />
        ) : (
          <Markdown
            key={index}
            text={segment.content}
            className="[&_p:first-child]:mt-0 [&_p:last-child]:mb-0"
          />
        )
      )}
    </div>
  )
}

// 助手回复时间线：正文段与思考/工具日志按实际发生顺序交错渲染
export default function ChatTimeline({
  items,
  durationMs = 0,
  running = false,
  traceKey,
  onA2uiAction,
}: ChatTimelineProps): ReactElement | null {
  const blocks = groupTimeline(items)
  // 只有最后一个思考/工具块承担进行中状态，避免历史块被显示成正在执行
  let lastTraceIndex = -1
  blocks.forEach((block, index) => {
    if (block.type === 'trace') lastTraceIndex = index
  })
  const lastBlock = blocks[lastTraceIndex]
  const liveBlockHasAtMs =
    lastBlock?.type === 'trace' && lastBlock.items.some((item) => typeof item.atMs === 'number')
  const hasLiveClock = running && liveBlockHasAtMs
  // 进行中块按自身 atMs 实时走秒，用轻量 interval 推动重渲染；随进行中结束或卸载清理
  const [clockMs, setClockMs] = useState<number | null>(null)
  useEffect(() => {
    if (!hasLiveClock) return
    setClockMs(Date.now())
    const timer = window.setInterval(() => setClockMs(Date.now()), 200)
    return () => window.clearInterval(timer)
  }, [hasLiveClock])
  // 进行中块优先用自身 atMs 与当前时刻计算；首次渲染尚无 tick 时也直接取 Date.now()
  const nowMs = clockMs ?? (hasLiveClock ? Date.now() : durationMs)
  if (blocks.length === 0) {
    // 进行中但快照未到也展示思考面板占位
    if (!running) return null
    return (
      <ChatTrace
        items={[]}
        durationMs={durationMs}
        running
        traceKey={traceKey}
        className="mb-1"
      />
    )
  }
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {blocks.map((block, index) => {
        if (block.type === 'text') {
          return (
            <Fragment key={`text-${index}`}>
              <TimelineText text={block.text} onA2uiAction={onA2uiAction} />
            </Fragment>
          )
        }
        const blockRunning = running && index === lastTraceIndex
        // 旧数据缺 atMs 时回退到传入的整轮耗时
        const blockDurationMs =
          resolveTraceDurationMs(blocks, index, blockRunning, nowMs) ?? durationMs
        return (
          <ChatTrace
            key={`trace-${index}`}
            items={block.items}
            durationMs={blockDurationMs}
            running={blockRunning}
            traceKey={traceKey}
            className="mb-1"
          />
        )
      })}
    </div>
  )
}
