import { useEffect, useState, type ReactElement } from 'react'
import { ChevronDown, Loader2, Minimize2 } from 'lucide-react'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/collapsible'
import { cn } from '@renderer/lib/utils'
import type { CompactMessageData } from '@shared/schemas/agent.schema'

// 解析压缩消息落库的 JSON 数据，内容为空或格式异常时返回 null（空内容表示压缩进行中）
function parseCompactData(text: string): CompactMessageData | null {
  if (!text.trim()) return null
  try {
    const parsed = JSON.parse(text) as CompactMessageData
    if (typeof parsed?.tokensBefore !== 'number') return null
    return parsed
  } catch {
    return null
  }
}

interface Props {
  text: string
  // 进行中阶段的真实状态文案（来自 Pi 压缩事件，如重试等待提示）
  statusText?: string | null
  // 压缩前真实上下文占用（来自 Pi getContextUsage）
  contextTokens?: number | null
  contextWindow?: number
}

// 上下文压缩记录：与思考过程面板同款的行式风格，不套重卡片。
// 进行中展示旋转图标、真实上下文占用、已用时与重试状态；完成后展示 tokens 对比、用量耗时与可展开摘要。
export default function CompactMessageCard({
  text,
  statusText,
  contextTokens,
  contextWindow,
}: Props): ReactElement {
  const [open, setOpen] = useState(false)
  const pending = !text.trim()
  const [elapsedSec, setElapsedSec] = useState(0)

  // 进行中每秒刷新已用时，结束后停止计时
  useEffect(() => {
    if (!pending) return
    const startedAt = Date.now()
    const timer = window.setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - startedAt) / 1000))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [pending])

  if (pending) {
    const percent =
      contextTokens != null && contextWindow && contextWindow > 0
        ? ((contextTokens / contextWindow) * 100).toFixed(1)
        : null
    return (
      <div className="flex w-full min-w-0 max-w-[560px] flex-col gap-1 text-sm">
        <div className="flex items-center gap-2 text-muted-foreground">
          <Loader2 className="size-4 shrink-0 animate-spin" />
          <span className="animate-pulse text-foreground">正在压缩上下文</span>
          <span className="text-xs text-muted-foreground/70">不可中断</span>
        </div>
        <div className="flex flex-wrap gap-x-3 gap-y-0.5 pl-6 text-xs text-muted-foreground tabular-nums">
          {contextTokens != null && (
            <span>
              当前上下文 {contextTokens.toLocaleString()} tokens
              {percent ? ` · 占窗口 ${percent}%` : ''}
            </span>
          )}
          <span>已用时 {elapsedSec}s</span>
        </div>
        {statusText && (
          <div className="pl-6 text-xs text-muted-foreground/80">{statusText}</div>
        )}
      </div>
    )
  }

  const data = parseCompactData(text)
  if (!data) return <></>
  const before = data.tokensBefore.toLocaleString()
  const after = data.tokensAfter?.toLocaleString()
  const usage = data.usage
  const durationSec = data.durationMs ? (data.durationMs / 1000).toFixed(1) : ''
  return (
    <div className="flex w-full min-w-0 max-w-[560px] flex-col gap-1 text-sm">
      <div className="flex flex-wrap items-center gap-2 text-muted-foreground">
        <Minimize2 className="size-4 shrink-0" />
        <span className="text-foreground">上下文已压缩</span>
        <span className="text-xs tabular-nums">
          {before}
          {after ? ` → ${after}` : ''} tokens
        </span>
        {durationSec && (
          <span className="text-xs text-muted-foreground/70 tabular-nums">耗时 {durationSec}s</span>
        )}
      </div>
      {usage && (
        <div className="pl-6 text-xs text-muted-foreground tabular-nums">
          用量：输入 {usage.input.toLocaleString()} · 输出 {usage.output.toLocaleString()}
        </div>
      )}
      {data.summary && (
        <Collapsible open={open} onOpenChange={setOpen} className="pl-6">
          <CollapsibleTrigger className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
            <ChevronDown className={cn('size-3.5 transition-transform', open && 'rotate-180')} />
            {open ? '收起压缩摘要' : '查看压缩摘要'}
          </CollapsibleTrigger>
          <CollapsibleContent>
            <div className="mt-1.5 max-h-60 overflow-y-auto whitespace-pre-wrap rounded-lg bg-muted/40 px-3 py-2 text-xs leading-relaxed text-foreground/90">
              {data.summary}
            </div>
          </CollapsibleContent>
        </Collapsible>
      )}
    </div>
  )
}
