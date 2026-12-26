import {
  Fragment,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactElement,
} from 'react'
import {
  CircleAlert,
  Clock,
  Loader2,
  MessageCircleQuestion,
  Maximize2,
  Minimize2,
  PanelLeft,
  PanelRightClose,
  Pause,
  Play,
  TriangleAlert,
} from 'lucide-react'
import type { ArtifactDTO } from '@shared/schemas/ipc'
import { useLessonStore } from '../stores/useLessonStore'
import { Badge } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import { Switch } from '../components/ui/switch'
import { ScrollArea } from '../components/ui/scroll-area'
import PanelHeader from '../components/common/PanelHeader'
import ConfirmDialog from '../components/common/ConfirmDialog'
import StatusBanner from '../components/chat/StatusBanner'
import ChatMessage, { ChatMessageActions, ChatTyping } from '../components/chat/ChatMessage'
import ChatTrace from '../components/chat/ChatTrace'
import ChatComposer from '../components/chat/ChatComposer'
import UserMessageToc from '../components/chat/UserMessageToc'
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from '../components/ui/message-scroller'
import LessonPreview from '../components/textbook/LessonPreview'
import ArtifactCard from '../components/artifacts/ArtifactCard'
import ArtifactViewer from '../components/artifacts/ArtifactViewer'
import ChatAutoScroll from '../components/chat/ChatAutoScroll'
import { Message, MessageContent } from '../components/ui/message'
import QuizPage from '../components/textbook/QuizPage'
import SelectionPopover from '../components/tracker/SelectionPopover'
import { cn } from '@renderer/lib/utils'
import { formatA2uiActionMessage, type A2uiActionPayload } from '@renderer/utils/a2ui'
import { filesToChatImages } from '@renderer/utils/chatAttachments'
import type { ChatImage } from '@shared/schemas/event.schema'

interface Props {
  onOpenSettings: () => void
  onToggleSidebar: () => void
}

const EXAMPLES = [
  '七年级数学上册 1.2.3 相反数',
  '七年级数学上册 1.2.4 绝对值',
  '七年级数学上册 1.1 正数和负数',
]

