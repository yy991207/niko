import type { HTMLAttributes, ReactElement, ReactNode } from 'react'
import { Card } from '../ui/card'
import { cn } from '@renderer/lib/utils'

interface Props extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode
}

// 内容卡片容器：白底细边框 + 14px 圆角
export default function SurfaceCard({ className, children, ...rest }: Props): ReactElement {
  return (
    <Card className={cn('rounded-[14px]', className)} {...rest}>
      {children}
    </Card>
  )
}
