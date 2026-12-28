import type { ReactElement } from 'react'
import { Streamdown } from 'streamdown'
import 'streamdown/styles.css'
import { cn } from '@renderer/lib/utils'

interface Props {
  text: string
  className?: string
}

// 聊天消息与资料库文档预览统一使用 shadcn AI Elements 推荐的 Streamdown 渲染 Markdown
export default function Markdown({ text, className }: Props): ReactElement {
  return (
    <div className={cn('min-w-0 text-sm leading-relaxed text-foreground', className)}>
      <Streamdown>{text}</Streamdown>
    </div>
  )
}
