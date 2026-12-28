import type { ReactElement } from 'react'
import { Streamdown } from 'streamdown'
import 'streamdown/styles.css'
import { cn } from '@renderer/lib/utils'

interface Props {
  text: string
  className?: string
  // 流式正文：开启流式模式与流式光标；默认（历史消息）不传任何额外参数，保持原有渲染
  streaming?: boolean
}

// 聊天消息与资料库文档预览统一使用 shadcn AI Elements 推荐的 Streamdown 渲染 Markdown
export default function Markdown({ text, className, streaming = false }: Props): ReactElement {
  return (
    <div className={cn('min-w-0 text-sm leading-relaxed text-foreground', className)}>
      {/* 流式模式不再开启逐词淡入动画（animated）：它会为每个词排时间线并渲染占位块，
          高频重解析时旧动画块与新块叠加会导致内容重复、半透明残影与底部空白 */}
      <Streamdown
        {...(streaming
          ? {
              mode: 'streaming' as const,
              parseIncompleteMarkdown: true,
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
