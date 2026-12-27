import { useState, type ReactElement } from 'react'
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

// 上下文压缩结果卡片：进行中显示转圈动画，完成后显示压缩前后 tokens、用量耗时与可展开的压缩摘要
export default function CompactMessageCard({ text }: { text: string }): ReactElement {
  const [open, setOpen] = useState(false)
  const data = parseCompactData(text)
  const pending = !text.trim()
  const before = data ? data.tokensBefore.toLocaleString() : ''
  const after = data?.tokensAfter?.toLocaleString()
  const usage = data?.usage
  const durationSec = data?.durationMs ? (data.durationMs / 1000).toFixed(1) : ''
  return (
    <div className="w-full max-w-[560px] rounded-xl border border-border/70 bg-muted/30 px-4 py-3 text-sm">
      <div className="flex items-center gap-2 text-foreground">
        {pending ? (
          <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" />
        ) : (
          <Minimize2 className="size-4 shrink-0 text-muted-foreground" />
        )}
        <span className="font-medium">{pending ? '正在压缩上下文…' : '上下文已压缩'}</span>
        {pending && <span className="text-xs text-muted-foreground">不可中断</span>}
      </div>
      {pending ? (
        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted">
          <div className="h-full w-1/3 animate-pulse rounded-full bg-foreground/30" />
        </div>
      ) : (
        data && (
          <>
            <div className="mt-2 flex flex-wrap items-baseline gap-2 tabular-nums">
              <span className="text-lg font-semibold text-foreground">{before}</span>
              {after && (
                <>
                  <span className="text-muted-foreground">→</span>
                  <span className="text-lg font-semibold text-foreground">{after}</span>
                </>
              )}
              <span className="text-xs text-muted-foreground">tokens</span>
            </div>
            {(usage || durationSec) && (
              <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground tabular-nums">
                {usage && (
                  <span>
                    用量：输入 {usage.input.toLocaleString()} · 输出 {usage.output.toLocaleString()}
                  </span>
                )}
                {durationSec && <span>耗时 {durationSec}s</span>}
              </div>
            )}
            {data.summary && (
              <Collapsible open={open} onOpenChange={setOpen} className="mt-2">
                <CollapsibleTrigger className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
                  <ChevronDown className={cn('size-3.5 transition-transform', open && 'rotate-180')} />
                  {open ? '收起压缩摘要' : '查看压缩摘要'}
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <div className="mt-2 max-h-60 overflow-y-auto whitespace-pre-wrap rounded-lg bg-background/70 px-3 py-2 text-xs leading-relaxed text-foreground/90">
                    {data.summary}
                  </div>
                </CollapsibleContent>
              </Collapsible>
            )}
          </>
        )
      )}
    </div>
  )
}
