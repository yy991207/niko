import { useLayoutEffect, useMemo, useRef, type ReactElement } from 'react'
import { marked } from 'marked'
import { cn } from '@renderer/lib/utils'
import { stripLatexForDisplay } from '@shared/utils/text'
import { createSafeMarkdownFragment } from '@renderer/utils/sanitizeMarkdownHtml'
import './Markdown.css'

interface Props {
  text: string
  className?: string
}

marked.setOptions({ breaks: true, gfm: true })

// 聊天消息与文档预览统一用 markdown 渲染，排版样式统一由 Markdown.css 控制
export default function Markdown({ text, className }: Props): ReactElement {
  const containerRef = useRef<HTMLDivElement>(null)
  // 去掉 $...$ 的美元符号，聊天区按纯文本 markdown 显示，不使用 LaTeX 渲染
  const html = useMemo(() => marked.parse(stripLatexForDisplay(text)) as string, [text])

  // 渲染前将解析后的 HTML 清洗成安全 DOM 挂到容器，避免直接使用 innerHTML 且流式更新不闪烁
  useLayoutEffect(() => {
    containerRef.current?.replaceChildren(createSafeMarkdownFragment(html))
  }, [html])

  return (
    <div
      ref={containerRef}
      className={cn('md-content break-words text-sm leading-relaxed text-foreground', className)}
    />
  )
}
