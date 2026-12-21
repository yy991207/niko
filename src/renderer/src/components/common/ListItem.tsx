import type { ReactElement, ReactNode } from 'react'
import { cn } from '@renderer/lib/utils'

interface Props {
  active?: boolean
  title: string
  meta?: ReactNode
  icon?: ReactNode
  actions?: ReactNode
  onSelect: () => void
}

// 侧栏列表项：会话记录与产物列表共用，选中态、悬停态、操作按钮显隐保持一致
export default function ListItem({
  active = false,
  title,
  meta,
  icon,
  actions,
  onSelect,
}: Props): ReactElement {
  return (
    <div
      className={cn(
        'group relative flex items-center rounded-xl transition-colors personal:rounded-lg',
        active
          ? 'bg-primary/[0.08] ring-1 ring-inset ring-primary/15'
          : 'hover:bg-muted/70'
      )}
    >
      <button
        type="button"
        onClick={onSelect}
        className="flex min-w-0 flex-1 items-start gap-2.5 rounded-xl px-2.5 py-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/40 personal:rounded-lg personal:py-2"
      >
        {icon && (
          <span
            className={cn(
              'mt-0.5 shrink-0 transition-colors',
              active ? 'text-primary' : 'text-muted-foreground group-hover:text-foreground'
            )}
          >
            {icon}
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span
            className={cn(
              'block truncate text-[13px] font-medium leading-5',
              active ? 'text-foreground' : 'text-foreground/90'
            )}
          >
            {title}
          </span>
          {meta && (
            <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] leading-4 text-muted-foreground">
              {meta}
            </span>
          )}
        </span>
      </button>
      {actions && (
        <div
          className={cn(
            'absolute right-1.5 top-1/2 flex -translate-y-1/2 items-center gap-0.5 rounded-lg border border-border/60 bg-card/95 p-0.5 shadow-sm backdrop-blur-sm transition-opacity duration-150',
            'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'
          )}
        >
          {actions}
        </div>
      )}
    </div>
  )
}
