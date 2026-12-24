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

// 老师念白块：开场、模块衔接与收束语，播放到对应段落时用浅灰底与细边框区分
export default function NarrationLine({ text, active, section }: Props): ReactElement {
  return (
    <div
      data-narration-section={section}
      className={cn(
        'rounded-[10px] border border-border bg-[#fafafa] px-3.5 py-2.5 text-[13px] leading-6 text-muted-foreground transition-colors',
        active && 'border-[#d4d4d4] bg-[#f5f5f5] text-foreground'
      )}
    >
      {active && (
        <span className="mb-1 flex items-center gap-1 text-[11px] font-medium not-italic text-foreground">
          <Volume2 className="h-3.5 w-3.5" />
          正在讲解
        </span>
      )}
      <span className="mr-1.5 inline-flex items-center rounded-md border border-border bg-white px-1.5 py-0.5 text-[11px] font-medium not-italic text-muted-foreground">
        老师念白
      </span>
      <span className="italic">{stripLatexForDisplay(text)}</span>
    </div>
  )
}
