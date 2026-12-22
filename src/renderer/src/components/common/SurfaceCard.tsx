import type { HTMLAttributes, ReactElement, ReactNode } from 'react'
import { useEduMode } from '../../stores/useEduMode'
import { GlassCard } from '../liquid-glass/glass-card'
import { cn } from '@renderer/lib/utils'

interface Props extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode
}

// 内容卡片容器：Apple 风格下使用 Liquid Glass 的玻璃卡片，其余皮肤保持项目原有卡片质感
export default function SurfaceCard({ className, children, ...rest }: Props): ReactElement {
  const isApple = useEduMode((s) => s.mode === 'apple')
  if (isApple) {
    return (
      <GlassCard tint={0.78} blur={3} className={cn('rounded-2xl', className)} {...rest}>
        {children}
      </GlassCard>
    )
  }
  return (
    <div
      className={cn(
        'rounded-2xl border border-border/80 bg-card shadow-[0_1px_2px_hsl(var(--foreground)/0.03)]',
        className
      )}
      {...rest}
    >
      {children}
    </div>
  )
}
