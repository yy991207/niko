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
            'mb-1 flex items-center justify-center bg-accent text-muted-foreground [&_svg]:shrink-0',
            compact
              ? 'h-9 w-9 rounded-[10px] [&_svg]:h-4 [&_svg]:w-4'
              : 'h-11 w-11 rounded-[12px] [&_svg]:h-[18px] [&_svg]:w-[18px]'
          )}
        >
          {icon}
        </div>
      )}
      <p className={cn('font-medium text-foreground', compact ? 'text-[13px]' : 'text-[14px]')}>
        {title}
      </p>
      {description && (
        <p
          className={cn(
            'max-w-xs leading-relaxed text-muted-foreground',
            compact ? 'text-[11px]' : 'text-[12px]'
          )}
        >
          {description}
        </p>
      )}
      {action && <div className="mt-2">{action}</div>}
    </div>
  )
}
