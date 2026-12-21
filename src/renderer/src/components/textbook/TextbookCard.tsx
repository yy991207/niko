import type { ReactElement, ReactNode } from 'react'
import { Rabbit, Turtle, Volume2 } from 'lucide-react'
import { Badge, type BadgeProps } from '../ui/badge'
import { Button } from '../ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'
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

// 讲义卡片外壳：统一头部层级、播放高亮与底部反馈操作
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
        'rounded-2xl border bg-card p-5 transition-[border-color,box-shadow,background-color] personal:rounded-xl personal:p-4',
        active
          ? 'border-primary/35 bg-primary/[0.025] shadow-[0_0_0_3px_hsl(var(--primary)/0.07)]'
          : 'border-border/80 shadow-[0_1px_2px_hsl(var(--foreground)/0.03)]'
      )}
    >
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <Badge variant={badgeVariant} className="mb-2">
            {badge}
          </Badge>
          <h3 className="text-[15px] font-semibold leading-snug tracking-tight personal:text-sm">
            {title}
          </h3>
        </div>
        {!readOnly && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                onClick={onReplay}
                className="h-7 shrink-0 rounded-full px-2.5 text-xs text-muted-foreground hover:text-primary personal:rounded-md"
              >
                <Volume2 />
                讲解
              </Button>
            </TooltipTrigger>
            <TooltipContent>重听这张卡片</TooltipContent>
          </Tooltip>
        )}
      </div>

      <div className="space-y-3 text-sm leading-relaxed">{children}</div>

      {!readOnly && (
        <div className="mt-4 flex items-center justify-end gap-1 border-t border-border/60 pt-2.5">
          <Button
            variant="ghost"
            size="sm"
            className="h-7 rounded-full px-2.5 text-xs font-normal text-muted-foreground hover:text-foreground personal:rounded-md"
            onClick={() => onPace('SLOWER')}
          >
            <Turtle />
            太快了
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="h-7 rounded-full px-2.5 text-xs font-normal text-muted-foreground hover:text-foreground personal:rounded-md"
            onClick={() => onPace('FASTER')}
          >
            <Rabbit />
            太简单
          </Button>
        </div>
      )}
    </div>
  )
}
