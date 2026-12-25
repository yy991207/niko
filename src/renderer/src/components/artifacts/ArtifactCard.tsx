import { useEffect, useState, type ReactElement } from 'react'
import { ArrowUpRight, BookOpen, FileCode, FileText } from 'lucide-react'
import type { ArtifactDTO } from '@shared/schemas/ipc'
import { cn } from '@renderer/lib/utils'
import { formatClock, formatMonthDayTime } from '@renderer/utils/time'

interface Props {
  artifact: ArtifactDTO
  // 右侧预览当前是否正在展示这份产物
  open: boolean
  onOpen: () => void
}

const SNIPPET_MAX = 120

// 从 md 原文提取纯文本摘要：跳过代码块，去掉标题井号、强调、链接、表格竖线等标记
function mdToSnippet(md: string): string {
  return md
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s{0,3}>\s?/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/^\s*\d+\.\s+/gm, '')
    .replace(/^\s*\|?[\s:|-]+\|?\s*$/gm, ' ')
    .replace(/\|/g, ' ')
    .replace(/[*_`~]/g, '')
    .replace(/^\s*-{3,}\s*$/gm, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{2,}/g, '\n')
    .trim()
}

// 从 html 原文提取纯文本摘要：去掉脚本、样式与标签
function htmlToSnippet(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
}

// 按格式取卡片图标：md 文档、html 网页、讲义
function FormatIcon({ artifact }: { artifact: ArtifactDTO }): ReactElement {
  const className = 'h-4 w-4'
  if (artifact.kind === 'lesson') return <BookOpen className={className} />
  if (artifact.format === 'html') return <FileCode className={className} />
  return <FileText className={className} />
}

// 产物卡片：对话流里的文档入口（文件名 + 正文摘要 + 创建时间），点击在右侧打开预览
export default function ArtifactCard({ artifact, open, onOpen }: Props): ReactElement {
  const title = artifact.title || '未命名产物'
  const [snippet, setSnippet] = useState('')

  useEffect(() => {
    // 讲义没有原文正文，摘要用卡片数量代替
    if (artifact.kind === 'lesson') return
    let cancelled = false
    void (async () => {
      try {
        const detail =
          (artifact.path ? await window.tutorApi.readArtifactByPath(artifact.path) : null) ??
          (await window.tutorApi.getArtifact(artifact.id))
        if (cancelled || !detail) return
        const raw =
          detail.format === 'html' ? htmlToSnippet(detail.content) : mdToSnippet(detail.content)
        // 正文开头与文件名同名的标题不重复出现在摘要里
        const lines = raw.split('\n')
        const text =
          lines.length > 1 && lines[0].trim() === title.trim()
            ? lines.slice(1).join('\n').trim()
            : raw
        setSnippet(text.length > SNIPPET_MAX ? `${text.slice(0, SNIPPET_MAX)}…` : text)
      } catch {
        // 摘要加载失败时卡片只显示文件名与创建时间
      }
    })()
    return () => {
      cancelled = true
    }
  }, [artifact.id, artifact.path, artifact.kind, title])

  const fileName =
    artifact.kind === 'lesson'
      ? title
      : artifact.path?.split('/').pop() || `${title}.${artifact.format}`
  const body = artifact.kind === 'lesson' ? `共 ${artifact.block_count} 张卡片` : snippet
  const created = new Date(artifact.created_at)
  const now = new Date()
  const sameDay =
    created.getFullYear() === now.getFullYear() &&
    created.getMonth() === now.getMonth() &&
    created.getDate() === now.getDate()
  const createdText = sameDay
    ? formatClock(artifact.created_at)
    : formatMonthDayTime(artifact.created_at)

  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`打开产物：${title}`}
      title={open ? '正在预览这份产物' : '点击预览产物'}
      className={cn(
        'group flex w-full max-w-[320px] flex-col rounded-2xl border bg-white p-3.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30',
        open
          ? 'border-[#d0d0d0] bg-[#fafafa]'
          : 'border-border hover:border-[#d0d0d0] hover:bg-[#fafafa]'
      )}
    >
      <span className="flex items-center gap-2.5">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-muted text-foreground">
          <FormatIcon artifact={artifact} />
        </span>
        <span className="min-w-0 flex-1 truncate text-[13px] font-semibold leading-5 text-foreground">
          {fileName}
        </span>
      </span>
      <span
        className={cn(
          'mt-3 line-clamp-4 min-h-[72px] whitespace-pre-line text-[13px] leading-6',
          body ? 'text-foreground/80' : 'text-muted-foreground'
        )}
      >
        {body || ' '}
      </span>
      <span className="mt-3 flex items-center justify-between">
        <span className="text-[11px] leading-4 text-muted-foreground">创建时间：{createdText}</span>
        <span className="flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground transition-colors group-hover:text-foreground">
          <ArrowUpRight className="h-3.5 w-3.5" />
        </span>
      </span>
    </button>
  )
}
