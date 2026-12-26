import { useEffect, useRef, useState, type ReactElement } from 'react'
import {
  Check,
  Copy,
  FileText,
  ImageIcon,
  Loader2,
  Pencil,
  RefreshCw,
  ThumbsDown,
  ThumbsUp,
  Volume2,
} from 'lucide-react'
import Markdown from '../Markdown'
import A2uiBlock from '../a2ui/A2uiBlock'
import { splitA2uiSegments, type A2uiActionPayload } from '@renderer/utils/a2ui'
import ChatTrace from './ChatTrace'
import { cn } from '@renderer/lib/utils'
import { parseChatMessageAttachments } from '@renderer/utils/chatAttachments'
import ImageLightbox from './ImageLightbox'
import type { ChatImageMeta } from '@shared/schemas/ipc'
import {
  Attachment,
  AttachmentContent,
  AttachmentDescription,
  AttachmentMedia,
  AttachmentTitle,
} from '../ui/attachment'
import { formatClock } from '@renderer/utils/time'
import type { TraceItem } from '@shared/schemas/agent.schema'
import { Message, MessageContent, MessageFooter } from '../ui/message'
import { Bubble, BubbleContent } from '../ui/bubble'
import { Button } from '../ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'

type FeedbackValue = 'like' | 'dislike' | null

interface ChatMessageProps {
  messageId: string
  role: 'user' | 'assistant'
  text: string
  createdAt?: number
  // 用户消息附带的图片（点击查看大图）
  images?: ChatImageMeta[]
  // AI 回复点读语音状态：loading=正在合成，playing=正在播放，空=未播放
  speakPhase?: 'loading' | 'playing' | null
  onSpeak?: () => void
  // 这条 AI 回复的思考过程（步骤 / 思考内容），在正文上方默认收起展示
  trace?: TraceItem[]
  traceMs?: number
  traceRunning?: boolean
  // 消息操作：编辑用户消息 / 重试 AI 回复 / 生成中禁用操作
  actionsBusy?: boolean
  // 编辑时连同消息 id 一起交给上层，用于按目标消息截断并重发
  onEdit?: (text: string, messageId: string) => void
  onRetry?: () => void
  // A2UI 界面交互（如点击提交按钮）：把动作交给上层发送给模型
  onA2uiAction?: (action: A2uiActionPayload) => void
  // 操作行（时间/复制/朗读/赞踩/重试）延后渲染：由上层放到产物卡片下方
  deferActions?: boolean
}

// AI Elements MessageAction：消息底部的小图标操作按钮 + Tooltip
function MessageAction({
  label,
  active = false,
  className,
  children,
  ...props
}: React.ComponentProps<typeof Button> & { label: string; active?: boolean }): ReactElement {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={label}
          title={label}
          className={cn(
            'h-7 w-7 rounded-md text-muted-foreground hover:text-foreground',
            active && 'bg-accent text-foreground',
            className
          )}
          {...props}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>
        <p>{label}</p>
      </TooltipContent>
    </Tooltip>
  )
}

// 读取本地保存的点赞/点踩状态（按消息 id 持久化）
function readFeedback(messageId: string): FeedbackValue {
  const saved = localStorage.getItem(`chat.feedback.${messageId}`)
  return saved === 'like' || saved === 'dislike' ? saved : null
}

