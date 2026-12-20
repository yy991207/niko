import type { ReactElement, ReactNode } from 'react'
import { Volume2 } from 'lucide-react'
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
        'rounded-xl border bg-card p-5 shadow-sm transition-all',
        active ? 'border-primary ring-2 ring-primary/30' : 'border-border'
      )}
    >
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="flex items-center gap-2">
          <Badge variant={badgeVariant}>{badge}</Badge>
          <h3 className="text-base font-semibold leading-snug">{title}</h3>
        </div>
        {!readOnly && (
          <Button variant="ghost" size="sm" onClick={onReplay} className="shrink-0">
            <Volume2 />
            再讲一遍
          </Button>
        )}
      </div>

      <div className="space-y-3 text-sm leading-relaxed">{children}</div>

      {!readOnly && (
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="ghost" size="sm" className="text-xs" onClick={() => onPace('SLOWER')}>
          太快了 🐢
        </Button>
        <Button variant="ghost" size="sm" className="text-xs" onClick={() => onPace('FASTER')}>
          太简单 🚀
        </Button>
      </div>
      )}
    </div>
  )
}
