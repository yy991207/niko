import { Pin } from "lucide-react";
import type { CSSProperties, ReactElement, ReactNode, Ref } from "react";
import { cn } from "@renderer/lib/utils";

interface Props {
  active?: boolean;
  title: string;
  meta?: ReactNode;
  // 已置顶：标题前展示小图钉
  pinned?: boolean;
  icon?: ReactNode;
  actions?: ReactNode;
  selection?: ReactNode;
  selectable?: boolean;
  onSelect: () => void;
  // 列表项挂载 ref，供悬停 Dock 效果测量行位置
  itemRef?: Ref<HTMLDivElement>;
  // 悬停 Dock 计算出的内联样式（缩放/透明度/层级）
  style?: CSSProperties;
}

// 侧栏列表项：会话记录与产物列表共用，支持批量模式下的勾选展示
export default function ListItem({
  active = false,
  title,
  meta,
  pinned = false,
  icon,
  actions,
  selection,
  selectable = false,
  onSelect,
  itemRef,
  style,
}: Props): ReactElement {
  return (
    <div
      ref={itemRef}
      style={style}
      className={cn(
        "group relative flex items-center rounded-lg transition-colors",
        // 选中态：底色 + 内描边，避免在浅色背景上只靠浅灰底色看不出哪条被选中
        active
          ? "bg-accent shadow-sm"
          : "hover:bg-accent",
      )}
    >
      {selection && (
        <span
          className="pointer-events-none flex shrink-0 items-center pl-2"
          aria-hidden
        >
          {selection}
        </span>
      )}
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={selectable ? active : undefined}
        className="flex min-w-0 flex-1 items-start gap-2.5 rounded-lg px-2.5 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-black/10"
      >
        {icon && (
          <span
            className={cn(
              "mt-0.5 shrink-0 transition-colors",
              active
                ? "text-foreground"
                : "text-muted-foreground group-hover:text-foreground",
            )}
          >
            {icon}
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span
            className={cn(
              "block truncate text-[13px] leading-5",
              active ? "font-medium text-foreground" : "text-foreground",
            )}
          >
            {pinned && (
              <Pin
                className="mr-1 inline-block h-3 w-3 -translate-y-px text-muted-foreground"
                aria-label="已置顶"
              />
            )}
            {title}
          </span>
          {meta && (
            <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] leading-4 text-muted-foreground">
              {meta}
            </span>
          )}
        </span>
      </button>
      {!selectable && actions && (
        <div className="absolute right-1 top-1/2 flex -translate-y-1/2 items-center gap-1 rounded-lg bg-accent p-0.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
          {actions}
        </div>
      )}
    </div>
  );
}
