import type { ReactElement, ReactNode } from 'react'
import { cn } from '@renderer/lib/utils'

interface Props {
  section: string
  activeSection?: string | null
  // 是否属于当前播放的卡片：避免不同卡片同名区块同时高亮
  cardActive?: boolean
  className?: string
  children: ReactNode
}

// 卡片内的页面区块：语音讲到对应 section 时整块高亮，不改变布局高度
export default function Section({
  section,
  activeSection,
  cardActive = true,
  className,
  children,
}: Props): ReactElement {
  const active = cardActive && Boolean(activeSection) && activeSection === section
  return (
    <div
      data-section={section}
      className={cn(
        'rounded-md transition-colors',
        className,
        // 向内描边，不向盒子外溢出，避免视觉上压到上下相邻行
        active && 'bg-highlight/[0.12] ring-1 ring-inset ring-highlight/40'
      )}
    >
      {children}
    </div>
  )
}
