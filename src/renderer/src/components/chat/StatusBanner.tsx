import type { ReactElement, ReactNode } from 'react'
import { cn } from '@renderer/lib/utils'

type Tone = 'info' | 'warning' | 'danger' | 'success'

const TONE_STYLES: Record<Tone, { box: string; icon: string }> = {
  info: { box: 'border-primary/20 bg-primary/[0.055]', icon: 'text-primary' },
  warning: { box: 'border-warning/30 bg-warning/[0.08]', icon: 'text-warning' },
  danger: { box: 'border-destructive/25 bg-destructive/[0.055]', icon: 'text-destructive' },
  success: { box: 'border-success/25 bg-success/[0.06]', icon: 'text-success' },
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
        'flex flex-wrap items-center gap-x-2.5 gap-y-2 rounded-xl border px-3 py-2 text-[13px] leading-relaxed shadow-[0_1px_2px_hsl(var(--foreground)/0.02)] personal:rounded-lg',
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
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-1.5">{actions}</div>}
    </div>
  )
}
