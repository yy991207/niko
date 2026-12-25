import { useMemo, type ReactElement } from 'react'
import { marked } from 'marked'
import type { ArtifactDetailDTO } from '@shared/schemas/ipc'
import { stripLatexForDisplay } from '@shared/utils/text'
import { cn } from '@renderer/lib/utils'
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '../ui/breadcrumb'
import { Separator } from '../ui/separator'

interface Props {
  detail: ArtifactDetailDTO
  // 面包屑根级名称；不传则不显示面包屑（学习页预览面板没有资料库这一层）
  breadcrumbRoot?: string
  className?: string
}

// 去掉正文开头与文档标题同名的一级标题，避免大标题下面再重复一行同样的标题
function stripDuplicateHeading(content: string, title: string): string {
  const match = content.match(/^\s*#\s+([^\n]+)\n?/)
  if (!match) return content
  const heading = match[1].replace(/[*_`]/g, '').trim()
  return heading === title.trim() ? content.slice(match[0].length) : content
}

// 文档标题：优先产物标题，没有时退回正文第一个一级标题
function resolveTitle(detail: ArtifactDetailDTO): string {
  const title = detail.title?.trim()
  if (title) return title
  const match = detail.content.match(/^\s*#\s+([^\n]+)/)
  const heading = match ? match[1].replace(/[*_`]/g, '').trim() : ''
  return heading || '未命名文档'
}

// Markdown 文档预览：白底阅读页，面包屑 + 大标题 + 正文，正文样式见 index.css 的 .doc-prose
export default function MarkdownDocument({
  detail,
  breadcrumbRoot,
  className,
}: Props): ReactElement {
  const title = resolveTitle(detail)
  const fileName = detail.path?.split('/').pop() || `${title}.md`
  // 文档按标准 Markdown 解析（不把段内换行当 <br>），避免模型折行破坏段落
  const html = useMemo(() => {
    const source = stripDuplicateHeading(detail.content, title)
    return marked.parse(stripLatexForDisplay(source), {
      gfm: true,
      breaks: false,
      async: false,
    }) as string
  }, [detail.content, title])

  return (
    <div className={cn('min-h-0 min-w-0 flex-1 overflow-y-auto bg-white', className)}>
      <article className="mx-auto w-full max-w-[760px] px-10 pb-24 pt-4">
        {breadcrumbRoot && (
          <Breadcrumb className="mb-6">
            <BreadcrumbList className="gap-1.5 text-[12px] sm:gap-1.5">
              <BreadcrumbItem>
                <span className="text-muted-foreground">{breadcrumbRoot}</span>
              </BreadcrumbItem>
              <BreadcrumbSeparator className="[&>svg]:size-3 [&>svg]:text-muted-foreground/70" />
              <BreadcrumbItem className="min-w-0">
                <BreadcrumbPage
                  className="truncate text-[12px] font-normal text-muted-foreground"
                  title={fileName}
                >
                  {fileName}
                </BreadcrumbPage>
              </BreadcrumbItem>
            </BreadcrumbList>
          </Breadcrumb>
        )}
        <h1 className="text-[28px] font-semibold leading-[1.25] tracking-[-0.02em] text-foreground">
          {title}
        </h1>
        <Separator className="mb-7 mt-5" />
        <div className="doc-prose" dangerouslySetInnerHTML={{ __html: html }} />
      </article>
    </div>
  )
}
