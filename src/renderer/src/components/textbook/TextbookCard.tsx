import type { ReactElement, ReactNode } from 'react'
import { Rabbit, Turtle, Volume2 } from 'lucide-react'
import { Badge, type BadgeProps } from '../ui/badge'
import { Button } from '../ui/button'
import { cn } from '@renderer/lib/utils'

interface Props {
  blockId: string
  badge: string
  badgeVariant?: BadgeProps['variant']
  title: string
  active: boolean
  onReplay: () => void
  onPace: (direction: 'SLOWER' | 'FASTER') => void
  readOnly?: boolean
  children: ReactNode
}

// 讲义卡片外壳：白底细边框卡片，统一头部层级、朗读高亮与底部反馈操作
export default function TextbookCard({
  blockId,
  badge,
  badgeVariant = 'secondary',
  title,
  active,
  onReplay,
  onPace,
  readOnly = false,
  children,
}: Props): ReactElement {
  return (
    <div
      id={`block-${blockId}`}
      data-block-id={blockId}
      className={cn(
        'rounded-[14px] border bg-white p-5 transition-colors',
        active ? 'border-[#d4d4d4]' : 'border-[#ececec]'
      )}
    >
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <Badge variant={badgeVariant} className="mb-2">
            {badge}
          </Badge>
          <h3 className="text-[14px] font-medium leading-snug tracking-tight">{title}</h3>
        </div>
        {!readOnly && (
          <Button
            variant="ghost"
            size="xs"
            onClick={onReplay}
            className="shrink-0 text-muted-foreground hover:text-foreground"
            title="重听这张卡片"
          >
            <Volume2 />
            讲解
          </Button>
        )}
      </div>

      <div className="space-y-3 text-[13px] leading-6">{children}</div>

      {!readOnly && (
        <div className="mt-4 flex items-center justify-end gap-1 border-t border-border pt-2.5">
          <Button
            variant="ghost"
            size="xs"
            onClick={() => onPace('SLOWER')}
            className="font-normal text-muted-foreground hover:text-foreground"
          >
            <Turtle />
            太快了
          </Button>
          <Button
            variant="ghost"
            size="xs"
            onClick={() => onPace('FASTER')}
            className="font-normal text-muted-foreground hover:text-foreground"
          >
            <Rabbit />
            太简单
          </Button>
        </div>
      )}
    </div>
  )
}
