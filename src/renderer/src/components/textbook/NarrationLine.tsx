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
        'rounded-lg border border-dashed px-3 py-2 text-sm italic text-muted-foreground transition-colors',
        active && 'border-amber-300 bg-amber-50 text-amber-800 ring-1 ring-amber-300'
      )}
    >
      {active && (
        <span className="mb-1 flex items-center gap-1 text-xs not-italic text-amber-700">
          <Volume2 className="h-3.5 w-3.5" />
          正在讲解
        </span>
      )}
      <span className="mr-1 not-italic font-semibold">老师念白：</span>
      {stripLatexForDisplay(text)}
    </div>
  )
}
