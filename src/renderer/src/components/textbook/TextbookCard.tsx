import type { ReactElement, ReactNode } from 'react'
import { Rabbit, Turtle, Volume2 } from 'lucide-react'
import { Badge, type BadgeProps } from '../ui/badge'
import ActionButton from '../common/ActionButton'
import SurfaceCard from '../common/SurfaceCard'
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
// Apple 风格下卡片本体与操作按钮都走 Liquid Glass 组件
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
    <SurfaceCard
      id={`block-${blockId}`}
      data-block-id={blockId}
      className={cn(
        'border-border/80 bg-card p-5 transition-[border-color,box-shadow,background-color] personal:rounded-xl personal:p-4',
        active
          ? 'border-primary/35 bg-primary/[0.025] shadow-[0_0_0_3px_hsl(var(--primary)/0.07)]'
          : 'shadow-[0_1px_2px_hsl(var(--foreground)/0.03)]'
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
          <ActionButton
            variant="ghost"
            size="sm"
            icon={<Volume2 />}
            onClick={onReplay}
            className="shrink-0 text-muted-foreground hover:text-primary"
            title="重听这张卡片"
          >
            讲解
          </ActionButton>
        )}
      </div>

      <div className="space-y-3 text-sm leading-relaxed">{children}</div>

      {!readOnly && (
        <div className="mt-4 flex items-center justify-end gap-2 border-t border-border/60 pt-2.5">
          <ActionButton
            variant="ghost"
            size="sm"
            icon={<Turtle />}
            onClick={() => onPace('SLOWER')}
            className="font-normal text-muted-foreground hover:text-foreground"
          >
            太快了
          </ActionButton>
          <ActionButton
            variant="ghost"
            size="sm"
            icon={<Rabbit />}
            onClick={() => onPace('FASTER')}
            className="font-normal text-muted-foreground hover:text-foreground"
          >
            太简单
          </ActionButton>
        </div>
      )}
    </SurfaceCard>
  )
}
