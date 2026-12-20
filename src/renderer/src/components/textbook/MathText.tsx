import { useMemo, type ReactElement } from 'react'
import { InlineMath, BlockMath } from 'react-katex'
import 'katex/dist/katex.min.css'
import { cn } from '@renderer/lib/utils'

interface Props {
  text: string
  className?: string
}

// 将文本中的 $...$ / $$...$$ 渲染为 KaTeX 公式，其余按纯文本展示
export default function MathText({ text, className }: Props): ReactElement {
  const parts = useMemo(() => text.split(/(\$\$[\s\S]*?\$\$|\$[^$\n]*?\$)/g), [text])
  return (
    <span className={cn('whitespace-pre-wrap break-words', className)}>
      {parts.map((part, index) => {
        if (part.startsWith('$$') && part.endsWith('$$') && part.length > 4) {
          return <BlockMath key={index} math={part.slice(2, -2)} />
        }
        if (part.startsWith('$') && part.endsWith('$') && part.length > 2) {
          return <InlineMath key={index} math={part.slice(1, -1)} />
        }
        return <span key={index}>{part}</span>
      })}
    </span>
  )
}
