import type { ReactElement } from 'react'
import { GraduationCap, Loader2, MessageCircleQuestion, Volume2 } from 'lucide-react'
import Markdown from '../Markdown'
import ActionButton from '../common/ActionButton'
import ChatTrace from './ChatTrace'
import { cn } from '@renderer/lib/utils'
import { formatClock } from '@renderer/utils/time'
import type { TraceItem } from '@shared/schemas/agent.schema'

interface ChatMessageProps {
  role: 'user' | 'assistant'
  text: string
  createdAt?: number
  // 会话已绑定产物时，在每条 AI 回复气泡下显示“换个更通俗的方式讲讲”
  canSimplify?: boolean
  simplifyBusy?: boolean
  onSimplify?: (replyText: string) => void
  // AI 回复点读语音状态：loading=正在合成，playing=正在播放，空=未播放
  speakPhase?: 'loading' | 'playing' | null
  onSpeak?: () => void
  // 这条 AI 回复的思考过程（步骤 / 技能调用 / 思考内容），在气泡上方默认收起展示
  trace?: TraceItem[]
  traceMs?: number
  traceRunning?: boolean
}

// 单条对话消息：用户靠右浅色气泡，AI 老师带头像与白色纸片气泡
export default function ChatMessage({
  role,
  text,
  createdAt,
  canSimplify = false,
  simplifyBusy = false,
  onSimplify,
  speakPhase = null,
  onSpeak,
  trace,
  traceMs,
  traceRunning = false,
}: ChatMessageProps): ReactElement {
  if (role === 'user') {
    return (
      <div className="flex flex-col items-end gap-1">
        <div className="max-w-[85%] rounded-2xl rounded-tr-md border border-primary/15 bg-primary/[0.085] px-3.5 py-2.5 text-foreground">
          <Markdown
            text={text}
            className="[&_p:first-child]:mt-0 [&_p:last-child]:mb-0 [&_blockquote]:my-1.5 [&_blockquote]:max-h-40 [&_blockquote]:overflow-y-auto [&_blockquote]:rounded-md [&_blockquote]:bg-foreground/[0.05] [&_blockquote]:px-2.5 [&_blockquote]:py-1.5 [&_blockquote]:text-xs [&_blockquote]:text-muted-foreground"
          />
        </div>
        {createdAt && (
          <span className="px-1 text-[11px] leading-4 tabular-nums text-muted-foreground">
            {formatClock(createdAt)}
          </span>
        )}
      </div>
    )
  }

  const isPendingReply = text.trim() === '' || text === '我来看看…'
  const showSimplify = canSimplify && Boolean(onSimplify) && !isPendingReply
  const canSpeak = Boolean(onSpeak) && !isPendingReply
  const speakTitle =
    speakPhase === 'loading' ? '正在生成语音…' : speakPhase === 'playing' ? '停止播放' : '播放语音'

  return (
    <div className="flex items-start gap-2.5">
      <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary ring-1 ring-inset ring-primary/15 personal:rounded-lg">
        <GraduationCap className="h-4 w-4" />
      </div>
      <div className="group flex min-w-0 max-w-[85%] flex-col items-start gap-1">
        {trace && trace.length > 0 && (
          <ChatTrace items={trace} durationMs={traceMs} running={traceRunning} className="mb-0.5" />
        )}
        <div className="rounded-2xl rounded-tl-md border border-border/80 bg-card px-3.5 py-2.5 text-foreground shadow-[0_1px_2px_hsl(var(--foreground)/0.04)]">
          <Markdown text={text} className="[&_p:first-child]:mt-0 [&_p:last-child]:mb-0" />
        </div>
        <div className={cn('flex flex-wrap items-center gap-1.5', showSimplify && 'min-h-7')}>
          {showSimplify && (
            <span className="pointer-events-none opacity-0 transition-opacity duration-150 group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100">
              <ActionButton
                variant="ghost"
                size="sm"
                icon={<MessageCircleQuestion />}
                disabled={simplifyBusy}
                onClick={() => onSimplify?.(text)}
                className="!h-7 max-w-full py-0 text-xs font-normal text-muted-foreground hover:text-primary"
              >
                没听懂，换个更通俗的方式讲讲
              </ActionButton>
            </span>
          )}
          {canSpeak && (
            <button
              type="button"
              onClick={onSpeak}
              title={speakTitle}
              aria-label={speakTitle}
              className={cn(
                'inline-flex h-5 w-5 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-primary/10 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 personal:rounded-md',
                speakPhase === 'playing' && 'bg-primary/10 text-primary'
              )}
            >
              {speakPhase === 'loading' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : speakPhase === 'playing' ? (
                <Volume2 className="h-3.5 w-3.5 animate-pulse" />
              ) : (
                <Volume2 className="h-3.5 w-3.5" />
              )}
            </button>
          )}
          {createdAt && (
            <span className="px-1 text-[11px] leading-4 tabular-nums text-muted-foreground">
              {formatClock(createdAt)}
            </span>
          )}
        </div>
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