const CHAT_MAX_LENGTH = 10000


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
  const clearError = useLessonStore((s) => s.clearError)
  const retryError = useLessonStore((s) => s.retryError)
  const replayBlock = useLessonStore((s) => s.replayBlock)
  const askSelection = useLessonStore((s) => s.askSelection)
  const clickChip = useLessonStore((s) => s.clickChip)
  const simplifyReply = useLessonStore((s) => s.simplifyReply)
  const adjustPace = useLessonStore((s) => s.adjustPace)
  const sendConversation = useLessonStore((s) => s.sendConversation)
  const stopConversation = useLessonStore((s) => s.stopConversation)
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
  const quizMode = useLessonStore((s) => s.quizMode)
  const exitQuiz = useLessonStore((s) => s.exitQuiz)
  const enterQuiz = useLessonStore((s) => s.enterQuiz)
  const continueAfterCheckpoint = useLessonStore((s) => s.continueAfterCheckpoint)
  const retryCheckpoint = useLessonStore((s) => s.retryCheckpoint)
  const startPlaybackNow = useLessonStore((s) => s.startPlaybackNow)
  const cancelAutoPlay = useLessonStore((s) => s.cancelAutoPlay)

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
  // 正在编辑的历史用户消息 id；非空时发送会走编辑重发确认流程
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null)
  const [confirmEditOpen, setConfirmEditOpen] = useState(false)
  // 待确认的编辑内容与附件：确认弹窗期间保留，取消后可继续修改
  const pendingEditRef = useRef<{ value: string; images: ChatImage[] } | null>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const cardPanelRef = useRef<HTMLDivElement>(null)
  const panelScrollRef = useRef<HTMLDivElement>(null)
  // 对话区当前宽度：只有够宽时才显示右侧悬浮的用户发言目录，避免盖住消息正文
  const chatSectionRef = useRef<HTMLElement>(null)
  const [chatWidth, setChatWidth] = useState(0)
  // 产物预览是否全屏（覆盖整个应用窗口，Esc 或点退出全屏恢复）
  const [previewFullscreen, setPreviewFullscreen] = useState(false)

  useEffect(() => {
    // 页面刷新/重开后恢复上次打开的会话与进行中状态
    void restoreActiveSession()
  }, [restoreActiveSession])

  useEffect(() => {
    const el = chatSectionRef.current
    if (!el) return
    // 先同步量一次当前宽度，后续宽度变化交给 ResizeObserver
    setChatWidth(el.getBoundingClientRect().width)
    const observer = new ResizeObserver((entries) => {
      setChatWidth(entries[0]?.contentRect.width ?? 0)
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // 切换会话后退出编辑态并聚焦输入框（消息滚动跟随由 MessageScroller 处理）
  useEffect(() => {
    setEditingMessageId(null)
    setConfirmEditOpen(false)
    pendingEditRef.current = null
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

  // 统一发送入口：所有用户发言都走普通对话（Pi Agent，带 save_artifact 等工具），已有会话直接续在当前会话里
  const sendPromptText = async (value: string, images?: ChatImage[]): Promise<void> => {
    if (!value.trim() || streaming || chatThinking) return
    setEditingMessageId(null)
    await sendConversation(value, false, images)
  }

  // 发送消息：正文附带文件名与大小清单；图片额外转 base64 随模型请求发送
  const handleSend = async (files: File[] = []): Promise<void> => {
    const raw = input.trim()
    if ((!raw && files.length === 0) || streaming || chatThinking) return
    let images: ChatImage[] = []
    try {
      images = await filesToChatImages(files)
    } catch (err) {
      console.error('读取图片附件失败', err)
      return
    }
    const attachmentText =
      files.length === 0
        ? ''
        : `\n\n[附件]\n${files
            .map((file) => `- ${file.name}（${Math.max(1, Math.round(file.size / 1024))} KB）`)
            .join('\n')}`
    const value = (raw || '请查看我上传的附件。') + attachmentText
    const editTargetId = editingMessageId
    if (editTargetId) {
      // 编辑历史消息重发：目标消息之后还有历史时先弹确认框提示将删除后续对话；
      // 目标就是最后一条（后面没有历史）时直接发送替换，不需要删除确认
      const editIndex = messages.findIndex((m) => m.id === editTargetId)
      // 后续历史只算真实对话与产物卡片，忽略「我来看看…」等仅用于加载态的占位消息
      const hasLaterHistory =
        editIndex >= 0 &&
        messages
          .slice(editIndex + 1)
          .some((m) => m.kind === 'artifact' || (m.text.trim() !== '' && m.text !== '我来看看…'))
      if (hasLaterHistory) {
        pendingEditRef.current = { value, images }
        setConfirmEditOpen(true)
        return
      }
      setEditingMessageId(null)
      setInput('')
      await sendConversation(value, false, images, editTargetId)
      return
    }
    setInput('')
    await sendPromptText(value, images)
  }

  // 确认编辑重发：按目标消息 id 截断该条及其后历史并发送，随后退出编辑态
  const handleConfirmEdit = (): void => {
    const pending = pendingEditRef.current
    const targetId = editingMessageId
    pendingEditRef.current = null
    setConfirmEditOpen(false)
    setEditingMessageId(null)
    if (!pending || !targetId) return
    setInput('')
    void sendConversation(pending.value, false, pending.images, targetId)
  }

  // 取消编辑：清除编辑态，保留输入框内已修改的文案供继续调整
  const handleCancelEdit = (): void => {
    setEditingMessageId(null)
    pendingEditRef.current = null
  }

  // 重试 AI 回复：重新发送该回复之前最近的一条用户消息
  const handleRetryReply = (promptText: string): void => {
    if (simplifyBusy) return
    void sendPromptText(promptText)
  }

  // 编辑用户消息：回填原文并记录目标消息 id 与编辑态，发送时再确认截断范围
  const handleEditMessage = (text: string, messageId: string): void => {
    setInput(text)
    setEditingMessageId(messageId)
    inputRef.current?.focus()
  }

  // A2UI 界面交互（如试卷点击“提交”）：把用户填写/选择的内容拼成一条用户发言发给模型判题
  const handleA2uiAction = (action: A2uiActionPayload): void => {
    if (streaming || chatThinking) return
    const text = formatA2uiActionMessage(action)
    if (!text.trim()) return
    setEditingMessageId(null)
    // 界面操作直接作为内部消息回传给模型，不在聊天区显示用户气泡
    void sendConversation(text, true)
  }

  const handleQuickStart = (text: string): void => {
    // 示例胶囊也走对话入口：意图识别后先摸底再开课
    if (streaming || chatThinking) return
    setEditingMessageId(null)
    void sendConversation(text)
  }

  // 仅当当前会话已绑定产物 id 时，AI 回复下才展示“换个更通俗的方式讲讲”
  const canSimplifyReply = Boolean(sessionId && artifactId)
  const simplifyBusy = interactionStage !== null || streaming || chatThinking
  const handleSimplifyReply = (replyText: string): void => {
    if (simplifyBusy) return
    void simplifyReply(replyText)
  }

  const handleFollowPlaybackChange = (checked: boolean): void => {
    setFollowPlayback(checked)
    localStorage.setItem('study.followPlayback', checked ? '1' : '0')
  }

  // openArtifactId 非空即打开右侧面板；可以是当前产物，也可以是同会话的其他产物
  const artifactOpen = Boolean(openArtifactId)
  const openArtifactDto = openArtifactId
    ? sessionArtifacts.find((item) => item.id === openArtifactId)
    : undefined
  // 右侧正在只读预览文档产物（md/html）：讲义走实时交互视图，文档走 ArtifactViewer
  const viewingDocument = Boolean(
    openArtifactId &&
      (openArtifactDto ? openArtifactDto.kind === 'document' : openArtifactId !== artifactId)
  )

  // 当前打开的是文档产物但只读详情还没取到（恢复会话、刷新后进入）时补拉一次
  useEffect(() => {
    if (!viewingDocument || !openArtifactId || previewArtifactDetail) return
    openArtifact(openArtifactId)
  }, [viewingDocument, openArtifactId, previewArtifactDetail, openArtifact])

  // 产物面板开关、拖动宽度、切换会话或进出答题页后重新量一次对话区宽度（窗口被遮挡时 ResizeObserver 不回调，这里兜底）
  useEffect(() => {
    const el = chatSectionRef.current
    if (!el) return
    setChatWidth(el.getBoundingClientRect().width)
  }, [artifactOpen, artifactWidth, sessionId, quizMode])

  // 预览面板收起时自动退出全屏；全屏时按 Esc 退出
  useEffect(() => {
    if (!artifactOpen) setPreviewFullscreen(false)
  }, [artifactOpen])

  useEffect(() => {
    if (!previewFullscreen) return
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setPreviewFullscreen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [previewFullscreen])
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
    !quizMode
  const previewBlocks = useMemo(() => [...blocks, ...Object.values(variants)], [blocks, variants])

  const composerHint = 'Enter 发送 · Shift+Enter 换行'

  // 用户发言目录：只列真实用户消息（跳过占位与产物消息），文本压成单行
  const userTocItems = useMemo(
    () =>
      messages
        .filter(
          (m) =>
            m.role === 'user' &&
            m.kind !== 'artifact' &&
            m.text.trim() !== '' &&
            m.text !== '我来看看…'
        )
        .map((m) => ({ id: m.id, text: m.text.replace(/\s+/g, ' ').trim() })),
    [messages]
  )
  // 会话标题取当前学习章节（chapterInput 已拼接「学科 章节」），无会话时显示“同步教辅”
  const sessionTitle = sessionId ? chapterInput || '同步教辅' : '同步教辅'
  // 默认会话页：无会话、无消息且未在生成中，展示居中的引导首页（参考 WorkBuddy 默认页）
  const isDefaultPage = !sessionId && messages.length === 0 && !streaming && !chatThinking
  // 自动贴底的内容指纹：消息文本、思考过程、课程卡片或答疑流式输出变化时都会改变
  const lastMessage = messages[messages.length - 1]
  const lastTraceItem = chatTrace?.items[chatTrace.items.length - 1]
  const followTick = [
    messages.length,
    lastMessage?.text.length ?? 0,
    chatTrace?.items.length ?? 0,
    lastTraceItem ? JSON.stringify(lastTraceItem).length : 0,
    blocks.length,
    narration.length,
    interactionStage ?? '',
    streaming ? 'streaming' : '',
  ].join(':')
  const userMessageCount = messages.reduce((count, item) => count + (item.role === 'user' ? 1 : 0), 0)

  // 右侧产物面板标题、收起动作与内容体（普通右侧面板与全屏预览共用）
  const previewTitle = quizMode
    ? '同步小测'
    : viewingDocument
      ? previewArtifactDetail?.title || openArtifactDto?.title || '产物预览'
      : chapterInput || '本课产物'
  const closePreview = (): void => {
    exitQuiz()
    openArtifact(null)
  }
  const previewBody = quizMode ? (
    <ScrollArea className="min-h-0 flex-1">
      <QuizPage />
    </ScrollArea>
  ) : viewingDocument ? (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden p-3">
      <ArtifactViewer
        detail={previewArtifactDetail}
        showHeader={false}
        className="rounded-lg"
        emptyText={previewArtifactDetail ? '该产物暂无内容' : '正在加载产物预览…'}
      />
    </div>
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
  )

  return (
    <div className="flex min-h-0 flex-1">
      {/* 中间：对话与答疑 */}
      <section ref={chatSectionRef} className="flex min-w-0 flex-1 flex-col bg-white">
        {/* 顶部标题栏：默认会话页只保留右上角设置按钮，其余状态显示会话标题与播放控制 */}
        {isDefaultPage ? (
          <header className="flex h-12 shrink-0 items-center justify-between px-4 pr-36 [-webkit-app-region:drag]">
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
          </header>
        ) : (
        <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-border px-4 pr-36 [-webkit-app-region:drag]">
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
            {(hasCourseAudio ||
              audioPlaying ||
              playbackRate !== 1 ||
              canResumeCourse ||
              autoPlayCountdown !== null) && (
              <>
                {canResumeCourse && autoPlayCountdown === null && !checkpoint && (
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
          </div>
        </header>
        )}

        <div className="relative min-h-0 flex-1">
          {isDefaultPage ? (
            <ScrollArea className="h-full">
              {/* 默认会话页：输入框垂直居中 + 底部提示 */}
              <div className="mx-auto flex min-h-full w-full max-w-[820px] flex-col px-6 pb-6 pt-6">
                <div className="flex flex-1 items-center justify-center">
                  <div className="w-full">
                    <ChatComposer
                      value={input}
                      onChange={setInput}
                      onSend={(files) => void handleSend(files)}
                      sending={chatThinking}
                      onStop={stopConversation}
                      streaming={streaming}
                      placeholder=""
                      hint={composerHint}
                      hideHint
                      variant="hero"
                      maxLength={CHAT_MAX_LENGTH}
                      textareaRef={inputRef}
                      sessionId={sessionId}
                      editing={Boolean(editingMessageId)}
                      onCancelEdit={handleCancelEdit}
                    />
                  </div>
                </div>
                <p className="pt-10 text-center text-[11px] text-muted-foreground/70">
                  内容由 AI 生成，请核实重要信息
                </p>
              </div>
            </ScrollArea>
          ) : (
            <MessageScrollerProvider autoScroll defaultScrollPosition="end">
              <MessageScroller>
                <ChatAutoScroll
                  tick={followTick}
                  userMessageCount={userMessageCount}
                  active={!isDefaultPage}
                />
                <MessageScrollerViewport>
                  <MessageScrollerContent className="mx-auto w-full max-w-[760px] gap-6 px-6 py-6">
              {/* 学习流程提示条：倒计时 / 检查点 / 错误 */}
              {(autoPlayCountdown !== null || checkpoint || error) && (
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

              {messages.length === 0 && !streaming ? (
                <MessageScrollerItem>
                <div className="flex flex-col items-center gap-6 py-16">
                  <div className="flex flex-col items-center text-center">
                    <h2 className="text-xl font-semibold tracking-tight text-foreground">
                      开始新的对话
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
                </div>
                </MessageScrollerItem>
              ) : (
                <>
                  {(() => {
                    // 占位消息（“我来看看…”与空文本）只在等待期间由加载提示承担，不进入消息列表
                    const visibleMessages = messages.filter(
                      (m) => m.kind !== 'artifact' && m.text.trim() !== '' && m.text !== '我来看看…'
                    )
                    const artifactsById = new Map(sessionArtifacts.map((art) => [art.id, art]))
                    // 产物卡片固定跟在它所在那一轮（同一条用户消息之后）的最后一条 AI 回复后面，不受后续新消息影响
                    const artifactsAfter = new Map<string, ArtifactDTO[]>()
                    const placed = new Set<string>()
                    messages.forEach((m, i) => {
                      if (m.kind !== 'artifact' || !m.artifactId) return
                      const art = artifactsById.get(m.artifactId)
                      if (!art) return
                      // 锚点：本轮里排在产物消息之后的最后一条可见回复；本轮还没回复时退回本轮的用户消息
                      let anchorId: string | null = null
                      for (let j = i + 1; j < messages.length; j += 1) {
                        const next = messages[j]
                        if (next.role === 'user') break
                        if (
                          next.kind !== 'artifact' &&
                          next.text.trim() !== '' &&
                          next.text !== '我来看看…'
                        ) {
                          anchorId = next.id
                        }
                      }
                      if (!anchorId) {
                        for (let j = i - 1; j >= 0; j -= 1) {
                          if (messages[j].role === 'user') {
                            anchorId = messages[j].id
                            break
                          }
                        }
                      }
                      if (!anchorId) return
                      const list = artifactsAfter.get(anchorId) ?? []
                      list.push(art)
                      artifactsAfter.set(anchorId, list)
                      placed.add(art.id)
                    })
                    // 没有对应产物消息的产物（手动添加到会话的）统一放在消息流末尾
                    const trailingArtifacts = sessionArtifacts.filter((art) => !placed.has(art.id))
                    // 产物卡片本体（不带滚动项包裹）：和本轮回复的操作行一起放进同一个滚动项
                    const renderArtifactCardBody = (art: ArtifactDTO): ReactElement => (
                      <Message key={`artifact-${art.id}`}>
                        <MessageContent>
                          <ArtifactCard
                            artifact={art}
                            open={openArtifactId === art.id}
                            onOpen={() => openArtifact(art.id)}
                          />
                        </MessageContent>
                      </Message>
                    )
                    return (
                      <>
                        {visibleMessages.map((message, index) => {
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
                          const turnArtifacts = artifactsAfter.get(message.id) ?? []
                          // 本轮带产物时：操作行（时间/复制/朗读/赞踩/重试）延后到产物卡片下方渲染
                          const deferActions = message.role === 'assistant' && turnArtifacts.length > 0
                          return (
                            <Fragment key={message.id}>
                              <MessageScrollerItem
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
                                  onA2uiAction={
                                    message.role === 'assistant' ? handleA2uiAction : undefined
                                  }
                                  speakPhase={
                                    chatSpeech?.messageId === message.id ? chatSpeech.phase : null
                                  }
                                  onSpeak={
                                    message.role === 'assistant'
                                      ? () => void speakChatMessage(message.id, message.text)
                                      : undefined
                                  }
                                  deferActions={deferActions}
                                />
                              </MessageScrollerItem>
                              {turnArtifacts.length > 0 && (
                                <MessageScrollerItem>
                                  <div className="flex w-full min-w-0 flex-col gap-2">
                                    {turnArtifacts.map(renderArtifactCardBody)}
                                    {deferActions && (
                                      <ChatMessageActions
                                        messageId={message.id}
                                        text={message.text}
                                        createdAt={message.createdAt}
                                        canSimplify={canSimplifyReply}
                                        simplifyBusy={simplifyBusy}
                                        onSimplify={handleSimplifyReply}
                                        speakPhase={
                                          chatSpeech?.messageId === message.id
                                            ? chatSpeech.phase
                                            : null
                                        }
                                        onSpeak={() => void speakChatMessage(message.id, message.text)}
                                        onRetry={
                                          previousUserText
                                            ? () => handleRetryReply(previousUserText)
                                            : undefined
                                        }
                                        actionsBusy={simplifyBusy}
                                      />
                                    )}
                                  </div>
                                </MessageScrollerItem>
                              )}
                            </Fragment>
                          )
                        })}
                        {trailingArtifacts.map((art) => (
                          <MessageScrollerItem key={`artifact-${art.id}`}>
                            {renderArtifactCardBody(art)}
                          </MessageScrollerItem>
                        ))}
                      </>
                    )
                  })()}

                  {/* 进行中的思考过程：等待回复时直接显示思考面板（还没有快照时标题为「正在思考…」），随步骤实时更新 */}
                  {(chatThinking ||
                    interactionStage === 'text' ||
                    (streaming && chatTrace && chatTrace.items.length > 0)) && (
                    <MessageScrollerItem>
                      <ChatTrace
                        items={chatTrace?.items ?? []}
                        durationMs={chatTrace?.durationMs ?? 0}
                        running={chatTrace ? chatTrace.running : true}
                        traceKey={chatTrace?.traceKey}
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
                {/* 右侧悬浮的用户发言目录：只有对话区两侧留出空白（正文居中 760px 之外）才显示，避免刻度压到右对齐的用户消息气泡 */}
                {chatWidth >= 824 && <UserMessageToc items={userTocItems} />}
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
              sending={chatThinking}
              onStop={stopConversation}
              streaming={streaming}
              placeholder=""
              hint={composerHint}
              maxLength={CHAT_MAX_LENGTH}
              textareaRef={inputRef}
              sessionId={sessionId}
              editing={Boolean(editingMessageId)}
              onCancelEdit={handleCancelEdit}
            />
          </div>
        )}
      </section>

      {/* 右侧：产物预览面板（可收起、可拖动调宽，可全屏预览） */}
      {artifactOpen && previewFullscreen && (
        <div className="fixed inset-0 z-50 flex min-h-0 min-w-0 flex-col bg-white">
          {/* 全屏标题栏：不带 pr-36，操作图标保持在窗口右上角（与右侧面板标题栏位置一致）；
              显式声明 drag，按钮单独 no-drag——否则底下对话区 header 的拖拽区域会吞掉这一条上的点击 */}
          <PanelHeader
            className="[-webkit-app-region:drag]"
            title={<span className="min-w-0 truncate">{previewTitle}</span>}
            actions={
              <>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="text-muted-foreground hover:text-foreground [-webkit-app-region:no-drag]"
                  onClick={() => setPreviewFullscreen(false)}
                  aria-label="退出全屏"
                  title="退出全屏（Esc）"
                >
                  <Minimize2 />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="text-muted-foreground hover:text-foreground [-webkit-app-region:no-drag]"
                  onClick={closePreview}
                  aria-label="收起预览框"
                  title="收起预览框"
                >
                  <PanelRightClose />
                </Button>
              </>
            }
          />
          <div className="flex min-h-0 min-w-0 flex-1 flex-col [-webkit-app-region:no-drag]">
            {previewBody}
          </div>
        </div>
      )}
      {artifactOpen && !previewFullscreen && (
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
              title={<span className="min-w-0 truncate">{previewTitle}</span>}
              actions={
                <>
                  {!quizMode && !viewingDocument && (
                    <label
                      className="flex items-center gap-1.5 text-[12px] text-muted-foreground"
                      title="播放时自动滚动到当前讲解区块"
                    >
                      <span>跟随滚动</span>
                      <Switch checked={followPlayback} onCheckedChange={handleFollowPlaybackChange} />
                    </label>
                  )}
                  {!quizMode && (
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="text-muted-foreground hover:text-foreground"
                      onClick={() => setPreviewFullscreen(true)}
                      aria-label="全屏显示"
                      title="全屏显示"
                    >
                      <Maximize2 />
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="text-muted-foreground hover:text-foreground"
                    onClick={closePreview}
                    aria-label="收起预览框"
                    title="收起预览框"
                  >
                    <PanelRightClose />
                  </Button>
                </>
              }
            />
            {previewBody}
          </section>
        </>
      )}


      <SelectionPopover
        containerRef={cardPanelRef}
        onAsk={(text) => void askSelection(activeBlockId, text)}
      />
      <ConfirmDialog
        open={confirmEditOpen}
        onOpenChange={setConfirmEditOpen}
        destructive
        title="编辑并重新发送"
        description="发送后将删除该条消息及其后的全部对话记录，且无法恢复。"
        confirmText="确认发送"
        cancelText="取消"
        onConfirm={handleConfirmEdit}
      />
    </div>
  )
}
