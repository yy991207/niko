import type { ReactElement, ReactNode } from 'react'
import { cn } from '@renderer/lib/utils'

interface Props {
  icon?: ReactNode
  title: string
  description?: string
  action?: ReactNode
  compact?: boolean
  className?: string
}

// 通用空状态：列表、预览面板共用
export default function EmptyState({
  icon,
  title,
  description,
  action,
  compact = false,
  className,
}: Props): ReactElement {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center text-center',
        compact ? 'gap-1.5 px-3 py-6' : 'gap-2 px-6 py-10',
        className
      )}
    >
      {icon && (
        <div
          className={cn(
            'mb-1 flex items-center justify-center bg-primary/[0.08] text-primary ring-1 ring-inset ring-primary/15',
            compact ? 'h-9 w-9 rounded-xl personal:rounded-lg' : 'h-11 w-11 rounded-2xl personal:rounded-xl',
            '[&_svg]:h-[18px] [&_svg]:w-[18px]'
          )}
        >
          {icon}
        </div>
      )}
      <p className={cn('font-medium text-foreground', compact ? 'text-[13px]' : 'text-sm')}>
        {title}
      </p>
      {description && (
        <p
          className={cn(
            'max-w-xs leading-relaxed text-muted-foreground',
            compact ? 'text-[11px]' : 'text-xs'
          )}
        >
          {description}
        </p>
      )}
      {action && <div className="mt-2">{action}</div>}
    </div>
  )
}
