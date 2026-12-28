import type { ReactElement } from 'react'
import { Streamdown } from 'streamdown'
import 'streamdown/styles.css'
import { cn } from '@renderer/lib/utils'

interface Props {
  text: string
  className?: string
  // 流式正文：开启流式模式、逐词淡入与流式光标；默认（历史消息）不传任何额外参数，保持原有渲染
  streaming?: boolean
}

// 聊天消息与资料库文档预览统一使用 shadcn AI Elements 推荐的 Streamdown 渲染 Markdown
export default function Markdown({ text, className, streaming = false }: Props): ReactElement {
  return (
    <div className={cn('min-w-0 text-sm leading-relaxed text-foreground', className)}>
      <Streamdown
        {...(streaming
          ? {
              mode: 'streaming' as const,
              parseIncompleteMarkdown: true,
              animated: true,
              caret: 'block' as const,
              isAnimating: true,
            }
          : {})}
      >
        {text}
      </Streamdown>
    </div>
  )
}
