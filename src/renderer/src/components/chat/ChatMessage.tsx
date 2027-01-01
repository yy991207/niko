import { useEffect, useRef, useState, type ReactElement } from 'react'
import {
  Check,
  Copy,
  Ellipsis,
  GitBranch,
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
import ChatTimeline from './ChatTimeline'
import { cn } from '@renderer/lib/utils'
import { isAbsoluteLocalPath, parseChatMessageAttachments } from '@renderer/utils/chatAttachments'
import LocalFileOpenMenu from './LocalFileOpenMenu'
import ImageLightbox from './ImageLightbox'
import CompactMessageCard from './CompactMessageCard'
import { attachmentKindOf } from '@renderer/utils/attachmentKind'
import { loadChatImage, type ChatImageItem } from '@renderer/utils/chatImageCache'
import {
  Attachment,
  AttachmentContent,
  AttachmentDescription,
  AttachmentMedia,
  AttachmentTitle,
} from '../ui/attachment'
import { formatClock } from '@renderer/utils/time'
import type { ChatTimelineItem, TraceItem } from '@shared/schemas/agent.schema'
import { Message, MessageContent, MessageFooter } from '../ui/message'
import { Bubble, BubbleContent } from '../ui/bubble'
import { Button } from '../ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu'
import { THINKING_LEVELS } from '@shared/schemas/settings.schema'

type FeedbackValue = 'like' | 'dislike' | null

interface ChatMessageProps {
  messageId: string
  role: 'user' | 'assistant'
  // compact：/compact 气泡与压缩结果卡片，不走普通正文渲染
  kind?: 'text' | 'artifact' | 'compact'
  text: string
  createdAt?: number
  // 用户消息附带的图片（点击查看大图），与附件清单中的图片项按出现顺序对应
  images?: ChatImageItem[]
  // AI 回复点读语音状态：loading=正在合成，playing=正在播放，空=未播放
  speakPhase?: 'loading' | 'playing' | null
  onSpeak?: () => void
  // 这条 AI 回复的思考过程（步骤 / 思考内容），旧消息兼容展示
  trace?: TraceItem[]
  // 这条 AI 回复的时间线：正文文本段与思考/工具日志按发生顺序交错
  timeline?: ChatTimelineItem[]
  // 思考面板展开态持久化 key，实时面板传入 liveTraceKey，落库消息默认用 messageId
  traceKey?: string
  traceMs?: number
  // 本条 AI 回复的首字延迟与输出速度统计
  ttftMs?: number
  outputTokens?: number
  durationMs?: number
  // 本条 AI 回复所使用的模型显示名称
  modelName?: string
  // 本条 AI 回复所使用的思考等级
  thinkingLevel?: string
  traceRunning?: boolean
  // 消息操作：编辑用户消息 / 重试 AI 回复 / 生成中禁用操作
  actionsBusy?: boolean
  // 编辑时连同消息 id 与图片一起交给上层，用于回填输入框并按目标消息截断重发
  onEdit?: (text: string, messageId: string, images?: ChatImageItem[]) => void
  onRetry?: () => void
  // 分支：以这条 AI 回复为界复制历史创建新会话（仅 AI 回复操作行展示）
  onBranch?: (messageId: string) => void
  // A2UI 界面交互（如点击提交按钮）：把动作交给上层发送给模型
  onA2uiAction?: (action: A2uiActionPayload) => void
  // 操作行（时间/复制/朗读/赞踩/重试）延后渲染：由上层放到产物卡片下方
  deferActions?: boolean
  // 压缩进行中状态文案（来自 Pi 压缩事件）
  compactStatus?: string | null
  // 压缩前真实上下文占用，用于压缩中卡片展示
  contextTokens?: number | null
  contextWindow?: number
  // 可点击在右侧预览的资料库文档文件名集合与回调
  previewableAttachments?: Set<string>
  onPreviewArtifact?: (fileName: string) => void
  // 点击本地附件时用系统默认程序打开
  onOpenLocalFile?: (path: string) => void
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

// 已发送用户消息中的图片缩略图：优先用本地预览地址，否则从图片缓存异步加载原图
function ChatImageThumbnail({
  image,
  fallbackName,
  path,
  onOpen,
}: {
  image?: ChatImageItem
  fallbackName: string
  // 本机绝对路径（有值时右上角提供打开方式下拉）
  path?: string
  onOpen: (src: string, title: string) => void
}): ReactElement {
  const directSrc = image?.previewUrl ?? null
  const imageId = image?.id
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null)

  useEffect(() => {
    if (directSrc || !imageId) return
    let cancelled = false
    setLoadedSrc(null)
    void loadChatImage(imageId).then((url) => {
      if (!cancelled) setLoadedSrc(url)
    })
    return () => {
      cancelled = true
    }
  }, [imageId, directSrc])

  const src = directSrc ?? loadedSrc
  // 加载中（或图片缺失）显示固定尺寸占位块，避免缩略图出现时布局跳动
  if (!src) {
    return <div className="size-[120px] shrink-0 rounded-lg bg-muted" aria-hidden="true" />
  }
  const title = fallbackName || image?.name || '查看图片'
  return (
    <div className="relative size-[120px] shrink-0">
      <button
        type="button"
        title="点击查看大图"
        aria-label="点击查看大图"
        className="size-full cursor-zoom-in overflow-hidden rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onClick={() => onOpen(src, title)}
      >
        <img
          src={src}
          alt={title}
          draggable={false}
          className="block size-full rounded-lg object-cover"
        />
      </button>
      {path && <LocalFileOpenMenu path={path} variant="image" />}
    </div>
  )
}

// 单条对话消息（AI Elements Message + Bubble 模式）：用户靠右浅灰气泡，AI 为无气泡正文 + 底部操作栏
export default function ChatMessage({
  messageId,
  role,
  kind = 'text',
  text,
  createdAt,
  images,
  speakPhase = null,
  onSpeak,
  trace,
  timeline,
  traceKey,
  traceMs,
  ttftMs,
  outputTokens,
  durationMs,
  modelName,
  thinkingLevel,
  traceRunning = false,
  actionsBusy = false,
  onEdit,
  onRetry,
  onBranch,
  onA2uiAction,
  deferActions = false,
  compactStatus,
  contextTokens,
  contextWindow,
  previewableAttachments,
  onPreviewArtifact,
  onOpenLocalFile,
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

  if (kind === 'compact') {
    // 压缩记录：用户侧为 /compact 气泡（不可编辑），AI 侧为压缩结果卡片（空内容表示压缩进行中）
    if (role === 'user') {
      return (
        <Message align="end">
          <MessageContent className="items-end gap-1.5">
            <Bubble align="end" variant="muted">
              <BubbleContent>
                <span className="text-sm text-foreground">{text}</span>
              </BubbleContent>
            </Bubble>
            {createdAt && (
              <MessageFooter className="justify-end">
                <span className="px-1 text-xs tabular-nums text-muted-foreground">
                  {formatClock(createdAt)}
                </span>
              </MessageFooter>
            )}
          </MessageContent>
        </Message>
      )
    }
    return (
      <Message>
        <MessageContent>
          <CompactMessageCard
            text={text}
            statusText={compactStatus}
            contextTokens={contextTokens}
            contextWindow={contextWindow}
          />
        </MessageContent>
      </Message>
    )
  }

  if (role === 'user') {
    const { body, attachments } = parseChatMessageAttachments(text)
    const openPreview = (src: string, title: string): void => setPreviewImage({ src, title })
    // 图片元数据为准：有 images 就渲染缩略图（兼容旧消息里图片名缺扩展名、清单识别不到图片的情况）；
    // 没拿到元数据的图片附件与非图片附件仍按文件条目展示
    const imageMetas = images ?? []
    const imageAttachments = attachments.filter((item) => item.isImage)
    const fallbackAttachments = [
      ...imageAttachments.slice(imageMetas.length),
      ...attachments.filter((item) => !item.isImage),
    ]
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
              {(imageMetas.length > 0 || fallbackAttachments.length > 0) && (
                // 图片/附件统一单行横向滚动：多图不换行，超出时可左右滑动查看
                <div
                  className={cn(
                    'flex max-w-full flex-nowrap items-center gap-2 overflow-x-auto pb-1 [scrollbar-width:thin]',
                    body && 'mt-2'
                  )}
                >
                  {imageMetas.map((imageMeta, index) => {
                    // 清单里对应图片的本机路径（有值才能选择打开方式）
                    const rawPath = imageAttachments[index]?.path
                    return (
                      <ChatImageThumbnail
                        key={`${imageMeta.id}-${index}`}
                        image={imageMeta}
                        fallbackName={imageAttachments[index]?.name ?? imageMeta.name}
                        path={isAbsoluteLocalPath(rawPath) ? rawPath : undefined}
                        onOpen={openPreview}
                      />
                    )
                  })}
                  {fallbackAttachments.map((attachment, index) => {
                    // 非图片附件按格式渲染对应图标与类型名（PDF / Word / 表格等）
                    const kind = attachmentKindOf(attachment.name)
                    const KindIcon = kind.icon
                    // 资料库附件走右侧预览，本地附件走系统默认程序打开
                    const canPreview =
                      !attachment.isImage &&
                      Boolean(previewableAttachments?.has(attachment.name)) &&
                      Boolean(onPreviewArtifact)
                    // 仅本机绝对路径可用系统默认程序打开，排除资料库虚拟路径（artifacts/...）
                    const canOpenLocal =
                      !attachment.isImage &&
                      !canPreview &&
                      isAbsoluteLocalPath(attachment.path) &&
                      Boolean(onOpenLocalFile)
                    const clickable = canPreview || canOpenLocal
                    const handleOpen = (): void => {
                      if (canPreview) onPreviewArtifact?.(attachment.name)
                      else if (canOpenLocal && attachment.path) onOpenLocalFile?.(attachment.path)
                    }
                    return (
                      <Attachment
                        key={`${attachment.name}-${index}`}
                        size="sm"
                        className={cn(
                          'shrink-0 bg-background/60',
                          canOpenLocal ? 'w-[260px]' : 'w-[200px]',
                          clickable &&
                            'cursor-pointer transition-colors hover:border-input hover:bg-accent/60'
                        )}
                        role={clickable ? 'button' : undefined}
                        tabIndex={clickable ? 0 : undefined}
                        aria-label={canPreview ? `在右侧预览 ${attachment.name}` : canOpenLocal ? `用系统默认程序打开 ${attachment.name}` : undefined}
                        title={canPreview ? '点击在右侧预览文档' : canOpenLocal ? '点击用系统默认程序打开' : undefined}
                        onClick={clickable ? handleOpen : undefined}
                        onKeyDown={
                          clickable
                            ? (event) => {
                                if (event.key === 'Enter' || event.key === ' ') {
                                  event.preventDefault()
                                  handleOpen()
                                }
                              }
                            : undefined
                        }
                      >
                        <AttachmentMedia variant={attachment.isImage ? 'image' : 'icon'}>
                          {attachment.isImage ? (
                            <ImageIcon />
                          ) : (
                            <KindIcon className={kind.accentClass} />
                          )}
                        </AttachmentMedia>
                        <AttachmentContent>
                          <AttachmentTitle>{attachment.name}</AttachmentTitle>
                          <AttachmentDescription>
                            {attachment.isImage
                              ? `图片 · ${attachment.sizeLabel}`
                              : `${kind.label} · ${attachment.sizeLabel}`}
                          </AttachmentDescription>
                        </AttachmentContent>
                        {canOpenLocal && attachment.path && (
                          <LocalFileOpenMenu path={attachment.path} variant="card" />
                        )}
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
              <MessageAction label="编辑" onClick={() => onEdit(text, messageId, images)}>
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
        {timeline !== undefined ? (
          <ChatTimeline
            items={timeline}
            durationMs={traceMs}
            running={traceRunning}
            traceKey={traceKey ?? messageId}
            onA2uiAction={onA2uiAction}
          />
        ) : (
          <>
            {trace && trace.length > 0 && (
              <ChatTrace
                items={trace}
                durationMs={traceMs}
                running={traceRunning}
                traceKey={traceKey ?? messageId}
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
          </>
        )}
        {!deferActions && (
          <ChatMessageActions
            messageId={messageId}
            text={text}
            createdAt={createdAt}
            speakPhase={speakPhase}
            onSpeak={onSpeak}
            onRetry={onRetry}
            onBranch={onBranch ? () => onBranch(messageId) : undefined}
            actionsBusy={actionsBusy}
            ttftMs={ttftMs}
            outputTokens={outputTokens}
            durationMs={durationMs}
            modelName={modelName}
            thinkingLevel={thinkingLevel}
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
  // 分支：从此处开始新对话（复制该条及之前历史创建新会话）
  onBranch?: () => void
  actionsBusy?: boolean
  ttftMs?: number
  outputTokens?: number
  durationMs?: number
  // 本条 AI 回复所使用的模型显示名称
  modelName?: string
  // 本条 AI 回复所使用的思考等级
  thinkingLevel?: string
}

// AI 回复底部操作行：时间 / 复制 / 朗读 / 赞踩 / 重试。单独导出，便于放到产物卡片下方渲染
export function ChatMessageActions({
  messageId,
  text,
  createdAt,
  speakPhase = null,
  onSpeak,
  onRetry,
  onBranch,
  actionsBusy = false,
  ttftMs,
  outputTokens,
  durationMs,
  modelName,
  thinkingLevel,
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
  let speakTitle = '播放语音'
  if (speakPhase === 'loading') speakTitle = '正在生成语音…'
  else if (speakPhase === 'playing') speakTitle = '停止播放'
  // 回复性能：首字延迟 + 每秒输出 token 数（需后端保存了对应统计）
  const ttftText =
    ttftMs && ttftMs > 0
      ? `首字 ${ttftMs >= 1000 ? `${(ttftMs / 1000).toFixed(1)}s` : `${Math.round(ttftMs)}ms`}`
      : ''
  const speed =
    outputTokens && durationMs && outputTokens > 0 && durationMs > 0
      ? outputTokens / (durationMs / 1000)
      : undefined
  let speedText = ''
  if (speed !== undefined) {
    speedText = `${speed >= 100 ? Math.round(speed) : speed.toFixed(1)} tok/s`
  }
  const metricsText = [ttftText, speedText].filter(Boolean).join(' · ')
  // 思考等级英文值转中文标签，未知值不显示
  const thinkingLabel =
    THINKING_LEVELS.find((level) => level.value === thinkingLevel)?.label ?? ''
  const metricsTitle = [
    ttftText ? `${ttftText}（请求发出到首个模型输出 token）` : '',
    speedText ? `${speedText}（输出 ${outputTokens} tokens / 生成耗时 ${((durationMs ?? 0) / 1000).toFixed(2)}s）` : '',
  ]
    .filter(Boolean)
    .join('\n')

  return (
        <MessageFooter>
          <MessageAction label="复制" onClick={() => void handleCopy()}>
            {copied ? <Check /> : <Copy />}
          </MessageAction>
          {/* 其余操作收进「更多」菜单，底栏只保留复制与三点按钮 */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="更多"
                title="更多"
                className="h-7 w-7 rounded-md text-muted-foreground hover:text-foreground"
              >
                <Ellipsis />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-[11rem]">
              {canSpeak && (
                <DropdownMenuItem onSelect={() => onSpeak?.()}>
                  {speakPhase === 'loading' ? (
                    <Loader2 className="animate-spin" />
                  ) : (
                    <Volume2 className={cn(speakPhase === 'playing' && 'animate-pulse')} />
                  )}
                  {speakTitle}
                </DropdownMenuItem>
              )}
              <DropdownMenuItem
                aria-pressed={feedback === 'like'}
                className={cn(feedback === 'like' && 'bg-accent text-foreground')}
                onSelect={() => toggleFeedback('like')}
              >
                <ThumbsUp className={feedback === 'like' ? 'fill-current' : undefined} />
                赞
              </DropdownMenuItem>
              <DropdownMenuItem
                aria-pressed={feedback === 'dislike'}
                className={cn(feedback === 'dislike' && 'bg-accent text-foreground')}
                onSelect={() => toggleFeedback('dislike')}
              >
                <ThumbsDown className={feedback === 'dislike' ? 'fill-current' : undefined} />
                踩
              </DropdownMenuItem>
              {onBranch && (
                <DropdownMenuItem disabled={actionsBusy} onSelect={() => onBranch()}>
                  <GitBranch />
                  从此处开始新对话
                </DropdownMenuItem>
              )}
              {onRetry && (
                <DropdownMenuItem disabled={actionsBusy} onSelect={() => onRetry()}>
                  <RefreshCw />
                  重试
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
          {/* 时间与性能/模型信息默认隐藏，鼠标悬停该条消息时显示 */}
          {(createdAt || metricsText || modelName || thinkingLabel) && (
            <div className="flex min-w-0 items-center gap-1 opacity-0 transition-opacity group-hover/message:opacity-100">
              {createdAt && (
                <span className="shrink-0 whitespace-nowrap px-1 text-xs tabular-nums text-muted-foreground">
                  {formatClock(createdAt)}
                </span>
              )}
              {metricsText && (
                <span
                  className="px-1.5 text-xs tabular-nums text-muted-foreground"
                  title={metricsTitle}
                >
                  {metricsText}
                </span>
              )}
              {modelName && (
                <span
                  className="px-1 text-xs text-muted-foreground"
                  title={`本条回复由 ${modelName} 生成`}
                >
                  {modelName}
                </span>
              )}
              {thinkingLabel && (
                <span
                  className="px-1 text-xs text-muted-foreground"
                  title={`本条回复思考等级：${thinkingLabel}`}
                >
                  {thinkingLabel}
                </span>
              )}
            </div>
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