// 单条对话消息（AI Elements Message + Bubble 模式）：用户靠右浅灰气泡，AI 为无气泡正文 + 底部操作栏
export default function ChatMessage({
  messageId,
  role,
  text,
  createdAt,
  images,
  speakPhase = null,
  onSpeak,
  trace,
  traceMs,
  traceRunning = false,
  actionsBusy = false,
  onEdit,
  onRetry,
  onA2uiAction,
  deferActions = false,
}: ChatMessageProps): ReactElement {
  const [copied, setCopied] = useState(false)
  const [previewImage, setPreviewImage] = useState<{ src: string; title: string } | null>(null)
  const copiedTimer = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (copiedTimer.current) window.clearTimeout(copiedTimer.current)
    }
  }, [])

  // 复制消息正文到剪贴板，图标短暂变为勾选态
  const handleCopy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      if (copiedTimer.current) window.clearTimeout(copiedTimer.current)
      copiedTimer.current = window.setTimeout(() => setCopied(false), 1600)
    } catch {
      // 剪贴板不可用时忽略
    }
  }

  // 从本地数据库读取已发送图片原图并打开大图查看器
  const handleOpenImage = async (image: ChatImageMeta): Promise<void> => {
    try {
      const src = await window.tutorApi.getChatImage(image.id)
      if (src) setPreviewImage({ src, title: image.name })
    } catch {
      // 读取失败时忽略
    }
  }

  if (role === 'user') {
    const { body, attachments } = parseChatMessageAttachments(text)
    return (
      <Message align="end">
        <MessageContent className="items-end gap-1.5">
          <Bubble align="end" variant="muted">
            <BubbleContent>
              {body && (
                <Markdown
                  text={body}
                  className="[&_p:first-child]:mt-0 [&_p:last-child]:mb-0 [&_blockquote]:my-1.5 [&_blockquote]:max-h-40 [&_blockquote]:overflow-y-auto [&_blockquote]:rounded-md [&_blockquote]:bg-background/60 [&_blockquote]:px-2.5 [&_blockquote]:py-1.5 [&_blockquote]:text-xs [&_blockquote]:text-muted-foreground"
                />
              )}
              {attachments.length > 0 && (
                <div className={cn('flex max-w-full flex-wrap gap-2', body && 'mt-2')}>
                  {attachments.map((attachment, index) => {
                    const imageMeta = attachment.isImage
                      ? images?.find((meta) => meta.name === attachment.name)
                      : undefined
                    const canPreview = Boolean(imageMeta)
                    return (
                      <Attachment
                        key={`${attachment.name}-${index}`}
                        size="sm"
                        className="max-w-[240px] bg-background/60"
                      >
                        <AttachmentMedia
                          variant={attachment.isImage ? 'image' : 'icon'}
                          className={cn(canPreview && 'cursor-zoom-in')}
                          role={canPreview ? 'button' : undefined}
                          tabIndex={canPreview ? 0 : undefined}
                          aria-label={canPreview ? `查看大图 ${attachment.name}` : undefined}
                          title={canPreview ? '点击查看大图' : undefined}
                          onClick={imageMeta ? () => void handleOpenImage(imageMeta) : undefined}
                          onKeyDown={
                            imageMeta
                              ? (event) => {
                                  if (event.key === 'Enter' || event.key === ' ') {
                                    event.preventDefault()
                                    void handleOpenImage(imageMeta)
                                  }
                                }
                              : undefined
                          }
                        >
                          {attachment.isImage ? <ImageIcon /> : <FileText />}
                        </AttachmentMedia>
                        <AttachmentContent
                          className={cn(canPreview && 'cursor-zoom-in')}
                          role={canPreview ? 'button' : undefined}
                          tabIndex={canPreview ? 0 : undefined}
                          aria-label={canPreview ? `查看大图 ${attachment.name}` : undefined}
                          title={canPreview ? '点击查看大图' : undefined}
                          onClick={imageMeta ? () => void handleOpenImage(imageMeta) : undefined}
                          onKeyDown={
                            imageMeta
                              ? (event) => {
                                  if (event.key === 'Enter' || event.key === ' ') {
                                    event.preventDefault()
                                    void handleOpenImage(imageMeta)
                                  }
                                }
                              : undefined
                          }
                        >
                          <AttachmentTitle>{attachment.name}</AttachmentTitle>
                          <AttachmentDescription>
                            {attachment.isImage ? `图片 · ${attachment.sizeLabel}` : attachment.sizeLabel}
                          </AttachmentDescription>
                        </AttachmentContent>
                      </Attachment>
                    )
                  })}
                </div>
              )}
            </BubbleContent>
          </Bubble>
          {previewImage && (
            <ImageLightbox
              src={previewImage.src}
              title={previewImage.title}
              open
              onOpenChange={(open) => !open && setPreviewImage(null)}
            />
          )}
          <MessageFooter className="justify-end">
            {createdAt && (
              <span className="px-1 text-xs tabular-nums text-muted-foreground">
                {formatClock(createdAt)}
              </span>
            )}
            <MessageAction label="复制" onClick={() => void handleCopy()}>
              {copied ? <Check /> : <Copy />}
            </MessageAction>
            {onEdit && (
              <MessageAction label="编辑" onClick={() => onEdit(text, messageId)}>
                <Pencil />
              </MessageAction>
            )}
          </MessageFooter>
        </MessageContent>
      </Message>
    )
  }

  return (
    <Message>
      <MessageContent className="gap-2">
        {trace && trace.length > 0 && (
          <ChatTrace
            items={trace}
            durationMs={traceMs}
            running={traceRunning}
            traceKey={messageId}
            className="mb-1"
          />
        )}
        <div className="min-w-0 text-sm leading-relaxed text-foreground">
          {/* 正文按 a2ui 围栏分段：普通文本走 markdown，A2UI 块走原生组件渲染 */}
          {splitA2uiSegments(text).map((segment, index) =>
            segment.type === 'a2ui' ? (
              <A2uiBlock key={index} code={segment.content} closed={segment.closed} onAction={onA2uiAction} />
            ) : (
              <Markdown
                key={index}
                text={segment.content}
                className="[&_p:first-child]:mt-0 [&_p:last-child]:mb-0"
              />
            )
          )}
        </div>
        {!deferActions && (
          <ChatMessageActions
            messageId={messageId}
            text={text}
            createdAt={createdAt}
            speakPhase={speakPhase}
            onSpeak={onSpeak}
            onRetry={onRetry}
            actionsBusy={actionsBusy}
          />
        )}
      </MessageContent>
    </Message>
  )
}

