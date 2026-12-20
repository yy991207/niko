import type { ReactElement, ReactNode } from 'react'
import { Volume2 } from 'lucide-react'
import { cn } from '@renderer/lib/utils'

interface Props {
  section: string
  activeSection?: string | null
  className?: string
  children: ReactNode
}

// 卡片内的页面区块：当语音讲到对应 section 时高亮并显示小喇叭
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
        'rounded-lg transition-colors',
        active && 'bg-amber-50 px-2 py-1 -mx-2 ring-1 ring-amber-300',
        className
      )}
    >
      {active && (
        <span className="mb-1 flex items-center gap-1 text-xs text-amber-700">
          <Volume2 className="h-3.5 w-3.5" />
          正在讲解
        </span>
      )}
      {children}
    </div>
  )
}
