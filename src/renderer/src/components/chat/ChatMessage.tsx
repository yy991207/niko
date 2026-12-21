import type { ReactElement } from 'react'
import { GraduationCap } from 'lucide-react'
import Markdown from '../Markdown'

function formatClock(timestamp?: number): string {
  if (!timestamp) return ''
  const date = new Date(timestamp)
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`
}

interface ChatMessageProps {
  role: 'user' | 'assistant'
  text: string
  createdAt?: number
}

// 单条对话消息：用户靠右浅色气泡，AI 老师带头像与白色纸片气泡
export default function ChatMessage({
  role,
  text,
  createdAt,
}: ChatMessageProps): ReactElement {
  if (role === 'user') {
    return (
      <div className="flex flex-col items-end gap-1">
        <div className="max-w-[85%] rounded-2xl rounded-tr-md border border-primary/15 bg-primary/[0.085] px-3.5 py-2.5 text-foreground">
          <Markdown text={text} className="[&_p:first-child]:mt-0 [&_p:last-child]:mb-0" />
        </div>
        {createdAt && (
          <span className="px-1 text-[11px] leading-4 tabular-nums text-muted-foreground">
            {formatClock(createdAt)}
          </span>
        )}
      </div>
    )
  }

  return (
    <div className="flex items-start gap-2.5">
      <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary ring-1 ring-inset ring-primary/15 personal:rounded-lg">
        <GraduationCap className="h-4 w-4" />
      </div>
      <div className="flex min-w-0 max-w-[85%] flex-col items-start gap-1">
        <div className="rounded-2xl rounded-tl-md border border-border/80 bg-card px-3.5 py-2.5 text-foreground shadow-[0_1px_2px_hsl(var(--foreground)/0.04)]">
          <Markdown text={text} className="[&_p:first-child]:mt-0 [&_p:last-child]:mb-0" />
        </div>
        {createdAt && (
          <span className="px-1 text-[11px] leading-4 tabular-nums text-muted-foreground">
            {formatClock(createdAt)}
          </span>
        )}
      </div>
    </div>
  )
}

// AI 思考/生成中的等待态：头像 + 三点动效 + 状态文字
export function ChatTyping({ label }: { label: string }): ReactElement {
  return (
    <div className="flex items-start gap-2.5">
      <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary ring-1 ring-inset ring-primary/15 personal:rounded-lg">
        <GraduationCap className="h-4 w-4" />
      </div>
      <div className="flex items-center gap-2.5 rounded-2xl rounded-tl-md border border-border/80 bg-card px-3.5 py-2.5 shadow-[0_1px_2px_hsl(var(--foreground)/0.04)]">
        <span className="flex items-center gap-1">
          <span className="typing-dot" />
          <span className="typing-dot" />
          <span className="typing-dot" />
        </span>
        <span className="text-xs leading-5 text-muted-foreground">{label}</span>
      </div>
    </div>
  )
}
