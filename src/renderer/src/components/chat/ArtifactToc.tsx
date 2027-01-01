import { useLayoutEffect, useState, type ReactElement } from "react";
import type { ArtifactDTO } from "@shared/schemas/ipc";
import { cn } from "@renderer/lib/utils";
import { useDockList } from "@renderer/lib/useDockList";
import { useTocPopupAnchor } from "@renderer/lib/useTocPopupAnchor";
import { Button } from "../ui/button";
import { ScrollArea } from "../ui/scroll-area";
import ArtifactFormatIcon from "../artifacts/ArtifactFormatIcon";
import {
  MESSAGE_SCROLLER_PEEK,
  useMessageScroller,
} from "../ui/message-scroller";

interface Props {
  items: ArtifactDTO[];
  // 当前右侧预览中的产物，仅作无可见锚点时的兜底高亮
  activeId: string | null;
}

// 会话产物目录：左侧一列细刻度（当前所在的一条更粗更深），鼠标悬停展开为文档列表；
// 点击刻度或列表项跳到对话流中对应的产物卡片，与右侧用户发言目录一致
export default function ArtifactToc({
  items,
  activeId,
}: Props): ReactElement | null {
  const { scrollToMessage } = useMessageScroller();
  const [expanded, setExpanded] = useState(false);
  // 展开态列表项跟随指针的 Dock 式缩放/景深
  const dock = useDockList();
  // 弹出列表跟随悬停刻度位置显示，不再固定垂直居中
  const { navRef, popupRef, top, capturePointer } = useTocPopupAnchor(
    expanded,
    items.length,
  );
  // 当前锚点：与发言目录用同一套规则，取顶部已越过预览区的最后一份产物；
  // 这样跳转滚动过程中高亮会随经过的产物逐条移动，不会在卡片间隙里退回最后一项
  const [scrollActiveId, setScrollActiveId] = useState<string | null>(null);

  useLayoutEffect(() => {
    if (items.length === 0) return;
    const scroller = navRef.current?.closest('[data-slot="message-scroller"]');
    const viewport = scroller?.querySelector(
      '[data-slot="message-scroller-viewport"]',
    ) as HTMLElement | null;
    const content = scroller?.querySelector(
      '[data-slot="message-scroller-content"]',
    ) as HTMLElement | null;
    if (!scroller || !viewport) return;

    let frame: number | null = null;
    const measure = (): void => {
      frame = null;
      const threshold =
        viewport.getBoundingClientRect().top + MESSAGE_SCROLLER_PEEK + 0.5;
      let active: string | null = null;
      let activeTop = -Infinity;
      for (const item of items) {
        const element = scroller.querySelector(
          `[data-message-id="artifact-${item.id}"]`,
        );
        if (!element) continue;
        const top = element.getBoundingClientRect().top;
        // 取顶部已越过预览区的最后一份产物（与发言目录锚点规则一致）
        if (top <= threshold && top > activeTop) {
          activeTop = top;
          active = item.id;
        }
      }
      // 还没滚到任何产物（例如停在会话最顶部）时高亮第一份，避免高亮无意义地跳到末尾
      setScrollActiveId(active ?? items[0].id);
    };
    const schedule = (): void => {
      if (frame !== null) return;
      frame = window.requestAnimationFrame(measure);
    };

    measure();
    viewport.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    const observer =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(schedule)
        : null;
    if (content) observer?.observe(content);
    observer?.observe(viewport);
    return () => {
      if (frame !== null) window.cancelAnimationFrame(frame);
      viewport.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      observer?.disconnect();
    };
  }, [items]);

  // 至少一份产物才需要目录
  if (items.length === 0) return null;
  // 首次测量前的兜底：优先右侧预览中的产物，其次最新一份
  const currentId = scrollActiveId ?? activeId ?? items[items.length - 1].id;

  const jumpTo = (id: string): void => {
    scrollToMessage(`artifact-${id}`, {
      align: "start",
      behavior: "smooth",
      scrollMargin: 16,
    });
  };

  return (
    <nav
      ref={navRef}
      aria-label="产物目录"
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
        "absolute z-10 flex justify-start",
        top === null && "top-1/2 -translate-y-1/2",
        expanded ? "left-3 w-[304px]" : "left-1.5",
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
              className="relative flex flex-col gap-0.5 px-3.5 py-1.5"
            >
              {items.map((item, index) => {
                const active = item.id === currentId;
                const title = item.title || "未命名产物";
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
                      "group h-8 w-full justify-start gap-1.5 rounded-[9px] px-2 text-left text-[12px] font-normal transition-[transform,opacity] duration-75 ease-out will-change-transform",
                      active
                        ? "bg-accent font-medium text-foreground"
                        : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
                    )}
                  >
                    <ArtifactFormatIcon
                      format={item.format}
                      kind={item.kind}
                      path={item.path}
                      className="h-3.5 w-3.5 shrink-0"
                    />
                    <span className="min-w-0 flex-1 truncate text-left">
                      {title}
                    </span>
                  </Button>
                );
              })}
            </div>
          </ScrollArea>
        </div>
      ) : (
        // 收起态：每条产物一根短横线刻度，左对齐；外层留出可悬停的点击热区
        <div className="flex flex-col items-start gap-[7px] py-2 pl-1 pr-3">
          {items.map((item) => {
            const active = item.id === currentId;
            const title = item.title || "未命名产物";
            return (
              <button
                key={item.id}
                data-toc-id={item.id}
                type="button"
                title={title}
                aria-label={title}
                aria-current={active ? "true" : undefined}
                onClick={() => jumpTo(item.id)}
                className="flex h-[10px] w-4 items-center justify-start transition-transform duration-150 hover:scale-125 focus-visible:outline-none"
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
