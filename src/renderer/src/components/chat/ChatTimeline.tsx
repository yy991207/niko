import { Fragment, type ReactElement } from 'react'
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

type TimelineBlock =
  | { type: 'text'; text: string }
  | { type: 'trace'; items: TraceItem[] }

// 把相邻的思考/工具项合并成一个折叠面板块，文本段独立展示
function groupTimeline(items: ChatTimelineItem[]): TimelineBlock[] {
  const blocks: TimelineBlock[] = []
  for (const item of items) {
    if (item.kind === 'text') {
      blocks.push({ type: 'text', text: item.text })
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
  // 只有最后一个思考/工具块承担进行中状态，避免历史块被显示成正在执行
  let lastTraceIndex = -1
  blocks.forEach((block, index) => {
    if (block.type === 'trace') lastTraceIndex = index
  })
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {blocks.map((block, index) =>
        block.type === 'text' ? (
          <Fragment key={`text-${index}`}>
            <TimelineText text={block.text} onA2uiAction={onA2uiAction} />
          </Fragment>
        ) : (
          <ChatTrace
            key={`trace-${index}`}
            items={block.items}
            durationMs={durationMs}
            running={running && index === lastTraceIndex}
            traceKey={traceKey}
            className="mb-1"
          />
        )
      )}
    </div>
  )
}
