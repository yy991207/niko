import type { ReactElement, ReactNode } from 'react'
import { cn } from '@renderer/lib/utils'

interface Props {
  section: string
  activeSection?: string | null
  className?: string
  children: ReactNode
}

// 卡片内的页面区块：语音讲到对应 section 时整块高亮，不改变布局高度
export default function Section({
  section,
  activeSection,
  className,
  children,
}: Props): ReactElement {
  const active = Boolean(activeSection) && activeSection === section
  return (
    <div
      data-section={section}
      className={cn(
        'rounded transition-colors',
        active && 'bg-amber-50 shadow-[0_0_0_2px_rgba(252,211,77,0.7)]',
        className
      )}
    >
      {children}
    </div>
  )
}
