import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactElement,
} from 'react'
import {
  ChevronDown,
  CircleAlert,
  Clock,
  FileText,
  Loader2,
  MessageCircleQuestion,
  PanelLeft,
  Pause,
  Play,
  Plus,
  Settings,
  Sparkles,
  TriangleAlert,
  X,
} from 'lucide-react'
import type { ArtifactDTO } from '@shared/schemas/ipc'
import { useLessonStore } from '../stores/useLessonStore'
import { Badge } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import { Switch } from '../components/ui/switch'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog'
import PanelHeader from '../components/common/PanelHeader'
import StatusBanner from '../components/chat/StatusBanner'
import ChatMessage, { ChatTyping } from '../components/chat/ChatMessage'
import ChatTrace from '../components/chat/ChatTrace'
import ChatComposer from '../components/chat/ChatComposer'
import Suggestion from '../components/chat/Suggestion'
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from '../components/ui/message-scroller'
import LessonPreview from '../components/textbook/LessonPreview'
import QuizPage from '../components/textbook/QuizPage'
import SelectionPopover from '../components/tracker/SelectionPopover'
import Mascot from '../components/layout/Mascot'
import { cn } from '@renderer/lib/utils'

interface Props {
  onOpenSettings: () => void
  onToggleSidebar: () => void
}

const EXAMPLES = [
  '七年级数学上册 1.2.3 相反数',
  '七年级数学上册 1.2.4 绝对值',
  '七年级数学上册 1.1 正数和负数',
]

const CHAT_MAX_LENGTH = 500


