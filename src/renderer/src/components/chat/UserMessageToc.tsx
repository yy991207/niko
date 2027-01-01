import { useEffect, useRef, useState, type ReactElement } from "react";
import { cn } from "@renderer/lib/utils";
import { useTocPopupAnchor } from "@renderer/lib/useTocPopupAnchor";
import { Button } from "../ui/button";
import { ScrollArea } from "../ui/scroll-area";
import {
  useMessageScroller,
  useMessageScrollerVisibility,
} from "../ui/message-scroller";
import { useDockList } from "@renderer/lib/useDockList";
import { formatClock } from "@renderer/utils/time";

export interface UserMessageTocItem {
  id: string;
  text: string;
  createdAt?: number;
}

interface Props {
  items: UserMessageTocItem[];
}

// 用户发言目录：默认收起为右侧一列细刻度（当前所在的一条更粗更深），鼠标移到刻度区域才展开成文字列表；
// 点击刻度或列表项跳到对应消息
export default function UserMessageToc({ items }: Props): ReactElement | null {
  const { scrollToMessage } = useMessageScroller();
  const { visibleMessageIds } = useMessageScrollerVisibility();
  const [expanded, setExpanded] = useState(false);
  // 展开态列表项跟随指针的 Dock 式缩放/景深
  const dock = useDockList();
  // 弹出列表跟随悬停刻度位置显示，不再固定垂直居中
  const { navRef, popupRef, top, capturePointer } = useTocPopupAnchor(
    expanded,
    items.length,
  );
  // 上一次有效高亮：视口内暂时没有用户发言时沿用，避免回落到最新一条造成高亮乱跳
  const lastActiveRef = useRef<string | null>(null);
  // 当前高亮：消息项已不再打 scrollAnchor，库的 currentAnchorId 恒为 null，
  // 改用视口内可见消息集合推断：取顶部第一条可见的用户消息（集合按文档顺序返回），
  // 保证滚到顶部时高亮第一条，而不是被下方可见的后续消息抢走；一条都不可见时沿用上一次有效高亮
  const visibleItems = items.filter((item) =>
    visibleMessageIds.includes(item.id),
  );
  const firstVisibleId = visibleItems[0]?.id;
  const fallbackId =
    lastActiveRef.current &&
    items.some((item) => item.id === lastActiveRef.current)
      ? lastActiveRef.current
      : items[items.length - 1]?.id;
  const activeId = firstVisibleId ?? fallbackId;
  useEffect(() => {
    if (activeId) lastActiveRef.current = activeId;
  }, [activeId]);
  // 至少两条用户消息才需要目录
  if (items.length < 2) return null;

  const jumpTo = (id: string): void => {
    scrollToMessage(id, {
      align: "start",
      behavior: "smooth",
      scrollMargin: 16,
    });
  };

  return (
    <nav
      ref={navRef}
      aria-label="用户发言目录"
      onMouseEnter={(event) => {
        capturePointer(event.clientY);
        setExpanded(true);
      }}
      onMouseMove={(event) => capturePointer(event.clientY)}
      onMouseLeave={() => {
        setExpanded(false);
        dock.reset();
      }}
      onFocus={(event) => {
        const rect = event.target.getBoundingClientRect();
        capturePointer(rect.top + rect.height / 2);
        setExpanded(true);
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null))
          setExpanded(false);
      }}
      className={cn(
        "absolute z-10 flex justify-end",
        top === null && "top-1/2 -translate-y-1/2",
        expanded ? "right-3 w-[296px]" : "right-1.5",
      )}
      style={top === null ? undefined : { top }}
    >
      {expanded ? (
        <div
          ref={popupRef}
          className="w-full overflow-hidden rounded-[14px] border border-border bg-card/90 shadow-[0_6px_24px_rgba(0,0,0,0.06)] backdrop-blur-md duration-150 animate-in fade-in-0 zoom-in-95"
        >
          <ScrollArea className="max-h-[46vh]" viewportClassName="max-h-[46vh]">
            <div
              ref={dock.listRef}
              {...dock.containerHandlers}
              className="relative flex flex-col gap-0.5 px-2.5 py-1.5"
            >
              {items.map((item, index) => {
                const active = item.id === activeId;
                const time = item.createdAt ? formatClock(item.createdAt) : "";
                const title = time ? `${time} ${item.text}` : item.text;
                return (
                  <Button
                    key={item.id}
                    data-toc-id={item.id}
                    ref={dock.registerItem(index)}
                    type="button"
                    variant="ghost"
                    size="sm"
                    title={title}
                    aria-current={active ? "true" : undefined}
                    onClick={() => jumpTo(item.id)}
                    style={dock.itemStyle(index)}
                    className={cn(
                      "group h-8 w-full justify-start rounded-[9px] px-2 text-left text-[12px] font-normal transition-[transform,opacity] duration-75 ease-out will-change-transform",
                      active
                        ? "bg-accent font-medium text-foreground"
                        : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
                    )}
                  >
                    <span className="min-w-0 flex-1 truncate text-left">
                      {item.text}
                    </span>
                    {/* 时间靠行尾且默认极淡，避免长列表里数字抢走消息文本的注意力；
                        只有悬停该条或它正是当前项（active）时才提亮到清晰可读 */}
                    {time && (
                      <span
                        className={cn(
                          "shrink-0 text-[11px] tabular-nums text-muted-foreground transition-opacity duration-150",
                          active
                            ? "opacity-100"
                            : "opacity-40 group-hover:opacity-100",
                        )}
                      >
                        {time}
                      </span>
                    )}
                  </Button>
                );
              })}
            </div>
          </ScrollArea>
        </div>
      ) : (
        // 收起态：每条用户消息一根短横线刻度，右对齐；外层留出可悬停的点击热区
        <div className="flex flex-col items-end gap-[7px] py-2 pl-3 pr-1">
          {items.map((item) => {
            const active = item.id === activeId;
            const time = item.createdAt ? formatClock(item.createdAt) : "";
            const title = time ? `${time} ${item.text}` : item.text;
            return (
              <button
                key={item.id}
                data-toc-id={item.id}
                type="button"
                title={title}
                aria-label={title}
                aria-current={active ? "true" : undefined}
                onClick={() => jumpTo(item.id)}
                className="flex h-[10px] w-4 items-center justify-end transition-transform duration-150 hover:scale-125 focus-visible:outline-none"
              >
                <span
                  className={cn(
                    "h-[2px] rounded-full transition-all duration-200",
                    active
                      ? "w-3.5 bg-foreground/70"
                      : "w-2 bg-foreground/20 hover:bg-foreground/45",
                  )}
                />
              </button>
            );
          })}
        </div>
      )}
    </nav>
  );
}
