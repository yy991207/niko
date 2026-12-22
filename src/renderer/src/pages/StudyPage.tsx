import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactElement,
} from 'react'
import {
  ArrowDown,
  ChevronDown,
  CircleAlert,
  Clock,
  FileText,
  GraduationCap,
  Loader2,
  MessageCircleQuestion,
  PanelLeft,
  Pause,
  Play,
  Plus,
  Sparkles,
  Trash2,
  TriangleAlert,
  X,
} from 'lucide-react'
import type { LearningSessionDTO } from '@shared/schemas/ipc'
import { useLessonStore } from '../stores/useLessonStore'
import { MODE_ACCENT_HEX, useEduMode } from '../stores/useEduMode'
import { Badge } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '../components/ui/tooltip'
import { GlassButton } from '../components/liquid-glass/glass-button'
import { GlassCard } from '../components/liquid-glass/glass-card'
import { Switch as GlassSwitch } from '../components/liquid-glass/controls/Switch'
import PanelHeader from '../components/common/PanelHeader'
import ListItem from '../components/common/ListItem'
import EmptyState from '../components/common/EmptyState'
import ConfirmDialog from '../components/common/ConfirmDialog'
import StatusBanner from '../components/chat/StatusBanner'
import ChatMessage, { ChatTyping } from '../components/chat/ChatMessage'
import ChatComposer from '../components/chat/ChatComposer'
import ArtifactPreview from '../components/textbook/ArtifactPreview'
import QuizPage from '../components/textbook/QuizPage'
import SelectionPopover from '../components/tracker/SelectionPopover'
import { cn } from '@renderer/lib/utils'

interface Props {
  onOpenSettings: () => void
}

const EXAMPLES = [
  '七年级数学上册 1.2.3 相反数',
  '七年级数学上册 1.2.4 绝对值',
  '七年级数学上册 1.1 正数和负数',
]

const CHAT_MAX_LENGTH = 500