export default function StudyPage({ onOpenSettings, onToggleSidebar }: Props): ReactElement {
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
  const streaming = useLessonStore((s) => s.streaming)
  const error = useLessonStore((s) => s.error)
  const errorCode = useLessonStore((s) => s.errorCode)
  const mastered = useLessonStore((s) => s.mastered)
  const audioPlaying = useLessonStore((s) => s.audioPlaying)
  const audioPaused = useLessonStore((s) => s.audioPaused)
  const courseAudioLoading = useLessonStore((s) => s.courseAudioLoading)
  const interactionStage = useLessonStore((s) => s.interactionStage)

  const restoreActiveSession = useLessonStore((s) => s.restoreActiveSession)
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
  // 右侧产物面板宽度：可拖动调整，并记住上次宽度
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
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const cardPanelRef = useRef<HTMLDivElement>(null)
  const panelScrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    // 页面刷新/重开后恢复上次打开的会话与进行中状态
    void restoreActiveSession()
  }, [restoreActiveSession])

  // 切换会话后聚焦输入框（消息滚动跟随由 MessageScroller 处理）
  useEffect(() => {
    inputRef.current?.focus()
  }, [sessionId])

  // 拖动分隔条调整右侧产物面板宽度
  const beginResize = (event: ReactMouseEvent): void => {
    event.preventDefault()
    const onMove = (ev: MouseEvent): void => {
      // 右侧面板最大宽度给对话区预留 380px，避免挤压主区
      const max = Math.max(420, Math.min(960, window.innerWidth - 380))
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

  // 统一发送入口：空会话 / 纯聊天会话走意图识别，已有课程会话走课堂答疑
  const sendPromptText = async (value: string): Promise<void> => {
    if (!value.trim() || sending || streaming || chatThinking) return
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

  // 发送消息：把待发送附件以文件名与大小列表附在正文末尾，随后清空输入
  const handleSend = async (files: File[] = []): Promise<void> => {
    const raw = input.trim()
    if ((!raw && files.length === 0) || sending || streaming || chatThinking) return
    setInput('')
    const attachmentText =
      files.length === 0
        ? ''
        : `\n\n[附件]\n${files
            .map((file) => `- ${file.name}（${Math.max(1, Math.round(file.size / 1024))} KB）`)
            .join('\n')}`
    const value = (raw || '请查看我上传的附件。') + attachmentText
    await sendPromptText(value)
  }

  // 重试 AI 回复：重新发送该回复之前最近的一条用户消息
  const handleRetryReply = (promptText: string): void => {
    if (simplifyBusy) return
    void sendPromptText(promptText)
  }

  // 编辑用户消息：把原文回填到输入框并聚焦，修改后按正常流程发送
  const handleEditMessage = (text: string): void => {
    setInput(text)
    inputRef.current?.focus()
  }

  const handleQuickStart = (text: string): void => {
    // 示例胶囊也走对话入口：意图识别后先摸底再开课
    if (streaming || chatThinking) return
    void sendConversation(text)
  }

  // 仅当当前会话已绑定产物 id 时，AI 回复下才展示“换个更通俗的方式讲讲”
  const canSimplifyReply = Boolean(sessionId && artifactId)
  const simplifyBusy = interactionStage !== null || streaming || chatThinking || sending
  const handleSimplifyReply = (replyText: string): void => {
    if (simplifyBusy) return
    void simplifyReply(replyText)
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
        ? '有没听懂的地方，直接问老师…'
        : '今天帮你做些什么？输入年级/学科和章节，例如：七年级数学上册 1.2.4 绝对值'

  const composerHint = feynman ? '费曼挑战 · 用自己的话讲一遍' : 'Enter 发送 · Shift+Enter 换行'

  const activeArtifactMessage = [...messages].reverse().find((m) => m.kind === 'artifact')
  const artifactBarId = activeArtifactMessage?.artifactId ?? null
  // 会话标题取当前学习章节（chapterInput 已拼接「学科 章节」），无会话时显示“同步学习”
  const sessionTitle = sessionId ? chapterInput || '同步学习' : '同步学习'
  // 默认会话页：无会话、无消息且未在生成中，展示居中的引导首页（参考 WorkBuddy 默认页）
  const isDefaultPage = !sessionId && messages.length === 0 && !streaming && !chatThinking

  return (
    <div className="flex min-h-0 flex-1">
      {/* 中间：对话与答疑 */}
      <section className="flex min-w-0 flex-1 flex-col bg-white">
        {/* 顶部标题栏：默认会话页只保留右上角设置按钮，其余状态显示会话标题与播放控制 */}
        {isDefaultPage ? (
          <header className="flex h-12 shrink-0 items-center justify-between px-4">
            <Button
              variant="ghost"
              size="icon-sm"
              className="text-muted-foreground hover:text-foreground"
              aria-label="收起或展开左边栏"
              title="收起/展开左边栏"
              onClick={onToggleSidebar}
            >
              <PanelLeft />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              className="text-muted-foreground hover:text-foreground"
              aria-label="打开设置"
              title="设置"
              onClick={onOpenSettings}
            >
              <Settings />
            </Button>
          </header>
        ) : (
        <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-border px-4">
          <div className="flex min-w-0 items-center gap-2">
            <Button
              variant="ghost"
              size="icon-sm"
              className="-ml-1.5 text-muted-foreground hover:text-foreground"
              aria-label="收起或展开左边栏"
              title="收起/展开左边栏"
              onClick={onToggleSidebar}
            >
              <PanelLeft />
            </Button>
            <span className="truncate text-[13px] font-semibold text-foreground">
              {sessionTitle}
            </span>
            {mastered && <Badge variant="success">已掌握</Badge>}
            {streaming && (
              <span className="inline-flex shrink-0 items-center gap-1.5 text-[11px] font-normal text-muted-foreground">
                <Loader2 className="h-3 w-3 animate-spin" />
                正在准备内容…
              </span>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <Button
              variant="ghost"
              size="icon-sm"
              className="text-muted-foreground hover:text-foreground"
              aria-label="从产物中添加文档"
              title={sessionId ? '把已有产物添加到当前对话' : '从产物中添加文档'}
              onClick={() => void openAttachDialog()}
            >
              <Plus />
            </Button>
            {(hasCourseAudio ||
              audioPlaying ||
              playbackRate !== 1 ||
              canResumeCourse ||
              autoPlayCountdown !== null) && (
              <>
                {canResumeCourse && autoPlayCountdown === null && !checkpoint && !feynman && (
                  <Button size="xs" onClick={resumeCourse}>
                    继续上课
                  </Button>
                )}
                {canStartCourse && (
                  <Button
                    size="xs"
                    disabled={courseAudioLoading}
                    onClick={() => void playCourse()}
                  >
                    <Play />
                    {courseAudioLoading ? '加载语音…' : '播放讲解'}
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="xs"
                  className="tabular-nums"
                  onClick={cyclePlaybackRate}
                  aria-label="切换播放倍速"
                  title="切换播放倍速"
                >
                  {playbackRate}x
                </Button>
                {audioPlaying && (
                  <Button variant="outline" size="xs" onClick={toggleAudioPause}>
                    {audioPaused ? <Play /> : <Pause />}
                    {audioPaused ? '继续播放' : '暂停讲解'}
                  </Button>
                )}
              </>
            )}
            <Button
              variant="ghost"
              size="icon-sm"
              className="text-muted-foreground hover:text-foreground"
              aria-label="打开设置"
              title="设置"
              onClick={onOpenSettings}
            >
              <Settings />
            </Button>
          </div>
        </header>
        )}

        <div className="relative min-h-0 flex-1">
          {isDefaultPage ? (
            <div className="h-full overflow-y-auto">
              {/* 默认会话页：居中大标题 + 示例胶囊 + 吉祥物 + 输入框 + 示例列表 + 底部提示 */}
              <div className="mx-auto flex min-h-full w-full max-w-[820px] flex-col px-6 pb-6 pt-[11vh]">
                <div className="flex flex-1 flex-col items-center">
                  <h1 className="text-center text-[32px] font-bold leading-tight tracking-tight text-foreground">
                    AI 同步教辅伴学，我帮你
                  </h1>
                  <div className="mt-9 flex w-full items-center justify-between gap-4">
                    <div className="flex flex-1 flex-wrap items-center justify-center gap-2">
                      {EXAMPLES.map((example) => (
                        <Suggestion
                          key={example}
                          disabled={streaming}
                          onClick={() => handleQuickStart(example)}
                          
                        >
                          {example}
                        </Suggestion>
                      ))}
                    </div>
                    <Mascot className="hidden h-14 sm:block" />
                  </div>
                  <div className="mt-5 w-full">
                    <ChatComposer
                      value={input}
                      onChange={setInput}
                      onSend={(files) => void handleSend(files)}
                      sending={sending || chatThinking}
                      streaming={streaming}
                      placeholder={placeholder}
                      hint={composerHint}
                      hideHint
                      variant="hero"
                      onAttach={() => void openAttachDialog()}
                      maxLength={CHAT_MAX_LENGTH}
                      textareaRef={inputRef}
                      sessionId={sessionId}
                    />
                  </div>
                  <div className="mt-6 flex w-full max-w-[760px] flex-col items-start gap-2.5">
                    {EXAMPLES.map((example) => (
                      <Suggestion
                        key={`suggest-${example}`}
                        showArrow
                        disabled={streaming}
                        onClick={() => handleQuickStart(example)}
                        
                      >
                        {example}
                      </Suggestion>
                    ))}
                  </div>
                  <p className="mt-auto pt-10 text-center text-[11px] text-muted-foreground/70">
                    内容由 AI 生成，请核实重要信息
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <MessageScrollerProvider autoScroll defaultScrollPosition="end">
              <MessageScroller>
                <MessageScrollerViewport>
                  <MessageScrollerContent className="mx-auto w-full max-w-[760px] gap-6 px-6 py-6">
              {/* 学习流程提示条：倒计时 / 检查点 / 费曼挑战 / 错误 */}
              {(autoPlayCountdown !== null || checkpoint || feynman || error) && (
                <div className="space-y-2">
                  {autoPlayCountdown !== null && (
                    <StatusBanner
                      tone="warning"
                      role="status"
                      icon={<Clock />}
                      actions={
                        <>
                          <Button size="sm" onClick={startPlaybackNow}>
                            立即播放
                          </Button>
                          <Button size="sm" variant="outline" onClick={cancelAutoPlay}>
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
                          <Button size="sm" variant="outline" onClick={() => void retryCheckpoint()}>
                            没听懂，再讲讲
                          </Button>
                          <Button size="sm" onClick={continueAfterCheckpoint}>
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
                        <Button size="sm" variant="outline" onClick={skipFeynman}>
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
                            <Button size="sm" variant="outline" onClick={() => void retryError()}>
                              重试语音
                            </Button>
                          )}
                          {Boolean(errorCode) &&
                            errorCode !== 'TTS_FAILED' &&
                            errorCode !== 'NOT_CONFIGURED' &&
                            chapterInput && (
                              <Button size="sm" variant="outline" onClick={() => void retryError()}>
                                重试
                              </Button>
                            )}
                          {errorCode === 'NOT_CONFIGURED' && (
                            <Button size="sm" variant="outline" onClick={onOpenSettings}>
                              去设置
                            </Button>
                          )}
                          <Button size="sm" variant="ghost" onClick={clearError}>
                            关闭
                          </Button>
                        </>
                      }
                    >
                      {error}
                    </StatusBanner>
                  )}
                </div>
              )}

              {/* 本课产物消息条：单产物直接打开，多产物可展开列表逐项打开 */}
              {artifactBarId &&
                (() => {
                  const only = sessionArtifacts[0]
                  // 关联列表为空时不显示卡片（产物数据加载中的短暂状态）
                  if (!only) return null
                  // 单产物：产物名直接跟在「本课产物：」后一行显示，点击打开右侧预览
                  if (sessionArtifacts.length === 1) {
                    return (
                      <button
                        type="button"
                        aria-label={`查看产物：${only.title || '未命名产物'}`}
                        onClick={() => openArtifact(only.id)}
                        className="flex w-full items-center gap-3 rounded-[12px] border border-border bg-white p-3 text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30"
                      >
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-muted text-foreground">
                          <FileText className="h-4 w-4" />
                        </span>
                        <span className="min-w-0 flex-1 truncate text-[13px] font-medium leading-5 text-foreground">
                          <span className="text-muted-foreground">本课产物：</span>
                          {only.title || '未命名产物'}
                        </span>
                      </button>
                    )
                  }
                  // 多产物：按钮控制列表展开/收起，点击列表项打开右侧预览
                  const expanded = artifactListOpen
                  const toggle = (): void => setArtifactListOpen((prev) => !prev)
                  return (
                    <div className="w-full rounded-[12px] border border-border bg-white p-3 text-left">
                      <div className="flex items-center gap-3">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-muted text-foreground">
                          <FileText className="h-4 w-4" />
                        </span>
                        <span className="min-w-0 flex-1 text-[11px] leading-4 text-muted-foreground">
                          {`本课产物（${sessionArtifacts.length}）`}
                        </span>
                        <Button
                          variant="ghost"
                          size="xs"
                          aria-expanded={expanded}
                          onClick={toggle}
                          className="shrink-0"
                        >
                          {expanded ? '收起' : '展开'}
                          <ChevronDown
                            className={cn(
                              'h-3.5 w-3.5 transition-transform',
                              expanded && 'rotate-180'
                            )}
                          />
                        </Button>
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
                                  ? 'bg-accent font-medium text-foreground'
                                  : 'text-foreground hover:bg-accent'
                              )}
                            >
                              <FileText className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                              <span className="min-w-0 flex-1 truncate">
                                {art.title || '未命名产物'}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )
                })()}

              {messages.length === 0 && !streaming ? (
                <MessageScrollerItem>
                <div className="flex flex-col items-center gap-6 py-16">
                  <div className="flex flex-col items-center text-center">
                    <h2 className="text-xl font-semibold tracking-tight text-foreground">
                      开始一次新的学习
                    </h2>
                    <p className="mt-2 max-w-sm text-[13px] leading-relaxed text-muted-foreground">
                      输入想学的章节或知识点，生成结构化讲义，边听边问。
                    </p>
                  </div>
                  <div className="flex w-full max-w-xl flex-wrap justify-center gap-2">
                    {EXAMPLES.map((example) => (
                      <button
                        key={example}
                        type="button"
                        disabled={streaming}
                        onClick={() => handleQuickStart(example)}
                        className="rounded-full border border-border bg-white px-3 py-1.5 text-[13px] text-foreground transition-colors hover:bg-[#f7f7f7] disabled:pointer-events-none disabled:opacity-50"
                      >
                        {example}
                      </button>
                    ))}
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={streaming}
                    onClick={() => void openAttachDialog()}
                  >
                    <FileText />
                    从产物中添加文档
                  </Button>
                </div>
                </MessageScrollerItem>
              ) : (
                <>
                  {(() => {
                    const visibleMessages = messages.filter((m) => m.kind !== 'artifact')
                    return visibleMessages.map((message, index) => {
                      // 等待中的占位消息（“我来看看…”）实时挂上本轮思考过程
                      const isPendingPlaceholder =
                        message.role === 'assistant' && message.text === '我来看看…'
                      const liveTrace =
                        isPendingPlaceholder && chatTrace && chatTrace.items.length > 0
                          ? {
                              trace: chatTrace.items,
                              traceMs: chatTrace.durationMs,
                              traceRunning: chatTrace.running,
                            }
                          : {}
                      // 重试：找到该 AI 回复之前最近的一条用户消息并重新发送
                      const previousUserText =
                        message.role === 'assistant'
                          ? [...visibleMessages.slice(0, index)]
                              .reverse()
                              .find(
                                (item) =>
                                  item.role === 'user' &&
                                  item.text.trim() !== '' &&
                                  item.text !== '我来看看…'
                              )?.text
                          : undefined
                      return (
                        <MessageScrollerItem
                          key={message.id}
                          messageId={message.id}
                          scrollAnchor={message.role === 'user'}
                        >
                          <ChatMessage
                            messageId={message.id}
                            role={message.role}
                            text={message.text}
                            createdAt={message.createdAt}
                            trace={message.trace}
                            traceMs={message.traceMs}
                            {...liveTrace}
                            canSimplify={canSimplifyReply}
                            simplifyBusy={simplifyBusy}
                            onSimplify={handleSimplifyReply}
                            actionsBusy={simplifyBusy}
                            onEdit={message.role === 'user' ? handleEditMessage : undefined}
                            onRetry={
                              message.role === 'assistant' && previousUserText
                                ? () => handleRetryReply(previousUserText)
                                : undefined
                            }
                            speakPhase={
                              chatSpeech?.messageId === message.id ? chatSpeech.phase : null
                            }
                            onSpeak={
                              message.role === 'assistant'
                                ? () => void speakChatMessage(message.id, message.text)
                                : undefined
                            }
                          />
                        </MessageScrollerItem>
                      )
                    })
                  })()}

                  {/* 进行中的思考过程（意图判定 / 学情摸底 / 课程生成）：默认收起，随步骤实时更新 */}
                  {chatTrace && chatTrace.items.length > 0 && (chatThinking || streaming) && (
                    <MessageScrollerItem>
                      <ChatTrace
                        items={chatTrace.items}
                        durationMs={chatTrace.durationMs}
                        running={chatTrace.running}
                        className="min-w-0 flex-1"
                      />
                    </MessageScrollerItem>
                  )}
                  {streaming && (
                    <MessageScrollerItem>
                      <ChatTyping
                        label={
                          teachingBlockCount === 0
                            ? '正在生成同步教辅内容，请稍候…'
                            : `正在生成内容… 已生成 ${teachingBlockCount} 张卡片`
                        }
                      />
                    </MessageScrollerItem>
                  )}
                  {chatThinking && (
                    <MessageScrollerItem>
                      <ChatTyping label="正在思考…" />
                    </MessageScrollerItem>
                  )}
                  {interactionStage === 'text' && (
                    <MessageScrollerItem>
                      <ChatTyping label="正在生成回答…" />
                    </MessageScrollerItem>
                  )}
                  {interactionStage === 'voice' && (
                    <MessageScrollerItem>
                      <ChatTyping label="回答已生成，正在生成语音…" />
                    </MessageScrollerItem>
                  )}
                </>
              )}
                  </MessageScrollerContent>
                </MessageScrollerViewport>
                <MessageScrollerButton />
              </MessageScroller>
            </MessageScrollerProvider>
          )}
        </div>

        {/* 底部输入区：默认会话页的输入框在引导区内，这里只在对话状态显示 */}
        {!isDefaultPage && (
          <div className="shrink-0 px-6 pb-4 pt-2">
            <ChatComposer
              value={input}
              onChange={setInput}
              onSend={(files) => void handleSend(files)}
              sending={sending || chatThinking}
              streaming={streaming}
              placeholder={placeholder}
              hint={composerHint}
              maxLength={CHAT_MAX_LENGTH}
              textareaRef={inputRef}
              sessionId={sessionId}
            />
          </div>
        )}
      </section>

      {/* 右侧：产物预览面板（可关闭、可拖动调宽） */}
      {artifactOpen && (
        <>
          <div
            role="separator"
            aria-orientation="vertical"
            title="拖动调整产物面板宽度"
            onMouseDown={beginResize}
            className="w-px shrink-0 cursor-col-resize bg-transparent transition-colors hover:bg-[#d0d0d0] active:bg-[#d0d0d0]"
          />
          <section
            className="flex min-h-0 min-w-0 shrink-0 flex-col border-l border-border bg-white"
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
                    <label
                      className="flex items-center gap-1.5 text-[12px] text-muted-foreground"
                      title="播放时自动滚动到当前讲解区块"
                    >
                      <span>跟随滚动</span>
                      <Switch checked={followPlayback} onCheckedChange={handleFollowPlaybackChange} />
                    </label>
                  )}
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="text-muted-foreground hover:text-foreground"
                    onClick={() => {
                      exitQuiz()
                      openArtifact(null)
                    }}
                    aria-label="关闭产物面板"
                    title="关闭产物面板"
                  >
                    <X />
                  </Button>
                </>
              }
            />
            {!quizMode && sessionId && (
              <div className="flex shrink-0 items-center gap-1.5 overflow-x-auto overflow-y-hidden border-b border-border px-3 py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {sessionArtifacts.map((art) => (
                  <button
                    key={art.id}
                    type="button"
                    onClick={() => openArtifact(art.id)}
                    title={art.title || '未命名产物'}
                    className={cn(
                      'max-w-[170px] shrink-0 truncate rounded-full border px-2.5 py-1 text-[12px] transition-colors',
                      openArtifactId === art.id
                        ? 'border-[#d0d0d0] bg-[#f2f2f2] font-medium text-foreground'
                        : 'border-transparent text-muted-foreground hover:bg-[#f7f7f7] hover:text-foreground'
                    )}
                  >
                    {art.title || '未命名产物'}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => void openAttachDialog()}
                  title="把已有产物添加到当前对话"
                  className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-dashed border-border px-2.5 py-1 text-[12px] text-muted-foreground transition-colors hover:border-[#c9c9c9] hover:text-foreground"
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

      <Dialog open={attachOpen} onOpenChange={(open) => setAttachOpen(open)}>
        <DialogContent className="max-w-[520px] overflow-hidden">
          <DialogHeader>
            <DialogTitle>从产物中添加文档</DialogTitle>
            <DialogDescription>
              {sessionId
                ? '把已有产物添加到当前对话，在右侧预览区切换查看。'
                : '选择一份已有产物添加进来，会新建一条会话，可在右侧预览区查看并针对文档内容向老师提问。'}
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-72 space-y-1 overflow-y-auto overflow-x-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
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
                className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-[13px] transition-colors hover:bg-[#f2f2f2]"
              >
                <span className="min-w-0 flex-1 truncate">{art.title || '未命名产物'}</span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {art.block_count} 张
                </span>
              </button>
            ))}
            {attachError && <p className="text-xs text-destructive">{attachError}</p>}
          </div>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline" size="sm">
                关闭
              </Button>
            </DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <SelectionPopover
        containerRef={cardPanelRef}
        onAsk={(text) => void askSelection(activeBlockId, text)}
      />
    </div>
  )
}
