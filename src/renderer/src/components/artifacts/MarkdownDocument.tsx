import type { ReactElement } from 'react'
import type { ArtifactDetailDTO } from '@shared/schemas/ipc'
import { cn } from '@renderer/lib/utils'
import Markdown from '../Markdown'

interface Props {
  detail: ArtifactDetailDTO
  className?: string
}

// Markdown 文档预览：正文直接复用会话消息的 Markdown 渲染组件，保证资料库与会话观感一致
export default function MarkdownDocument({ detail, className }: Props): ReactElement {
  return (
    <div className={cn('min-h-0 min-w-0 flex-1 overflow-y-auto bg-background', className)}>
      <article className="mx-auto w-full max-w-[760px] px-10 pb-24 pt-6">
        <Markdown text={detail.content} />
      </article>
    </div>
  )
}