function formatTime(timestamp: number): string {
  const date = new Date(timestamp)
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(
    date.getMinutes()
  )}`
}

export default function StudyPage({ onOpenSettings }: Props): ReactElement {
  const eduMode = useEduMode((s) => s.mode)
  const isFamily = eduMode === 'family'

  const sessionId = useLessonStore((s) => s.sessionId)
  const artifactId = useLessonStore((s) => s.artifactId)
  const chapterInput = useLessonStore((s) => s.chapterInput)
  const blocks = useLessonStore((s) => s.blocks)
  const narration = useLessonStore((s) => s.narration)
  const variants = useLessonStore((s) => s.variants)
  const activeBlockId = useLessonStore((s) => s.activeBlockId)
  const activeSection = useLessonStore((s) => s.activeSection)
  const openArtifactId = useLessonStore((s) => s.openArtifactId)
  const messages = useLessonStore((s) => s.messages)
  const sessions = useLessonStore((s) => s.sessions)
  const streaming = useLessonStore((s) => s.streaming)
  const error = useLessonStore((s) => s.error)
  const errorCode = useLessonStore((s) => s.errorCode)
  const mastered = useLessonStore((s) => s.mastered)
  const audioPlaying = useLessonStore((s) => s.audioPlaying)
  const audioPaused = useLessonStore((s) => s.audioPaused)
  const interactionStage = useLessonStore((s) => s.interactionStage)

  const loadSessions = useLessonStore((s) => s.loadSessions)
  const loadSession = useLessonStore((s) => s.loadSession)
  const deleteSession = useLessonStore((s) => s.deleteSession)
  const newSession = useLessonStore((s) => s.newSession)
  const openArtifact = useLessonStore((s) => s.openArtifact)
  const clearError = useLessonStore((s) => s.clearError)
  const retryError = useLessonStore((s) => s.retryError)
  const replayBlock = useLessonStore((s) => s.replayBlock)
  const askSelection = useLessonStore((s) => s.askSelection)
  const clickChip = useLessonStore((s) => s.clickChip)
  const adjustPace = useLessonStore((s) => s.adjustPace)
  const sendUserInput = useLessonStore((s) => s.sendUserInput)
  const sendConversation = useLessonStore((s) => s.sendConversation)
  const chatOnly = useLessonStore((s) => s.chatOnly)
  const chatThinking = useLessonStore((s) => s.chatThinking)
  const toggleAudioPause = useLessonStore((s) => s.toggleAudioPause)
  const playbackRate = useLessonStore((s) => s.playbackRate)
  const cyclePlaybackRate = useLessonStore((s) => s.cyclePlaybackRate)
  const canResumeCourse = useLessonStore((s) => s.canResumeCourse)
  const resumeCourse = useLessonStore((s) => s.resumeCourse)
  const autoPlayCountdown = useLessonStore((s) => s.autoPlayCountdown)
  const checkpoint = useLessonStore((s) => s.checkpoint)
  const feynman = useLessonStore((s) => s.feynman)
  const quizMode = useLessonStore((s) => s.quizMode)
  const exitQuiz = useLessonStore((s) => s.exitQuiz)
  const continueAfterCheckpoint = useLessonStore((s) => s.continueAfterCheckpoint)
  const skipFeynman = useLessonStore((s) => s.skipFeynman)
  const retryCheckpoint = useLessonStore((s) => s.retryCheckpoint)
  const startPlaybackNow = useLessonStore((s) => s.startPlaybackNow)
  const cancelAutoPlay = useLessonStore((s) => s.cancelAutoPlay)

  const [sidebarOpen, setSidebarOpen] = useState(true)
  // 左右分栏宽度：可拖动调整，并记住上次宽度
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    const saved = Number(localStorage.getItem('study.sidebarWidth'))
    return Number.isFinite(saved) && saved >= 200 && saved <= 420 ? saved : 264
  })
  const [artifactWidth, setArtifactWidth] = useState<number>(() => {
    const saved = Number(localStorage.getItem('study.artifactWidth'))
    return Number.isFinite(saved) && saved >= 320 && saved <= 960 ? saved : 520
  })
  // 跟随滚动：播放时自动把当前讲解区块滚到视野中间，默认关闭，开关记入本地
  const [followPlayback, setFollowPlayback] = useState<boolean>(
    () => localStorage.getItem('study.followPlayback') === '1'
  )
  const [input, setInput] = useState('')
  const [sending, setSending] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<LearningSessionDTO | null>(null)
  const [showJumpToLatest, setShowJumpToLatest] = useState(false)
  const chatEndRef = useRef<HTMLDivElement>(null)
  const chatScrollRef = useRef<HTMLDivElement>(null)
  const atBottomRef = useRef(true)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const cardPanelRef = useRef<HTMLDivElement>(null)
  const panelScrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void loadSessions()
  }, [loadSessions])

  // 切换会话后重新允许跟随滚动到底部，并聚焦输入框
  useEffect(() => {
    atBottomRef.current = true
    setShowJumpToLatest(false)
    inputRef.current?.focus()
  }, [sessionId])

  // 拖动分隔条调整左栏 / 右侧产物面板宽度
  const beginResize =
    (kind: 'sidebar' | 'artifact') =>
    (event: ReactMouseEvent): void => {
      event.preventDefault()
      const onMove = (ev: MouseEvent): void => {
        if (kind === 'sidebar') {
          const next = Math.min(400, Math.max(220, ev.clientX))
          setSidebarWidth(next)
          localStorage.setItem('study.sidebarWidth', String(next))
          return
        }
        const reserved = (sidebarOpen ? sidebarWidth : 0) + 380
        const max = Math.max(320, Math.min(960, window.innerWidth - reserved))
        const next = Math.min(max, Math.max(320, window.innerWidth - ev.clientX))
        setArtifactWidth(next)
        localStorage.setItem('study.artifactWidth', String(next))
      }
      const onUp = (): void => {
        window.removeEventListener('mousemove', onMove)
        window.removeEventListener('mouseup', onUp)
        document.body.style.userSelect = ''
      }
      document.body.style.userSelect = 'none'
      window.addEventListener('mousemove', onMove)
      window.addEventListener('mouseup', onUp)
    }

  // 对话区滚动：只有用户本来就在底部时才跟随，避免打断向上翻历史
  useEffect(() => {
    if (messages.length === 0 && !streaming) return
    if (atBottomRef.current) {
      chatEndRef.current?.scrollIntoView({
        behavior: streaming ? 'auto' : 'smooth',
        block: 'end',
      })
      setShowJumpToLatest(false)
      return
    }
    setShowJumpToLatest(true)
  }, [messages.length, streaming, blocks.length, interactionStage])

  const handleChatScroll = (): void => {
    const el = chatScrollRef.current
    if (!el) return
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 96
    atBottomRef.current = nearBottom
    if (nearBottom) setShowJumpToLatest(false)
  }

  const scrollToLatest = (): void => {
    atBottomRef.current = true
    setShowJumpToLatest(false)
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }

  // 右侧卡片面板打开/切换时回到顶部
  useEffect(() => {
    panelScrollRef.current?.scrollTo({ top: 0 })
  }, [openArtifactId, quizMode])

  // 跟随滚动：开启后播放到哪个区块就把该区块滚到视野中间
  useEffect(() => {
    if (!followPlayback || quizMode || !activeSection) return
    const container = cardPanelRef.current
    if (!container) return
    const narrationSelector = `[data-narration-section="${activeSection}"]`
    const blockSelector = activeBlockId
      ? `[data-block-id="${activeBlockId}"] [data-section="${activeSection}"]`
      : ''
    const target =
      (blockSelector ? container.querySelector(blockSelector) : null) ??
      container.querySelector(narrationSelector)
    if (target) target.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [followPlayback, quizMode, activeBlockId, activeSection])

  const handleSend = async (): Promise<void> => {
    const value = input.trim()
    if (!value || sending || streaming || chatThinking) return
    setInput('')
    // 空会话或纯聊天会话：交给 Agent 做意图识别，判定为开课才生成课程，否则按普通对话回复
    if (!sessionId || chatOnly) {
      await sendConversation(value)
    } else {
      setSending(true)
      try {
        await sendUserInput(value)
      } finally {
        setSending(false)
      }
    }
  }

  const handleQuickStart = (text: string): void => {
    // 示例胶囊也走对话入口：意图识别后先摸底再开课
    if (streaming || chatThinking) return
    void sendConversation(text)
  }

  const handleFollowPlaybackChange = (checked: boolean): void => {
    setFollowPlayback(checked)
    localStorage.setItem('study.followPlayback', checked ? '1' : '0')
  }

  const artifactOpen = Boolean(artifactId) && openArtifactId === artifactId
  const previewBlocks = useMemo(() => [...blocks, ...Object.values(variants)], [blocks, variants])

  const placeholder = feynman
    ? '用你自己的话把这个知识点讲一遍…'
    : chatOnly
      ? '继续和老师聊聊，或输入想学的章节…'
      : sessionId
        ? isFamily
          ? '有没听懂的地方，直接问老师…'
          : '输入你的问题，继续深入学习…'
        : '和老师聊聊，或输入年级/学科和章节，例如：七年级数学上册 1.2.4 绝对值'

  const composerHint = feynman ? '费曼挑战 · 用自己的话讲一遍' : 'Enter 发送 · Shift+Enter 换行'

  const activeArtifactMessage = [...messages].reverse().find((m) => m.kind === 'artifact')
  const artifactBarId = activeArtifactMessage?.artifactId ?? null

  return (
    <div className="flex min-h-0 flex-1">
      {/* 左侧：会话记录面板（可收起） */}
      <aside
        className={cn(
          'flex shrink-0 flex-col overflow-hidden border-r border-border/50 bg-card/60 backdrop-blur-xl transition-[width] duration-200',
          !sidebarOpen && 'border-r-0'
        )}
        style={{ width: sidebarOpen ? sidebarWidth : 0 }}
      >
        <PanelHeader
          title="学习记录"
          bordered={false}
          actions={
            <span className="text-[11px] tabular-nums text-muted-foreground">
              {sessions.length} 条
            </span>
          }
        />
        <div className="px-2.5 pb-2 pt-0.5">
          <GlassButton
            size="md"
            material="tinted"
            className="w-full justify-center bg-primary text-primary-foreground"
            icon={<Plus />}
            iconPosition="start"
            onClick={() => newSession()}
          >
            新建会话
          </GlassButton>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
          {sessions.length === 0 ? (
            <EmptyState
              compact
              icon={<MessageCircleQuestion />}
              title="还没有学习记录"
              description="输入一个章节，开始第一课"
            />
          ) : (
            <div className="space-y-0.5">
              {sessions.map((session) => {
                const isMastered = session.status === 'MASTERED'
                return (
                  <ListItem
                    key={session.id}
                    active={sessionId === session.id}
                    onSelect={() => void loadSession(session.id)}
                    title={session.subject ? `${session.subject} ${session.chapter}` : session.chapter}
                    meta={
                      <>
                        <span
                          className={cn(
                            'inline-flex items-center gap-1',
                            isMastered ? 'text-success' : 'text-primary'
                          )}
                        >
                          <span
                            className={cn(
                              'h-1.5 w-1.5 rounded-full',
                              isMastered ? 'bg-success' : 'bg-primary'
                            )}
                          />
                          {isMastered ? '已掌握' : '学习中'}
                        </span>
                        <span className="tabular-nums">{formatTime(session.updated_at)}</span>
                      </>
                    }
                    actions={
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            className="h-7 w-7 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                            aria-label="删除会话"
                            onClick={() => setDeleteTarget(session)}
                          >
                            <Trash2 />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>删除会话</TooltipContent>
                      </Tooltip>
                    }
                  />
                )
              })}
            </div>
          )}
        </div>
      </aside>

      {sidebarOpen && (
        <div
          role="separator"
          aria-orientation="vertical"
          title="拖动调整会话列表宽度"
          onMouseDown={beginResize('sidebar')}
          className="w-1 shrink-0 cursor-col-resize bg-transparent transition-colors hover:bg-primary/25 active:bg-primary/35"
        />
      )}

      {/* 中间：对话与答疑 */}
      <section className="flex min-w-0 flex-1 flex-col">
        <PanelHeader
          className="border-b border-border/70"
          leading={
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="h-8 w-8 text-muted-foreground hover:text-foreground"
                  onClick={() => setSidebarOpen((v) => !v)}
                  aria-label={sidebarOpen ? '收起学习记录' : '展开学习记录'}
                >
                  <PanelLeft />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{sidebarOpen ? '收起学习记录' : '展开学习记录'}</TooltipContent>
            </Tooltip>
          }
          title={
            <>
              <span className="min-w-0 truncate">{chapterInput || '新的学习会话'}</span>
              {mastered && <Badge variant="success">已掌握</Badge>}
              {streaming && (
                <span className="inline-flex shrink-0 items-center gap-1.5 text-[11px] font-normal text-muted-foreground">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  {isFamily ? 'AI 老师备课中…' : '正在准备内容…'}
                </span>
              )}
            </>
          }
          actions={
            (audioPlaying || playbackRate !== 1 || canResumeCourse || autoPlayCountdown !== null) && (
              <>
                {canResumeCourse && autoPlayCountdown === null && !checkpoint && !feynman && (
                  <GlassButton
                    size="sm"
                    material="tinted"
                    className="bg-primary text-primary-foreground"
                    onClick={resumeCourse}
                  >
                    继续上课
                  </GlassButton>
                )}
                <GlassButton
                  size="sm"
                  className="tabular-nums"
                  onClick={cyclePlaybackRate}
                  aria-label="切换播放倍速"
                  title="切换播放倍速"
                >
                  {playbackRate}x
                </GlassButton>
                {audioPlaying && (
                  <GlassButton
                    size="sm"
                    icon={audioPaused ? <Play /> : <Pause />}
                    iconPosition="start"
                    onClick={toggleAudioPause}
                  >
                    {audioPaused ? '继续播放' : '暂停讲解'}
                  </GlassButton>
                )}
              </>
            )
          }
        />

        {(autoPlayCountdown !== null || checkpoint || feynman || error || artifactBarId) && (
          <div className="shrink-0 px-4 pt-3">
            <div className="mx-auto w-full max-w-2xl space-y-2">
              {autoPlayCountdown !== null && (
                <StatusBanner
                  tone="warning"
                  role="status"
                  icon={<Clock />}
                  actions={
                    <>
                      <Button size="sm" className="h-7 px-2.5 text-xs" onClick={startPlaybackNow}>
                        立即播放
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 px-2.5 text-xs"
                        onClick={cancelAutoPlay}
                      >
                        暂不播放
                      </Button>
                    </>
                  }
                >
                  {autoPlayCountdown} 秒后开始播放讲解
                </StatusBanner>
              )}

              {checkpoint && (
                <StatusBanner
                  tone="info"
                  role="status"
                  icon={<MessageCircleQuestion />}
                  actions={
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 px-2.5 text-xs"
                        onClick={() => void retryCheckpoint()}
                      >
                        没听懂，再讲讲
                      </Button>
                      <Button size="sm" className="h-7 px-2.5 text-xs" onClick={continueAfterCheckpoint}>
                        听懂了，继续
                      </Button>
                    </>
                  }
                >
                  这部分讲完了，听懂了吗？有哪里没懂，可以直接打字问我。
                </StatusBanner>
              )}

              {feynman && (
                <StatusBanner
                  tone="info"
                  role="status"
                  icon={<Sparkles />}
                  actions={
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 px-2.5 text-xs"
                      onClick={skipFeynman}
                    >
                      跳过，继续听课
                    </Button>
                  }
                >
                  费曼挑战：用你自己的话把这个知识点讲一遍，发给我，我来看看有没有漏的。
                </StatusBanner>
              )}

              {error && (
                <StatusBanner
                  tone={errorCode === 'TTS_FAILED' ? 'warning' : 'danger'}
                  role="alert"
                  icon={errorCode === 'TTS_FAILED' ? <TriangleAlert /> : <CircleAlert />}
                  actions={
                    <>
                      {errorCode === 'TTS_FAILED' && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 px-2.5 text-xs"
                          onClick={() => void retryError()}
                        >
                          重试语音
                        </Button>
                      )}
                      {Boolean(errorCode) &&
                        errorCode !== 'TTS_FAILED' &&
                        errorCode !== 'NOT_CONFIGURED' &&
                        chapterInput && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 px-2.5 text-xs"
                            onClick={() => void retryError()}
                          >
                            重试
                          </Button>
                        )}
                      {errorCode === 'NOT_CONFIGURED' && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 px-2.5 text-xs"
                          onClick={onOpenSettings}
                        >
                          去设置
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 px-2 text-xs"
                        onClick={clearError}
                      >
                        关闭
                      </Button>
                    </>
                  }
                >
                  {error}
                </StatusBanner>
              )}

              {artifactBarId &&
                (() => {
                  const isOpen = artifactBarId === artifactId && artifactOpen
                  const toggleArtifact = (): void => openArtifact(isOpen ? null : artifactBarId)
                  return (
                    <GlassCard
                      role="button"
                      tabIndex={0}
                      aria-expanded={isOpen}
                      tint={0.72}
                      onClick={toggleArtifact}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault()
                          toggleArtifact()
                        }
                      }}
                      className="flex w-full cursor-pointer items-center gap-3 rounded-2xl p-3 text-left transition-[filter] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 hover:brightness-[1.015]"
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary personal:rounded-lg">
                        <FileText className="h-4 w-4" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[11px] leading-4 text-muted-foreground">
                          本课产物
                        </span>
                        <span className="block truncate text-[13px] font-medium leading-5">
                          {activeArtifactMessage?.text}
                        </span>
                      </span>
                      <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-primary">
                        {isOpen ? '收起' : '查看'}
                        <ChevronDown
                          className={cn(
                            'h-3.5 w-3.5 transition-transform',
                            isOpen && 'rotate-180'
                          )}
                        />
                      </span>
                    </GlassCard>
                  )
                })()}
            </div>
          </div>
        )}

        <div className="relative min-h-0 flex-1">
          <div
            ref={chatScrollRef}
            onScroll={handleChatScroll}
            className="canvas-bg h-full overflow-y-auto px-4 py-4"
          >
            {messages.length === 0 && !streaming ? (
              <div className="flex h-full flex-col items-center justify-center gap-6 px-4">
                <div className="flex flex-col items-center text-center">
                  <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary ring-1 ring-inset ring-primary/15 personal:rounded-xl">
                    <GraduationCap className="h-6 w-6" />
                  </div>
                  <h2 className="text-xl font-semibold tracking-tight personal:text-lg">
                    {isFamily ? '今天想学哪一课？' : '开始一次新的学习'}
                  </h2>
                  <p className="mt-2 max-w-sm text-[13px] leading-relaxed text-muted-foreground">
                    {isFamily
                      ? '输入年级、学科和章节，AI 老师陪你同步学、随时问。'
                      : '输入想学的章节或知识点，生成结构化讲义，边听边问。'}
                  </p>
                </div>
                <div className="flex w-full max-w-xl flex-wrap justify-center gap-2">
                  {EXAMPLES.map((example) => (
                    <button
                      key={example}
                      type="button"
                      disabled={streaming}
                      onClick={() => handleQuickStart(example)}
                      className="rounded-full border border-border/80 bg-card px-3.5 py-1.5 text-xs text-foreground/85 shadow-[0_1px_2px_hsl(var(--foreground)/0.03)] transition-colors hover:border-primary/35 hover:bg-primary/[0.04] hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 disabled:opacity-50 personal:rounded-md"
                    >
                      {example}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="mx-auto w-full max-w-2xl space-y-4 personal:space-y-3">
                {messages
                  .filter((m) => m.kind !== 'artifact')
                  .map((message) => (
                    <ChatMessage
                      key={message.id}
                      role={message.role}
                      text={message.text}
                      createdAt={message.createdAt}
                    />
                  ))}

                {streaming && (
                  <ChatTyping
                    label={
                      blocks.length === 0
                        ? '正在生成同步教辅内容，请稍候…'
                        : isFamily
                          ? `AI 老师正在备课… 已生成 ${blocks.length} 张卡片`
                          : `正在生成内容… 已生成 ${blocks.length} 张卡片`
                    }
                  />
                )}
                {chatThinking && <ChatTyping label="正在思考…" />}
                {interactionStage === 'text' && <ChatTyping label="正在生成回答…" />}
                {interactionStage === 'voice' && <ChatTyping label="回答已生成，正在生成语音…" />}
                <div ref={chatEndRef} className="h-px" />
              </div>
            )}
          </div>

          {showJumpToLatest && (
            <div className="absolute bottom-3 left-1/2 z-10 -translate-x-1/2">
              <GlassButton
                size="sm"
                material="tinted"
                className="bg-card/85 text-primary"
                icon={<ArrowDown />}
                iconPosition="start"
                onClick={scrollToLatest}
              >
                回到最新
              </GlassButton>
            </div>
          )}
        </div>

        <div className="shrink-0 border-t border-border/50 bg-card/45 px-4 py-3 backdrop-blur-xl">
          <ChatComposer
            value={input}
            onChange={setInput}
            onSend={() => void handleSend()}
            sending={sending || chatThinking}
            streaming={streaming}
            placeholder={placeholder}
            hint={composerHint}
            maxLength={CHAT_MAX_LENGTH}
            textareaRef={inputRef}
          />
        </div>
      </section>

      {/* 右侧：产物预览面板（可关闭、可拖动调宽） */}
      {artifactOpen && (
        <>
          <div
            role="separator"
            aria-orientation="vertical"
            title="拖动调整产物面板宽度"
            onMouseDown={beginResize('artifact')}
            className="w-1 shrink-0 cursor-col-resize bg-transparent transition-colors hover:bg-primary/25 active:bg-primary/35"
          />
          <section
            className="flex min-w-0 shrink-0 flex-col border-l border-border/50 bg-card/55 backdrop-blur-xl"
            style={{ width: artifactWidth, maxWidth: 'calc(100vw - 420px)' }}
          >
            <PanelHeader
              title={
                <span className="min-w-0 truncate">
                  {quizMode ? '同步小测' : chapterInput || '本课产物'}
                </span>
              }
              actions={
                <>
                  {!quizMode && (
                    <div className="mr-1" title="播放时自动滚动到当前讲解区块">
                      <GlassSwitch
                        size="sm"
                        label="跟随滚动"
                        labelSide="left"
                        checked={followPlayback}
                        onChange={handleFollowPlaybackChange}
                        color={MODE_ACCENT_HEX[eduMode]}
                      />
                    </div>
                  )}
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className="h-8 w-8 text-muted-foreground hover:text-foreground"
                        onClick={() => {
                          exitQuiz()
                          openArtifact(null)
                        }}
                        aria-label="关闭产物面板"
                      >
                        <X />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>关闭产物面板</TooltipContent>
                  </Tooltip>
                </>
              }
            />
            {quizMode ? (
              <div className="min-h-0 flex-1 overflow-y-auto">
                <QuizPage />
              </div>
            ) : (
              <div ref={panelScrollRef} className="min-h-0 flex-1 overflow-y-auto p-4">
                <div className="mx-auto w-full max-w-2xl">
                  <ArtifactPreview
                    blocks={previewBlocks}
                    narration={narration}
                    activeBlockId={activeBlockId}
                    activeSection={activeSection}
                    interactive
                    containerRef={cardPanelRef}
                    emptyText={streaming ? '正在生成同步教辅内容，请稍候…' : '该会话暂无教辅内容'}
                    onReplay={(blockId) => void replayBlock(blockId)}
                    onPace={(d) => void adjustPace(d)}
                    onChipClick={(blockId, q) => void clickChip(blockId, q)}
                  />
                </div>
              </div>
            )}
          </section>
        </>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
        title="删除这条学习记录？"
        description={
          deleteTarget
            ? `「${deleteTarget.chapter}」的对话记录将被删除，已生成的产物内容会保留。`
            : undefined
        }
        confirmText="删除"
        onConfirm={async () => {
          if (deleteTarget) await deleteSession(deleteTarget.id)
        }}
      />

      <SelectionPopover
        containerRef={cardPanelRef}
        onAsk={(text) => void askSelection(activeBlockId, text)}
      />
    </div>
  )
}
