import type { ReactElement, ReactNode } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { Button } from '../ui/button'
import { cn } from '@renderer/lib/utils'

interface Props {
  children: ReactNode
  onClick: () => void
  disabled?: boolean
  // 是否显示右上箭头（纵向建议列表样式）
  showArrow?: boolean
  className?: string
}

// AI Elements Suggestion：一键发送的建议按钮（直接使用 shadcn Button outline 原生样式）
export default function Suggestion({
  children,
  onClick,
  disabled = false,
  showArrow = false,
  className,
}: Props): ReactElement {
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={disabled}
      onClick={onClick}
      className={cn('shrink-0 justify-between gap-2', className)}
    >
      {children}
      {showArrow && <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
    </Button>
  )
}
