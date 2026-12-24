import {
  useLayoutEffect,
  useRef,
  type KeyboardEvent,
  type ReactElement,
  type RefObject,
} from 'react'
import { Loader2, Send } from 'lucide-react'
import { Textarea } from '../ui/textarea'
import { GlassButton } from '../liquid-glass/glass-button'
import { GlassCard } from '../liquid-glass/glass-card'
import { cn } from '@renderer/lib/utils'
import ChatModelMenu from './ChatModelMenu'

interface Props {
  value: string
  onChange: (value: string) => void
  onSend: () => void
  sending?: boolean
  streaming?: boolean
  placeholder: string
  hint?: string
  maxLength?: number
  accentClassName?: string
  textareaRef?: RefObject<HTMLTextAreaElement | null>
  // 当前聊天会话 id：模型选择器按会话记住选中的模型；没有会话时只改全局当前模型
  sessionId?: string | null
}

const DEFAULT_MAX_LENGTH = 500
const MAX_TEXTAREA_HEIGHT = 132

// 对话输入框：圆角容器 + 自动增高 + 输入法回车保护 + 字数上限提示
export default function ChatComposer({
  value,
  onChange,
  onSend,
  sending = false,
  streaming = false,
  placeholder,
  hint = 'Enter 发送 · Shift+Enter 换行',
  maxLength = DEFAULT_MAX_LENGTH,
  accentClassName = 'bg-[#226758] text-white',
  textareaRef,
  sessionId = null,
}: Props): ReactElement {
  const innerRef = useRef<HTMLTextAreaElement | null>(null)

  useLayoutEffect(() => {
    const el = innerRef.current
    if (!el) return
    el.style.height = 'auto'
    const nextHeight = Math.min(el.scrollHeight, MAX_TEXTAREA_HEIGHT)
    el.style.height = `${nextHeight}px`
    el.style.overflowY = el.scrollHeight > MAX_TEXTAREA_HEIGHT ? 'auto' : 'hidden'
  }, [value])

  const setRefs = (el: HTMLTextAreaElement | null): void => {
    innerRef.current = el
    if (textareaRef) textareaRef.current = el
  }

  const canSend = Boolean(value.trim()) && !sending && !streaming

  const triggerSend = (): void => {
    if (!canSend) return
    onSend()
    innerRef.current?.focus()
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key !== 'Enter' || event.shiftKey) return
    // 中文输入法组合态下回车用于选词，不触发发送
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
    event.preventDefault()
    triggerSend()
  }

  const showCounter = value.length >= maxLength * 0.8
  const hintText = streaming ? 'AI 回复中，可以先写下一条…' : hint

  return (
    <div className="mx-auto w-full max-w-2xl">
      <GlassCard
        tint={0.78}
        blur={4}
        className={cn(
          'rounded-2xl border border-white/60 transition-[border-color,box-shadow] focus-within:border-primary/45 focus-within:shadow-[0_0_0_4px_hsl(var(--primary)/0.1)] personal:rounded-xl'
        )}
      >
        <Textarea
          ref={setRefs}
          value={value}
          rows={1}
          maxLength={maxLength}
          onChange={(event) => onChange(event.target.value.slice(0, maxLength))}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          className="max-h-[132px] min-h-[46px] resize-none border-0 bg-transparent px-3.5 pb-1 pt-3 text-sm leading-6 shadow-none focus-visible:border-0 focus-visible:ring-0"
        />
        <div className="flex items-center justify-between gap-2 px-2.5 pb-2">
          <div className="flex min-w-0 items-center gap-2 pl-1">
            <span className="truncate text-[11px] leading-4 text-muted-foreground/90">
              {hintText}
            </span>
            {showCounter && (
              <span
                className={cn(
                  'shrink-0 text-[11px] leading-4 tabular-nums',
                  value.length >= maxLength ? 'text-destructive' : 'text-warning'
                )}
              >
                {value.length}/{maxLength}
              </span>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <ChatModelMenu sessionId={sessionId} />
            <GlassButton
              type="button"
              size="sm"
              material="tinted"
              onClick={triggerSend}
              disabled={!canSend}
              aria-label="发送"
              icon={sending ? <Loader2 className="animate-spin" /> : <Send />}
              iconPosition="start"
              className={`shrink-0 ${accentClassName}`}
            >
              发送
            </GlassButton>
          </div>
        </div>
      </GlassCard>
    </div>
  )
}