interface ChatMessageActionsProps {
  messageId: string
  text: string
  createdAt?: number
  speakPhase?: 'loading' | 'playing' | null
  onSpeak?: () => void
  onRetry?: () => void
  actionsBusy?: boolean
}

// AI 回复底部操作行：时间 / 复制 / 朗读 / 赞踩 / 重试。单独导出，便于放到产物卡片下方渲染
export function ChatMessageActions({
  messageId,
  text,
  createdAt,
  speakPhase = null,
  onSpeak,
  onRetry,
  actionsBusy = false,
}: ChatMessageActionsProps): ReactElement {
  const [copied, setCopied] = useState(false)
  const [feedback, setFeedback] = useState<FeedbackValue>(() => readFeedback(messageId))
  const copiedTimer = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (copiedTimer.current) window.clearTimeout(copiedTimer.current)
    }
  }, [])

  // 复制消息正文到剪贴板，图标短暂变为勾选态
  const handleCopy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      if (copiedTimer.current) window.clearTimeout(copiedTimer.current)
      copiedTimer.current = window.setTimeout(() => setCopied(false), 1600)
    } catch {
      // 剪贴板不可用时忽略
    }
  }

  // 点赞 / 点踩：再次点击同一项取消，状态记入 localStorage
  const toggleFeedback = (next: 'like' | 'dislike'): void => {
    const value = feedback === next ? null : next
    setFeedback(value)
    if (value) localStorage.setItem(`chat.feedback.${messageId}`, value)
    else localStorage.removeItem(`chat.feedback.${messageId}`)
  }

  const isPendingReply = text.trim() === '' || text === '我来看看…'
  const canSpeak = Boolean(onSpeak) && !isPendingReply
  const speakTitle =
    speakPhase === 'loading' ? '正在生成语音…' : speakPhase === 'playing' ? '停止播放' : '播放语音'

  return (
        <MessageFooter>
          {createdAt && (
            <span className="px-1 text-xs tabular-nums text-muted-foreground">
              {formatClock(createdAt)}
            </span>
          )}
          <MessageAction label="复制" onClick={() => void handleCopy()}>
            {copied ? <Check /> : <Copy />}
          </MessageAction>
          {canSpeak && (
            <MessageAction label={speakTitle} onClick={onSpeak}>
              {speakPhase === 'loading' ? (
                <Loader2 className="animate-spin" />
              ) : (
                <Volume2 className={cn(speakPhase === 'playing' && 'animate-pulse')} />
              )}
            </MessageAction>
          )}
          <MessageAction
            label="赞"
            active={feedback === 'like'}
            aria-pressed={feedback === 'like'}
            onClick={() => toggleFeedback('like')}
          >
            <ThumbsUp className={feedback === 'like' ? 'fill-current' : undefined} />
          </MessageAction>
          <MessageAction
            label="踩"
            active={feedback === 'dislike'}
            aria-pressed={feedback === 'dislike'}
            onClick={() => toggleFeedback('dislike')}
          >
            <ThumbsDown className={feedback === 'dislike' ? 'fill-current' : undefined} />
          </MessageAction>
          {onRetry && (
            <MessageAction label="重试" disabled={actionsBusy} onClick={onRetry}>
              <RefreshCw />
            </MessageAction>
          )}
        </MessageFooter>
  )
}

// AI 思考/生成中的等待态：三点动效 + 状态文字（AI Elements Message 结构，无头像、无气泡）
export function ChatTyping({ label }: { label: string }): ReactElement {
  return (
    <Message>
      <MessageContent>
        <div className="flex items-center gap-2.5 text-sm text-muted-foreground">
          <span className="flex items-center gap-1">
            <span className="typing-dot" />
            <span className="typing-dot" />
            <span className="typing-dot" />
          </span>
          <span className="text-xs leading-5">{label}</span>
        </div>
      </MessageContent>
    </Message>
  )
}
