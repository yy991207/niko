import type { ReactElement } from 'react'
import { Volume2 } from 'lucide-react'
import { cn } from '@renderer/lib/utils'
import { stripLatexForDisplay } from '@shared/utils/text'

interface Props {
  text: string
  active: boolean
  // 念白段落标识（opening / transition-* / closing），供跟随滚动定位
  section?: string
}

// 老师念白块：开场、模块衔接与收束语，播放到对应段落时整块高亮
export default function NarrationLine({ text, active, section }: Props): ReactElement {
  return (
    <div
      data-narration-section={section}
      className={cn(
        'rounded-xl border border-dashed border-border/80 bg-card/60 px-3.5 py-2.5 text-[13px] leading-relaxed text-muted-foreground transition-colors personal:rounded-lg',
        active && 'border-highlight/50 bg-highlight/[0.08] text-foreground ring-1 ring-highlight/30'
      )}
    >
      {active && (
        <span className="mb-1 flex items-center gap-1 text-[11px] font-medium not-italic text-highlight">
          <Volume2 className="h-3.5 w-3.5" />
          正在讲解
        </span>
      )}
      <span className="mr-1.5 inline-flex items-center rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-medium not-italic text-muted-foreground personal:rounded">
        老师念白
      </span>
      <span className="italic">{stripLatexForDisplay(text)}</span>
    </div>
  )
}
