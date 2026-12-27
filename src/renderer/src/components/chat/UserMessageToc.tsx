import { useState, type ReactElement } from 'react'
import { cn } from '@renderer/lib/utils'
import { Button } from '../ui/button'
import { ScrollArea } from '../ui/scroll-area'
import { useMessageScroller, useMessageScrollerVisibility } from '../ui/message-scroller'

export interface UserMessageTocItem {
  id: string
  text: string
}

interface Props {
  items: UserMessageTocItem[]
}

// 用户发言目录：默认收起为右侧一列细刻度（当前所在的一条更粗更深），鼠标移到刻度区域才展开成文字列表；
// 点击刻度或列表项跳到对应消息
export default function UserMessageToc({ items }: Props): ReactElement | null {
  const { scrollToMessage } = useMessageScroller()
  const { currentAnchorId } = useMessageScrollerVisibility()
  const [expanded, setExpanded] = useState(false)
  // 至少两条用户消息才需要目录
  if (items.length < 2) return null
  // 当前锚点：滚动位置已经越过某条用户消息时高亮它；短会话没有锚点时高亮最新一条
  const activeId = currentAnchorId ?? items[items.length - 1].id

  const jumpTo = (id: string): void => {
    scrollToMessage(id, { align: 'start', behavior: 'smooth', scrollMargin: 16 })
  }

  return (
    <nav
      aria-label="用户发言目录"
      onMouseEnter={() => setExpanded(true)}
      onMouseLeave={() => setExpanded(false)}
      onFocus={() => setExpanded(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setExpanded(false)
      }}
      className={cn(
        'absolute top-1/2 z-10 flex -translate-y-1/2 justify-end',
        expanded ? 'right-3 w-[176px]' : 'right-1.5'
      )}
    >
      {expanded ? (
        <div className="w-full overflow-hidden rounded-[14px] border border-border bg-white/90 shadow-[0_6px_24px_rgba(0,0,0,0.06)] backdrop-blur-md duration-150 animate-in fade-in-0 zoom-in-95">
          <ScrollArea className="max-h-[46vh]" viewportClassName="max-h-[46vh]">
            <div className="flex flex-col gap-0.5 p-1.5">
              {items.map((item) => {
                const active = item.id === activeId
                return (
                  <Button
                    key={item.id}
                    type="button"
                    variant="ghost"
                    size="sm"
                    title={item.text}
                    aria-current={active ? 'true' : undefined}
                    onClick={() => jumpTo(item.id)}
                    className={cn(
                      'group h-8 w-full justify-start gap-2 rounded-[9px] px-2 text-left text-[12px] font-normal transition-transform duration-150 hover:scale-[1.03]',
                      active
                        ? 'bg-accent font-medium text-foreground'
                        : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground'
                    )}
                  >
                    <span className="min-w-0 flex-1 truncate text-left">{item.text}</span>
                    {/* 当前所在的一条右侧显示短横线，悬停未选中的也露出半截作为可点击提示 */}
                    <span className="flex h-3 w-3.5 shrink-0 items-center justify-end">
                      <span
                        className={cn(
                          'h-px rounded-full transition-all duration-200',
                          active
                            ? 'w-3.5 bg-foreground'
                            : 'w-0 bg-transparent group-hover:w-1.5 group-hover:bg-muted-foreground/60'
                        )}
                      />
                    </span>
                  </Button>
                )
              })}
            </div>
          </ScrollArea>
        </div>
      ) : (
        // 收起态：每条用户消息一根短横线刻度，右对齐；外层留出可悬停的点击热区
        <div className="flex flex-col items-end gap-[7px] py-2 pl-3 pr-1">
          {items.map((item) => {
            const active = item.id === activeId
            return (
              <button
                key={item.id}
                type="button"
                title={item.text}
                aria-label={item.text}
                aria-current={active ? 'true' : undefined}
                onClick={() => jumpTo(item.id)}
                className="flex h-[10px] w-4 items-center justify-end transition-transform duration-150 hover:scale-125 focus-visible:outline-none"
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
