import { useState, type ReactElement } from 'react'
import { FileCode, FileText } from 'lucide-react'
import type { ArtifactDTO } from '@shared/schemas/ipc'
import { cn } from '@renderer/lib/utils'
import { Button } from '../ui/button'
import { ScrollArea } from '../ui/scroll-area'
import { useMessageScroller, useMessageScrollerVisibility } from '../ui/message-scroller'

interface Props {
  items: ArtifactDTO[]
  // 当前右侧预览中的产物，仅作无可见锚点时的兜底高亮
  activeId: string | null
}

// 会话产物目录：左侧一列细刻度（当前所在的一条更粗更深），鼠标悬停展开为文档列表；
// 点击刻度或列表项跳到对话流中对应的产物卡片，与右侧用户发言目录一致
export default function ArtifactToc({ items, activeId }: Props): ReactElement | null {
  const { scrollToMessage } = useMessageScroller()
  const { visibleMessageIds } = useMessageScrollerVisibility()
  const [expanded, setExpanded] = useState(false)
  // 至少一份产物才需要目录
  if (items.length === 0) return null
  // 当前锚点：可见产物卡片中的第一条；都没有可见产物时退回右侧预览中的那份
  const visibleArtifactId = items.find((item) =>
    visibleMessageIds.includes(`artifact-${item.id}`)
  )?.id
  const currentId = visibleArtifactId ?? activeId ?? items[items.length - 1].id

  const jumpTo = (id: string): void => {
    scrollToMessage(`artifact-${id}`, { align: 'start', behavior: 'smooth', scrollMargin: 16 })
  }

  return (
    <nav
      aria-label="产物目录"
      onMouseEnter={() => setExpanded(true)}
      onMouseLeave={() => setExpanded(false)}
      onFocus={() => setExpanded(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setExpanded(false)
      }}
      className={cn(
        'absolute top-1/2 z-10 flex -translate-y-1/2 justify-start',
        expanded ? 'left-3 w-[210px]' : 'left-1.5'
      )}
    >
      {expanded ? (
        <div className="w-full overflow-hidden rounded-[14px] border border-border bg-white/90 shadow-[0_6px_24px_rgba(0,0,0,0.06)] backdrop-blur-md duration-150 animate-in fade-in-0 zoom-in-95">
          <ScrollArea className="max-h-[46vh]" viewportClassName="max-h-[46vh]">
            <div className="flex flex-col gap-0.5 p-1.5">
              {items.map((item) => {
                const active = item.id === currentId
                const title = item.title || '未命名产物'
                return (
                  <Button
                    key={item.id}
                    type="button"
                    variant="ghost"
                    size="sm"
                    title={title}
                    aria-current={active ? 'true' : undefined}
                    onClick={() => jumpTo(item.id)}
                    className={cn(
                      'group h-8 w-full justify-start gap-1.5 rounded-[9px] px-2 text-left text-[12px] font-normal transition-transform duration-150 hover:scale-[1.03]',
                      active
                        ? 'bg-accent font-medium text-foreground'
                        : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground'
                    )}
                  >
                    {item.format === 'html' ? (
                      <FileCode className="h-3.5 w-3.5 shrink-0" />
                    ) : (
                      <FileText className="h-3.5 w-3.5 shrink-0" />
                    )}
                    <span className="min-w-0 flex-1 truncate text-left">{title}</span>
                  </Button>
                )
              })}
            </div>
          </ScrollArea>
        </div>
      ) : (
        // 收起态：每条产物一根短横线刻度，左对齐；外层留出可悬停的点击热区
        <div className="flex flex-col items-start gap-[7px] py-2 pl-1 pr-3">
          {items.map((item) => {
            const active = item.id === currentId
            const title = item.title || '未命名产物'
            return (
              <button
                key={item.id}
                type="button"
                title={title}
                aria-label={title}
                aria-current={active ? 'true' : undefined}
                onClick={() => jumpTo(item.id)}
                className="flex h-[10px] w-4 items-center justify-start transition-transform duration-150 hover:scale-125 focus-visible:outline-none"
              >
                <span
                  className={cn(
                    'h-[2px] rounded-full transition-all duration-200',
                    active
                      ? 'w-3.5 bg-foreground/70'
                      : 'w-2 bg-foreground/20 hover:bg-foreground/45'
                  )}
                />
              </button>
            )
          })}
        </div>
      )}
    </nav>
  )
}
