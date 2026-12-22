import type { ReactElement, ReactNode } from 'react'
import { cn } from '@renderer/lib/utils'

interface Props {
  title: ReactNode
  subtitle?: ReactNode
  leading?: ReactNode
  actions?: ReactNode
  bordered?: boolean
  className?: string
}

// 面板标题栏：对话区、产物面板、列表页共用，保证高度与间距一致
export default function PanelHeader({
  title,
  subtitle,
  leading,
  actions,
  bordered = true,
  className,
}: Props): ReactElement {
  return (
    <div
      className={cn(
        'flex h-12 shrink-0 items-center gap-2 bg-transparent px-3',
        bordered && 'border-b border-border/70',
        className
      )}
    >
      {leading}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 text-sm font-semibold leading-5 tracking-tight">
          {title}
        </div>
        {subtitle && (
          <div className="mt-0.5 truncate text-[11px] leading-4 text-muted-foreground">
            {subtitle}
          </div>
        )}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-1.5">{actions}</div>}
    </div>
  )
}
