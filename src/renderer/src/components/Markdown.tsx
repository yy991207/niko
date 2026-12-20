import { useMemo, type ReactElement } from 'react'
import { marked } from 'marked'
import { cn } from '@renderer/lib/utils'

interface Props {
  text: string
  className?: string
}

marked.setOptions({ breaks: true, gfm: true })

// 聊天消息统一用 markdown 渲染
export default function Markdown({ text, className }: Props): ReactElement {
  const html = useMemo(() => marked.parse(text) as string, [text])
  return (
    <div
      className={cn(
        'break-words text-sm leading-relaxed [&_p]:my-1 [&_ul]:my-1 [&_ol]:my-1 [&_li]:my-0.5 [&_h1]:text-base [&_h2]:text-base [&_h3]:text-sm [&_pre]:overflow-x-auto [&_pre]:rounded [&_pre]:bg-black/5 [&_pre]:p-2 [&_code]:rounded [&_code]:bg-black/5 [&_code]:px-1',
        className
      )}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  )
}
