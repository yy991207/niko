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
  EllipsisVertical,
  FileText,
  GraduationCap,
  ListChecks,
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
import type { ArtifactDTO, LearningSessionDTO } from '@shared/schemas/ipc'
import { useLessonStore } from '../stores/useLessonStore'
import { useEduMode } from '../stores/useEduMode'
import { SKIN_ACCENT_CLASS, SKIN_ACCENT_HEX } from '../lib/skins'
import { formatMonthDayTime } from '../utils/time'
import { Badge } from '../components/ui/badge'
import ActionButton from '../components/common/ActionButton'
import { GlassButton } from '../components/liquid-glass/glass-button'
import { GlassCard } from '../components/liquid-glass/glass-card'
import { Switch as GlassSwitch } from '../components/liquid-glass/controls/Switch'
import { Checkbox as GlassCheckbox } from '../components/liquid-glass/controls/Checkbox'
import {
  GlassMenu,
  GlassMenuContent,
  GlassMenuItem,
  GlassMenuSeparator,
  GlassMenuTrigger,
} from '../components/liquid-glass/glass-menu'
import PanelHeader from '../components/common/PanelHeader'
import ListItem from '../components/common/ListItem'
import EmptyState from '../components/common/EmptyState'
import ConfirmDialog from '../components/common/ConfirmDialog'
import StatusBanner from '../components/chat/StatusBanner'
import ChatMessage, { ChatTyping } from '../components/chat/ChatMessage'
import ChatTrace from '../components/chat/ChatTrace'
import ChatComposer from '../components/chat/ChatComposer'
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogTitle,
} from '../components/liquid-glass/glass-dialog'
import LessonPreview from '../components/textbook/LessonPreview'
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
  const sessionArtifacts = useLessonStore((s) => s.sessionArtifacts)
  const previewArtifactDetail = useLessonStore((s) => s.previewArtifactDetail)
  const messages = useLessonStore((s) => s.messages)
  const sessions = useLessonStore((s) => s.sessions)
  const streaming = useLessonStore((s) => s.streaming)
  const error = useLessonStore((s) => s.error)
  const errorCode = useLessonStore((s) => s.errorCode)
  const mastered = useLessonStore((s) => s.mastered)
  const audioPlaying = useLessonStore((s) => s.audioPlaying)
  const audioPaused = useLessonStore((s) => s.audioPaused)
  const courseAudioLoading = useLessonStore((s) => s.courseAudioLoading)
  const interactionStage = useLessonStore((s) => s.interactionStage)

  const loadSessions = useLessonStore((s) => s.loadSessions)
  const restoreActiveSession = useLessonStore((s) => s.restoreActiveSession)
  const loadSession = useLessonStore((s) => s.loadSession)
  const deleteSession = useLessonStore((s) => s.deleteSession)
  const deleteSessions = useLessonStore((s) => s.deleteSessions)
  const newSession = useLessonStore((s) => s.newSession)
  const openArtifact = useLessonStore((s) => s.openArtifact)
  const attachArtifactToSession = useLessonStore((s) => s.attachArtifactToSession)
  const clearError = useLessonStore((s) => s.clearError)
  const retryError = useLessonStore((s) => s.retryError)
  const replayBlock = useLessonStore((s) => s.replayBlock)
  const askSelection = useLessonStore((s) => s.askSelection)
  const clickChip = useLessonStore((s) => s.clickChip)
  const simplifyReply = useLessonStore((s) => s.simplifyReply)
  const adjustPace = useLessonStore((s) => s.adjustPace)
  const sendUserInput = useLessonStore((s) => s.sendUserInput)
  const sendConversation = useLessonStore((s) => s.sendConversation)
  const chatOnly = useLessonStore((s) => s.chatOnly)
  const chatThinking = useLessonStore((s) => s.chatThinking)
  const chatTrace = useLessonStore((s) => s.chatTrace)
  const chatSpeech = useLessonStore((s) => s.chatSpeech)
  const speakChatMessage = useLessonStore((s) => s.speakChatMessage)
  const toggleAudioPause = useLessonStore((s) => s.toggleAudioPause)
  const playbackRate = useLessonStore((s) => s.playbackRate)
  const cyclePlaybackRate = useLessonStore((s) => s.cyclePlaybackRate)
  const canResumeCourse = useLessonStore((s) => s.canResumeCourse)
  const resumeCourse = useLessonStore((s) => s.resumeCourse)
  const playCourse = useLessonStore((s) => s.playCourse)
  const autoPlayCountdown = useLessonStore((s) => s.autoPlayCountdown)
  const checkpoint = useLessonStore((s) => s.checkpoint)
  const feynman = useLessonStore((s) => s.feynman)
  const quizMode = useLessonStore((s) => s.quizMode)
  const exitQuiz = useLessonStore((s) => s.exitQuiz)
  const enterQuiz = useLessonStore((s) => s.enterQuiz)
  const continueAfterCheckpoint = useLessonStore((s) => s.continueAfterCheckpoint)
  const skipFeynman = useLessonStore((s) => s.skipFeynman)
  const retryCheckpoint = useLessonStore((s) => s.retryCheckpoint)
  const startPlaybackNow = useLessonStore((s) => s.startPlaybackNow)
  const cancelAutoPlay = useLessonStore((s) => s.cancelAutoPlay)

  // 多产物卡片列表默认展开，可单独收起/展开（单产物时按钮仍控制右侧面板）
  const [artifactListOpen, setArtifactListOpen] = useState(true)
  const [attachOpen, setAttachOpen] = useState(false)
  const [attachArtifacts, setAttachArtifacts] = useState<ArtifactDTO[]>([])
  const [attachLoading, setAttachLoading] = useState(false)
  const [attachError, setAttachError] = useState('')
  const [sidebarOpen, setSidebarOpen] = useState(true)
  // 左右分栏宽度：可拖动调整，并记住上次宽度
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    const saved = Number(localStorage.getItem('study.sidebarWidth'))
    return Number.isFinite(saved) && saved >= 200 && saved <= 420 ? saved : 264
  })
  const [artifactWidth, setArtifactWidth] = useState<number>(() => {
    const saved = Number(localStorage.getItem('study.artifactWidth'))
    return Number.isFinite(saved) && saved >= 420 && saved <= 960 ? saved : 760
  })
  // 跟随滚动：播放时自动把当前讲解区块滚到视野中间，默认关闭，开关记入本地
  const [followPlayback, setFollowPlayback] = useState<boolean>(
    () => localStorage.getItem('study.followPlayback') === '1'
  )
  const [input, setInput] = useState('')
  const [sending, setSending] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<LearningSessionDTO | null>(null)
  const [batchMode, setBatchMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [batchDeleteOpen, setBatchDeleteOpen] = useState(false)
  const [showJumpToLatest, setShowJumpToLatest] = useState(false)
  const chatEndRef = useRef<HTMLDivElement>(null)
  const chatScrollRef = useRef<HTMLDivElement>(null)
  const atBottomRef = useRef(true)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const cardPanelRef = useRef<HTMLDivElement>(null)
  const panelScrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    // 页面刷新/重开后先刷新会话列表，并恢复上次打开的会话与进行中状态
    void restoreActiveSession()
    void loadSessions()
  }, [restoreActiveSession, loadSessions])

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
        const max = Math.max(420, Math.min(960, window.innerWidth - reserved))
        const next = Math.min(max, Math.max(420, window.innerWidth - ev.clientX))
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

  const openAttachDialog = async (): Promise<void> => {
    setAttachOpen(true)
    setAttachError('')
    setAttachLoading(true)
    try {
      setAttachArtifacts(await window.tutorApi.listArtifacts())
    } catch {
      setAttachArtifacts([])
    } finally {
      setAttachLoading(false)
    }
  }

  const handleAttachArtifact = async (artifactId: string): Promise<void> => {
    setAttachError('')
    try {
      await attachArtifactToSession(artifactId)
      setAttachOpen(false)
    } catch (err) {
      setAttachError(err instanceof Error ? err.message : '添加失败，请重试')
    }
  }

  const attachCandidates = attachArtifacts.filter(
    (item) => !sessionArtifacts.some((linked) => linked.id === item.id)
  )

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

  // 仅当当前会话已绑定产物 id 时，AI 回复气泡下才展示“换个更通俗的方式讲讲”
  const canSimplifyReply = Boolean(sessionId && artifactId)
  const simplifyBusy = interactionStage !== null || streaming || chatThinking || sending
  const handleSimplifyReply = (replyText: string): void => {
    if (simplifyBusy) return
    void simplifyReply(replyText)
  }

  const enterBatchMode = (): void => {
    setSelectedIds(new Set())
    setBatchMode(true)
  }
  const exitBatchMode = (): void => {
    setBatchMode(false)
    setSelectedIds(new Set())
  }
  const toggleSelectSession = (id: string): void => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }
  const allSessionsSelected = sessions.length > 0 && sessions.every((item) => selectedIds.has(item.id))
  const toggleSelectAllSessions = (): void => {
    setSelectedIds(allSessionsSelected ? new Set() : new Set(sessions.map((item) => item.id)))
  }

  const handleFollowPlaybackChange = (checked: boolean): void => {
    setFollowPlayback(checked)
    localStorage.setItem('study.followPlayback', checked ? '1' : '0')
  }

  // openArtifactId 非空即打开右侧面板；可以是当前学习产物，也可以是同会话的其他产物（只读预览）
  const artifactOpen = Boolean(openArtifactId)
  const viewingOther = Boolean(openArtifactId && openArtifactId !== artifactId)
  // 课程目录卡片不计入“N 张卡片”的正文进度
  const teachingBlockCount = blocks.filter((block) => block.type !== 'COURSE_OUTLINE').length
  // 课程音频已就绪（有讲稿）就常驻展示倍速控件；空闲（刷新/重进已生成课程）时提供“播放讲解”入口
  const hasCourseAudio = narration.length > 0
  const canStartCourse =
    hasCourseAudio &&
    !streaming &&
    !audioPlaying &&
    !canResumeCourse &&
    !checkpoint &&
    !feynman &&
    !quizMode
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
            batchMode ? (
              <ActionButton
                variant="ghost"
                size="sm"
                className="!h-7 !px-2 text-xs"
                onClick={exitBatchMode}
              >
                取消
              </ActionButton>
            ) : (
              <span className="text-[11px] tabular-nums text-muted-foreground">
                {sessions.length} 条
              </span>
            )
          }
        />
        {batchMode ? (
          <div className="flex items-center gap-2 px-2.5 pb-2 pt-0.5">
            <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
              已选 {selectedIds.size} 项
            </span>
            <ActionButton
              variant="ghost"
              size="sm"
              className="!h-7 !px-2 text-xs"
              onClick={toggleSelectAllSessions}
            >
              {allSessionsSelected ? '取消全选' : '全选'}
            </ActionButton>
            <ActionButton
              variant="destructive"
              size="sm"
              icon={<Trash2 />}
              className="!h-7 !px-2.5 text-xs"
              disabled={selectedIds.size === 0}
              onClick={() => setBatchDeleteOpen(true)}
            >
              删除
            </ActionButton>
          </div>
        ) : (
          <div className="px-2.5 pb-2 pt-0.5">
            <GlassButton
              size="md"
              material="tinted"
              className={`w-full justify-center ${SKIN_ACCENT_CLASS[eduMode]}`}
              icon={<Plus />}
              iconPosition="start"
              onClick={() => newSession()}
            >
              新建会话
            </GlassButton>
          </div>
        )}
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
                const selected = selectedIds.has(session.id)
                return (
                  <ListItem
                    key={session.id}
                    active={batchMode ? selected : sessionId === session.id}
                    selectable={batchMode}
                    selection={
                      batchMode ? (
                        <GlassCheckbox
                          label=""
                          checked={selected}
                          size="sm"
                          color={SKIN_ACCENT_HEX[eduMode]}
                        />
                      ) : undefined
                    }
                    onSelect={
                      batchMode
                        ? () => toggleSelectSession(session.id)
                        : () => void loadSession(session.id)
                    }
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
                        <span className="tabular-nums">{formatMonthDayTime(session.updated_at)}</span>
                      </>
                    }
                    actions={
                      <GlassMenu>
                        <GlassMenuTrigger
                          aria-label="更多操作"
                          title="更多操作"
                          className="!h-8 !w-8 !px-0"
                        >
                          <EllipsisVertical />
                        </GlassMenuTrigger>
                        <GlassMenuContent align="end" side="bottom">
                          <GlassMenuItem onSelect={enterBatchMode}>
                            <ListChecks /> 批量操作
                          </GlassMenuItem>
                          <GlassMenuSeparator />
                          <GlassMenuItem
                            onSelect={() => setDeleteTarget(session)}
                            className="text-destructive"
                          >
                            <Trash2 /> 删除
                          </GlassMenuItem>
                        </GlassMenuContent>
                      </GlassMenu>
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
            <ActionButton
              variant="ghost"
              size="iconSm"
              icon={<PanelLeft />}
              className="text-muted-foreground hover:text-foreground"
              onClick={() => setSidebarOpen((v) => !v)}
              aria-label={sidebarOpen ? '收起学习记录' : '展开学习记录'}
              title={sidebarOpen ? '收起学习记录' : '展开学习记录'}
            />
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
            <>
              <ActionButton
                variant="ghost"
                size="iconSm"
                icon={<Plus />}
                className="text-muted-foreground hover:text-foreground"
                aria-label="从产物中添加文档"
                title={sessionId ? '把已有产物添加到当前对话' : '从产物中添加文档'}
                onClick={() => void openAttachDialog()}
              />
              {(hasCourseAudio || audioPlaying || playbackRate !== 1 || canResumeCourse || autoPlayCountdown !== null) && (
              <>
                {canResumeCourse && autoPlayCountdown === null && !checkpoint && !feynman && (
                  <GlassButton
                    size="sm"
                    material="tinted"
                    className={SKIN_ACCENT_CLASS[eduMode]}
                    onClick={resumeCourse}
                  >
                    继续上课
                  </GlassButton>
                )}
                {canStartCourse && (
                  <GlassButton
                    size="sm"
                    icon={<Play />}
                    iconPosition="start"
                    disabled={courseAudioLoading}
                    onClick={() => void playCourse()}
                  >
                    {courseAudioLoading ? '加载语音…' : '播放讲解'}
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
              )}
            </>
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
                      <ActionButton size="sm" onClick={startPlaybackNow}>
                        立即播放
                      </ActionButton>
                      <ActionButton size="sm" variant="outline" onClick={cancelAutoPlay}>
                        暂不播放
                      </ActionButton>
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
                      <ActionButton
                        size="sm"
                        variant="outline"
                        onClick={() => void retryCheckpoint()}
                      >
                        没听懂，再讲讲
                      </ActionButton>
                      <ActionButton size="sm" onClick={continueAfterCheckpoint}>
                        听懂了，继续
                      </ActionButton>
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
                    <ActionButton size="sm" variant="outline" onClick={skipFeynman}>
                      跳过，继续听课
                    </ActionButton>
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
                        <ActionButton
                          size="sm"
                          variant="outline"
                          onClick={() => void retryError()}
                        >
                          重试语音
                        </ActionButton>
                      )}
                      {Boolean(errorCode) &&
                        errorCode !== 'TTS_FAILED' &&
                        errorCode !== 'NOT_CONFIGURED' &&
                        chapterInput && (
                          <ActionButton
                            size="sm"
                            variant="outline"
                            onClick={() => void retryError()}
                          >
                            重试
                          </ActionButton>
                        )}
                      {errorCode === 'NOT_CONFIGURED' && (
                        <ActionButton size="sm" variant="outline" onClick={onOpenSettings}>
                          去设置
                        </ActionButton>
                      )}
                      <ActionButton size="sm" variant="ghost" onClick={clearError}>
                        关闭
                      </ActionButton>
                    </>
                  }
                >
                  {error}
                </StatusBanner>
              )}

              {artifactBarId &&
                (() => {
                  const only = sessionArtifacts[0]
                  // 关联列表为空时不显示卡片（产物数据加载中的短暂状态）
                  if (!only) return null
                  // 单产物：产物名直接跟在「本课产物：」后一行显示，点击打开右侧预览
                  if (sessionArtifacts.length === 1) {
                    return (
                      <GlassCard
                        role="button"
                        tabIndex={0}
                        tint={0.72}
                        aria-label={`查看产物：${only.title || '未命名产物'}`}
                        onClick={() => openArtifact(only.id)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault()
                            openArtifact(only.id)
                          }
                        }}
                        className="flex w-full cursor-pointer items-center gap-3 rounded-2xl p-3 text-left transition-[filter] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 hover:brightness-[1.015]"
                      >
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary personal:rounded-lg">
                          <FileText className="h-4 w-4" />
                        </span>
                        <span className="min-w-0 flex-1 truncate text-[13px] font-medium leading-5 text-primary">
                          <span className="text-muted-foreground">本课产物：</span>
                          {only.title || '未命名产物'}
                        </span>
                      </GlassCard>
                    )
                  }
                  // 多产物：按钮控制列表展开/收起，点击列表项打开右侧预览
                  const expanded = artifactListOpen
                  const toggle = (): void => setArtifactListOpen((prev) => !prev)
                  return (
                    <GlassCard
                      tint={0.72}
                      className="w-full rounded-2xl p-3 text-left"
                    >
                      <div className="flex items-center gap-3">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary personal:rounded-lg">
                          <FileText className="h-4 w-4" />
                        </span>
                        <span className="min-w-0 flex-1 text-[11px] leading-4 text-muted-foreground">
                          {`本课产物（${sessionArtifacts.length}）`}
                        </span>
                        <ActionButton
                          variant="ghost"
                          size="sm"
                          aria-expanded={expanded}
                          onClick={toggle}
                          className="!h-7 shrink-0 px-2 text-xs font-medium"
                        >
                          {expanded ? '收起' : '展开'}
                          <ChevronDown
                            className={cn(
                              'h-3.5 w-3.5 transition-transform',
                              expanded && 'rotate-180'
                            )}
                          />
                        </ActionButton>
                      </div>
                      {artifactListOpen && (
                        <div className="mt-2 max-h-[176px] space-y-1 overflow-y-auto pr-1">
                          {sessionArtifacts.map((art) => (
                            <button
                              key={art.id}
                              type="button"
                              onClick={() => openArtifact(art.id)}
                              title={art.title || '未命名产物'}
                              className={cn(
                                'flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[13px] transition-colors',
                                openArtifactId === art.id
                                  ? 'bg-primary/10 font-medium text-primary'
                                  : 'text-foreground/90 hover:bg-muted/70'
                              )}
                            >
                              <FileText className="h-3.5 w-3.5 shrink-0" />
                              <span className="min-w-0 flex-1 truncate">
                                {art.title || '未命名产物'}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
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
                    <ActionButton
                      key={example}
                      variant="outline"
                      size="sm"
                      disabled={streaming}
                      onClick={() => handleQuickStart(example)}
                    >
                      {example}
                    </ActionButton>
                  ))}
                </div>
                <ActionButton
                  variant="outline"
                  size="sm"
                  icon={<FileText />}
                  disabled={streaming}
                  onClick={() => void openAttachDialog()}
                >
                  从产物中添加文档
                </ActionButton>
              </div>
            ) : (
              <div className="mx-auto w-full max-w-2xl space-y-4 personal:space-y-3">
                {messages
                  .filter((m) => m.kind !== 'artifact')
                  .map((message) => {
                    // 等待中的占位消息（“我来看看…”）实时挂上本轮思考过程
                    const isPendingPlaceholder = message.role === 'assistant' && message.text === '我来看看…'
                    const liveTrace =
                      isPendingPlaceholder && chatTrace && chatTrace.items.length > 0
                        ? {
                            trace: chatTrace.items,
                            traceMs: chatTrace.durationMs,
                            traceRunning: chatTrace.running,
                          }
                        : {}
                    return (
                      <ChatMessage
                        key={message.id}
                        role={message.role}
                        text={message.text}
                        createdAt={message.createdAt}
                        trace={message.trace}
                        traceMs={message.traceMs}
                        {...liveTrace}
                        canSimplify={canSimplifyReply}
                        simplifyBusy={simplifyBusy}
                        onSimplify={handleSimplifyReply}
                        speakPhase={chatSpeech?.messageId === message.id ? chatSpeech.phase : null}
                        onSpeak={
                          message.role === 'assistant'
                            ? () => void speakChatMessage(message.id, message.text)
                            : undefined
                        }
                      />
                    )
                  })}

                {/* 进行中的思考过程（意图判定 / 学情摸底 / 课程生成）：默认收起，随步骤实时更新 */}
                {chatTrace && chatTrace.items.length > 0 && (chatThinking || streaming) && (
                  <div className="flex items-start gap-2.5">
                    <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary ring-1 ring-inset ring-primary/15 personal:rounded-lg">
                      <GraduationCap className="h-4 w-4" />
                    </div>
                    <ChatTrace
                      items={chatTrace.items}
                      durationMs={chatTrace.durationMs}
                      running={chatTrace.running}
                      className="max-w-[85%]"
                    />
                  </div>
                )}
                {streaming && (
                  <ChatTyping
                    label={
                      teachingBlockCount === 0
                        ? '正在生成同步教辅内容，请稍候…'
                        : isFamily
                          ? `AI 老师正在备课… 已生成 ${teachingBlockCount} 张卡片`
                          : `正在生成内容… 已生成 ${teachingBlockCount} 张卡片`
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
                material="clear"
                className="text-primary"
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
            accentClassName={SKIN_ACCENT_CLASS[eduMode]}
            value={input}
            onChange={setInput}
            onSend={() => void handleSend()}
            sending={sending || chatThinking}
            streaming={streaming}
            placeholder={placeholder}
            hint={composerHint}
            maxLength={CHAT_MAX_LENGTH}
            textareaRef={inputRef}
            sessionId={sessionId}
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
                  {quizMode
                    ? '同步小测'
                    : viewingOther
                      ? previewArtifactDetail?.title || '产物预览'
                      : chapterInput || '本课产物'}
                </span>
              }
              actions={
                <>
                  {!quizMode && (
                    <div className="mr-1" title="播放时自动滚动到当前讲解区块">
                      <GlassSwitch
                        key={eduMode}
                        size="sm"
                        label="跟随滚动"
                        labelSide="left"
                        checked={followPlayback}
                        onChange={handleFollowPlaybackChange}
                        color={SKIN_ACCENT_HEX[eduMode]}
                      />
                    </div>
                  )}
                  <ActionButton
                    variant="ghost"
                    size="iconSm"
                    icon={<X />}
                    className="text-muted-foreground hover:text-foreground"
                    onClick={() => {
                      exitQuiz()
                      openArtifact(null)
                    }}
                    aria-label="关闭产物面板"
                    title="关闭产物面板"
                  />
                </>
              }
            />
            {!quizMode && sessionId && (
              <div className="flex shrink-0 items-center gap-1.5 overflow-x-auto overflow-y-hidden border-b border-border/60 px-3 py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {sessionArtifacts.map((art) => (
                  <button
                    key={art.id}
                    type="button"
                    onClick={() => openArtifact(art.id)}
                    title={art.title || '未命名产物'}
                    className={cn(
                      'max-w-[170px] shrink-0 truncate rounded-full px-2.5 py-1 text-xs transition-colors',
                      openArtifactId === art.id
                        ? 'bg-primary/10 font-medium text-primary ring-1 ring-inset ring-primary/20'
                        : 'text-muted-foreground hover:bg-muted'
                    )}
                  >
                    {art.title || '未命名产物'}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => void openAttachDialog()}
                  title="把已有产物添加到当前对话"
                  className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-dashed border-border px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary"
                >
                  <Plus className="h-3 w-3" />
                  添加
                </button>
              </div>
            )}
            {quizMode ? (
              <div className="min-h-0 flex-1 overflow-y-auto">
                <QuizPage />
              </div>
            ) : viewingOther ? (
              <LessonPreview
                blocks={previewArtifactDetail?.blocks ?? []}
                narration={previewArtifactDetail?.narration ?? []}
                interactive={false}
                scrollRef={panelScrollRef}
                emptyText={previewArtifactDetail ? '该产物暂无内容' : '正在加载产物预览…'}
              />
            ) : (
              <LessonPreview
                blocks={previewBlocks}
                narration={narration}
                activeBlockId={activeBlockId}
                activeSection={activeSection}
                interactive
                scrollRef={panelScrollRef}
                contentRef={cardPanelRef}
                emptyText={streaming ? '正在生成同步教辅内容，请稍候…' : '该会话暂无教辅内容'}
                onReplay={(blockId) => void replayBlock(blockId)}
                onPace={(d) => void adjustPace(d)}
                onChipClick={(blockId, q) => void clickChip(blockId, q)}
                onEnterQuiz={(blockId) => enterQuiz(blockId)}
              />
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

      <ConfirmDialog
        open={batchDeleteOpen}
        onOpenChange={(open) => {
          if (!open) setBatchDeleteOpen(false)
        }}
        title={`删除选中的 ${selectedIds.size} 条学习记录？`}
        description="这些会话的对话记录将被删除，已生成的产物内容会保留。"
        confirmText="删除"
        onConfirm={async () => {
          const ids = [...selectedIds]
          await deleteSessions(ids)
          setBatchDeleteOpen(false)
          exitBatchMode()
        }}
      />

      <GlassDialog open={attachOpen} onOpenChange={(open) => setAttachOpen(open)}>
        <GlassDialogContent className="overflow-hidden! [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <GlassDialogTitle>从产物中添加文档</GlassDialogTitle>
          <GlassDialogDescription>
            {sessionId
              ? '把已有产物添加到当前对话，在右侧预览区切换查看。'
              : '选择一份已有产物添加进来，会新建一条会话，可在右侧预览区查看并针对文档内容向老师提问。'}
          </GlassDialogDescription>
          <div className="mt-3 max-h-72 space-y-1 overflow-y-auto overflow-x-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {attachLoading && (
              <p className="py-4 text-center text-xs text-muted-foreground">正在加载产物…</p>
            )}
            {!attachLoading && attachCandidates.length === 0 && (
              <p className="py-4 text-center text-xs text-muted-foreground">
                没有可添加的产物，先去学习页生成一份吧
              </p>
            )}
            {attachCandidates.map((art) => (
              <button
                key={art.id}
                type="button"
                onClick={() => void handleAttachArtifact(art.id)}
                className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm transition-colors hover:bg-muted"
              >
                <span className="min-w-0 flex-1 truncate">{art.title || '未命名产物'}</span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {art.block_count} 张
                </span>
              </button>
            ))}
            {attachError && <p className="text-xs text-destructive">{attachError}</p>}
          </div>
          <GlassDialogFooter>
            <GlassDialogClose>关闭</GlassDialogClose>
          </GlassDialogFooter>
        </GlassDialogContent>
      </GlassDialog>

      <SelectionPopover
        containerRef={cardPanelRef}
        onAsk={(text) => void askSelection(activeBlockId, text)}
      />
    </div>
  )
}
