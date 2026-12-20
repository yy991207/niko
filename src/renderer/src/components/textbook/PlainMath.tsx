import type { ReactElement } from 'react'
import { cn } from '@renderer/lib/utils'
import { stripLatexForDisplay } from '@shared/utils/text'

interface Props {
  text: string
  className?: string
}

// 右侧卡片文字：数据里的 $...$ 只作为标记，去掉后以固定样式显示，不使用 LaTeX 渲染
export default function PlainMath({ text, className }: Props): ReactElement {
  return (
    <span className={cn('whitespace-pre-wrap break-words font-mono text-[0.95em]', className)}>
      {stripLatexForDisplay(text)}
    </span>
  )
}
