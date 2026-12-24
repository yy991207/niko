import type { ReactElement, ReactNode } from 'react'
import { cn } from '@renderer/lib/utils'

type Tone = 'info' | 'warning' | 'danger' | 'success'

// shadcn 默认灰阶风格：提示条统一中性灰，危险态使用 destructive 语义色
const TONE_STYLES: Record<Tone, { box: string; icon: string }> = {
  info: { box: 'border-border bg-muted/50 text-foreground', icon: 'text-muted-foreground' },
  warning: { box: 'border-border bg-muted/50 text-foreground', icon: 'text-foreground' },
  danger: {
    box: 'border-destructive/30 bg-destructive/5 text-destructive',
    icon: 'text-destructive',
  },
  success: { box: 'border-border bg-muted/50 text-foreground', icon: 'text-muted-foreground' },
}

interface Props {
  tone?: Tone
  icon?: ReactNode
  children: ReactNode
  actions?: ReactNode
  role?: 'alert' | 'status'
  className?: string
}

// 对话区顶部提示条：倒计时、检查点、费曼挑战、错误提示统一走这里
export default function StatusBanner({
  tone = 'info',
  icon,
  children,
  actions,
  role,
  className,
}: Props): ReactElement {
  const styles = TONE_STYLES[tone]
  return (
    <div
      role={role}
      className={cn(
        'flex flex-wrap items-center gap-x-2.5 gap-y-2 rounded-lg border px-3 py-2 text-[13px] leading-relaxed',
        styles.box,
        className
      )}
    >
      {icon && (
        <span className={cn('flex shrink-0 items-center [&_svg]:h-4 [&_svg]:w-4', styles.icon)}>
          {icon}
        </span>
      )}
      <div className="min-w-0 flex-1">{children}</div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}
