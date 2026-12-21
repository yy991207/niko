import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactElement,
} from 'react'
import { FileText, PanelLeft, Pause, Play, Plus, Send, Trash2, X } from 'lucide-react'
import { useLessonStore } from '../stores/useLessonStore'
import { Badge } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import { Textarea } from '../components/ui/textarea'
import ArtifactPreview from '../components/textbook/ArtifactPreview'
import QuizPage from '../components/textbook/QuizPage'
import SelectionPopover from '../components/tracker/SelectionPopover'
import Markdown from '../components/Markdown'
import { cn } from '@renderer/lib/utils'

interface Props {
  onOpenSettings: () => void
}

const EXAMPLES = [
  '七年级数学上册 1.2.3 相反数',
  '七年级数学上册 1.2.4 绝对值',
  '七年级数学上册 1.1 正数和负数',
]

function formatTime(timestamp: number): string {
  const date = new Date(timestamp)
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(
    date.getMinutes()
  )}`
}

function formatClock(timestamp?: number): string {
  if (!timestamp) return ''
  const date = new Date(timestamp)
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export default function StudyPage({ onOpenSettings }: Props): ReactElement {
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
  const startLesson = useLessonStore((s) => s.startLesson)
  const clearError = useLessonStore((s) => s.clearError)
  const retryError = useLessonStore((s) => s.retryError)
  const replayBlock = useLessonStore((s) => s.replayBlock)
  const askSelection = useLessonStore((s) => s.askSelection)
  const clickChip = useLessonStore((s) => s.clickChip)
  const adjustPace = useLessonStore((s) => s.adjustPace)
  const sendUserInput = useLessonStore((s) => s.sendUserInput)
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
    return Number.isFinite(saved) && saved >= 180 && saved <= 420 ? saved : 256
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
  const chatEndRef = useRef<HTMLDivElement>(null)
  const cardPanelRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void loadSessions()
  }, [loadSessions])

  // 拖动分隔条调整左栏 / 右侧产物面板宽度
  const beginResize =
    (kind: 'sidebar' | 'artifact') =>
    (event: ReactMouseEvent): void => {
      event.preventDefault()
      const onMove = (ev: MouseEvent): void => {
        if (kind === 'sidebar') {
          const next = Math.min(420, Math.max(180, ev.clientX))
          setSidebarWidth(next)
          localStorage.setItem('study.sidebarWidth', String(next))
          return
        }
        const max = Math.max(320, Math.min(960, window.innerWidth - 360))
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

  // 对话区自动滚动到底部
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [messages.length, streaming, blocks.length])

  // 右侧卡片面板打开/切换时回到顶部
  useEffect(() => {
    cardPanelRef.current?.scrollTo({ top: 0 })
  }, [openArtifactId])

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
    if (!value || sending || streaming) return
    setInput('')
    if (!sessionId) {
      await startLesson(value)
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
    if (streaming) return
    void startLesson(text)
  }

  const artifactOpen = Boolean(artifactId) && openArtifactId === artifactId
  const previewBlocks = useMemo(() => [...blocks, ...Object.values(variants)], [blocks, variants])

  const handleDeleteSession = (id: string): void => {
    if (!window.confirm('确定删除这条会话的对话历史吗？产物内容会保留。')) return
    void deleteSession(id)
  }

  return (
    <div className="flex min-h-0 flex-1">
      {/* 左侧：会话历史面板（可收起） */}
      <aside
        className={cn(
          'flex shrink-0 flex-col overflow-hidden border-r bg-card transition-all duration-200',
          !sidebarOpen && 'border-r-0'
        )}
        style={{ width: sidebarOpen ? sidebarWidth : 0 }}
      >
        <div className="p-3">
          <Button className="w-full" onClick={() => newSession()}>
            <Plus />
            新建会话
          </Button>
        </div>
        <div className="px-3 pb-1 text-xs text-muted-foreground">最近会话</div>
        <div className="min-h-0 flex-1 space-y-1 overflow-y-auto px-2 pb-3">
          {sessions.length === 0 && (
            <p className="px-2 py-1 text-xs text-muted-foreground">还没有会话，点击上方开始吧</p>
          )}
          {sessions.map((session) => (
            <div
              key={session.id}
              className={cn(
                'group flex items-center gap-1 rounded-lg transition-colors hover:bg-muted',
                sessionId === session.id && 'bg-muted'
              )}
            >
              <button
                type="button"
                onClick={() => void loadSession(session.id)}
                className="min-w-0 flex-1 px-3 py-2 text-left text-sm"
              >
                <div className="truncate font-medium">
                  {session.subject ? `${session.subject} ${session.chapter}` : session.chapter}
                </div>
                <div className="mt-0.5 flex items-center gap-2 text-xs text-muted-foreground">
                  <span>{session.status === 'MASTERED' ? '已掌握' : '学习中'}</span>
                  <span>{formatTime(session.updated_at)}</span>
                </div>
              </button>
              <button
                type="button"
                title="删除会话"
                onClick={() => handleDeleteSession(session.id)}
                className="mr-2 rounded p-1 text-muted-foreground opacity-0 transition-opacity hover:bg-red-50 hover:text-destructive group-hover:opacity-100"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      </aside>

      {sidebarOpen && (
        <div
          role="separator"
          aria-orientation="vertical"
          title="拖动调整会话列表宽度"
          onMouseDown={beginResize('sidebar')}
          className="w-1 shrink-0 cursor-col-resize bg-transparent transition-colors hover:bg-primary/20"
        />
      )}

      {/* 中间：对话框与生成进度 */}
      <section className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-12 shrink-0 items-center gap-2 border-b bg-card px-4">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setSidebarOpen((v) => !v)}
            title={sidebarOpen ? '收起会话列表' : '展开会话列表'}
          >
            <PanelLeft />
          </Button>
          <span className="truncate text-sm font-medium">
            {chapterInput || '新的学习会话'}
          </span>
          {streaming && (
            <span className="text-xs text-muted-foreground">AI 老师正在备课…</span>
          )}
          {mastered && (
            <Badge variant="secondary" className="text-emerald-700">
              已掌握
            </Badge>
          )}
          {(audioPlaying || playbackRate !== 1 || canResumeCourse || autoPlayCountdown !== null) && (
            <div className="ml-auto flex shrink-0 items-center gap-2">
              {canResumeCourse && autoPlayCountdown === null && !checkpoint && !feynman && (
                <Button size="sm" onClick={resumeCourse}>
                  继续上课
                </Button>
              )}
              <Button
                variant="outline"
                size="sm"
                onClick={cyclePlaybackRate}
                title="切换播放倍速"
              >
                {playbackRate}x
              </Button>
              {audioPlaying && (
                <Button variant="outline" size="sm" onClick={toggleAudioPause}>
                  {audioPaused ? <Play /> : <Pause />}
                  {audioPaused ? '继续播放' : '暂停讲解'}
                </Button>
              )}
            </div>
          )}
        </div>

        {autoPlayCountdown !== null && (
          <div className="mx-4 mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800">
            <span className="flex-1">{autoPlayCountdown} 秒后开始播放讲解</span>
            <Button size="sm" onClick={startPlaybackNow}>
              立即播放
            </Button>
            <Button size="sm" variant="outline" onClick={cancelAutoPlay}>
              暂不播放
            </Button>
          </div>
        )}

        {checkpoint && (
          <div className="mx-4 mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-sm">
            <span className="flex-1">
              这部分讲完了，听懂了吗？有哪里没懂，可以直接打字问我。
            </span>
            <Button size="sm" variant="outline" onClick={() => void retryCheckpoint()}>
              没听懂，再讲讲
            </Button>
            <Button size="sm" onClick={continueAfterCheckpoint}>
              听懂了，继续
            </Button>
          </div>
        )}

        {feynman && (
          <div className="mx-4 mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-sm">
            <span className="flex-1">
              费曼挑战：用你自己的话把这个知识点讲一遍，发给我，我来看看有没有漏的。
            </span>
            <Button size="sm" variant="outline" onClick={skipFeynman}>
              跳过，继续听课
            </Button>
          </div>
        )}

        {error && (
          <div
            className={cn(
              'mx-4 mt-3 flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-sm',
              errorCode === 'TTS_FAILED'
                ? 'border-amber-300 bg-amber-50 text-amber-800'
                : 'border-destructive/40 bg-red-50 text-destructive'
            )}
          >
            <span className="flex-1">{error}</span>
            {errorCode === 'TTS_FAILED' && (
              <Button size="sm" variant="outline" onClick={() => void retryError()}>
                重试语音
              </Button>
            )}
            {errorCode !== 'TTS_FAILED' && errorCode !== 'NOT_CONFIGURED' && chapterInput && (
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
          </div>
        )}

        {(() => {
          const artifactMsg = [...messages].reverse().find((m) => m.kind === 'artifact')
          if (!artifactMsg || !artifactMsg.artifactId) return null
          const isOpen = artifactMsg.artifactId === artifactId && artifactOpen
          return (
            <button
              type="button"
              onClick={() => openArtifact(isOpen ? null : artifactMsg.artifactId ?? null)}
              className="mx-4 mt-3 flex items-center gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-left text-sm hover:bg-muted"
            >
              <FileText className="h-4 w-4 shrink-0 text-primary" />
              <span className="min-w-0 flex-1 truncate">本课产物：{artifactMsg.text}</span>
              <span className="shrink-0 text-xs text-primary">{isOpen ? '收起' : '查看'}</span>
            </button>
          )
        })()}

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
          {messages.length === 0 && !streaming ? (
            <div className="flex h-full flex-col items-center justify-center gap-5">
              <div className="text-center">
                <h2 className="text-2xl font-semibold">AI 同步教辅伴学</h2>
                <p className="mt-2 text-sm text-muted-foreground">
                  输入年级、学科与章节或知识点，开始同步学习
                </p>
              </div>
              <div className="flex flex-wrap justify-center gap-2">
                {EXAMPLES.map((example) => (
                  <Button
                    key={example}
                    variant="outline"
                    size="sm"
                    className="rounded-full"
                    onClick={() => handleQuickStart(example)}
                  >
                    {example}
                  </Button>
                ))}
              </div>
            </div>
          ) : (
            <div className="mx-auto max-w-2xl space-y-3">
              {messages.filter((m) => m.kind !== 'artifact').map((message) => {
                if (message.role === 'user') {
                  return (
                    <div key={message.id} className="flex flex-col items-end gap-0.5">
                      <div className="max-w-[85%] rounded-xl bg-primary px-3 py-2 text-primary-foreground">
                        <Markdown text={message.text} />
                      </div>
                      {message.createdAt && (
                        <span className="px-1 text-[11px] text-muted-foreground">
                          {formatClock(message.createdAt)}
                        </span>
                      )}
                    </div>
                  )
                }
                return (
                  <div key={message.id} className="flex flex-col items-start gap-0.5">
                    <div className="max-w-[85%] rounded-xl bg-muted px-3 py-2">
                      <Markdown text={message.text} />
                    </div>
                    {message.createdAt && (
                      <span className="px-1 text-[11px] text-muted-foreground">
                        {formatClock(message.createdAt)}
                      </span>
                    )}
                  </div>
                )
              })}

              {streaming && (
                <div className="flex justify-start">
                  <div className="rounded-xl bg-muted px-3 py-2 text-sm text-muted-foreground">
                    {blocks.length === 0
                      ? '正在生成同步教辅内容，请稍候…'
                      : `AI 老师正在备课… 已生成 ${blocks.length} 张卡片`}
                  </div>
                </div>
              )}
              {interactionStage === 'text' && (
                <div className="flex justify-start">
                  <div className="rounded-xl bg-muted px-3 py-2 text-sm text-muted-foreground">
                    AI 老师正在生成回答…
                  </div>
                </div>
              )}
              {interactionStage === 'voice' && (
                <div className="flex justify-start">
                  <div className="rounded-xl bg-muted px-3 py-2 text-sm text-muted-foreground">
                    回答已生成，正在生成语音…
                  </div>
                </div>
              )}
              <div ref={chatEndRef} />
            </div>
          )}
        </div>

        <div className="shrink-0 border-t bg-card px-4 py-3">
          <div className="mx-auto flex max-w-2xl items-end gap-2">
            <Textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  void handleSend()
                }
              }}
              placeholder={
                feynman
                  ? '用你自己的话讲讲这个知识点（Enter 发送）'
                  : sessionId
                    ? '有没听懂的地方，直接问 AI 老师（Enter 发送）'
                    : '输入年级/学科 + 章节或知识点，例如：七年级数学上册 1.2.3 相反数'
              }
              className="min-h-[44px] flex-1 resize-none"
              rows={1}
              disabled={streaming}
            />
            <Button
              onClick={() => void handleSend()}
              disabled={!input.trim() || sending || streaming}
            >
              <Send />
              发送
            </Button>
          </div>
        </div>
      </section>

      {/* 右侧：产物预览面板（可关闭、可拖动调宽） */}
      {artifactOpen && (
        <div
          role="separator"
          aria-orientation="vertical"
          title="拖动调整产物面板宽度"
          onMouseDown={beginResize('artifact')}
          className="w-1 shrink-0 cursor-col-resize bg-transparent transition-colors hover:bg-primary/20"
        />
      )}
      {artifactOpen && (
        <section
          className="flex min-w-0 shrink-0 flex-col border-l bg-muted/20"
          style={{ width: artifactWidth }}
        >
          <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b bg-card px-4">
            <span className="min-w-0 flex-1 truncate text-sm font-medium">
              {quizMode ? '同步小测' : chapterInput}
            </span>
            {!quizMode && (
              <Button
                variant={followPlayback ? 'secondary' : 'ghost'}
                size="sm"
                className="shrink-0 text-xs"
                title="播放时自动滚动到当前讲解区块"
                onClick={() => {
                  setFollowPlayback((v) => {
                    const next = !v
                    localStorage.setItem('study.followPlayback', next ? '1' : '0')
                    return next
                  })
                }}
              >
                跟随滚动{followPlayback ? '：开' : ''}
              </Button>
            )}
            <Button
              variant="ghost"
              size="icon"
              title="关闭卡片面板"
              onClick={() => {
                exitQuiz()
                openArtifact(null)
              }}
            >
              <X />
            </Button>
          </div>
          {quizMode ? (
            <div className="min-h-0 flex-1 overflow-y-auto">
              <QuizPage />
            </div>
          ) : (
            <div className="min-h-0 flex-1 overflow-y-auto p-4">
              <ArtifactPreview
                blocks={previewBlocks}
                narration={narration}
                activeBlockId={activeBlockId}
                activeSection={activeSection}
                interactive
                containerRef={cardPanelRef}
                emptyText={
                  streaming ? '正在生成同步教辅内容，请稍候…' : '该会话暂无教辅内容'
                }
                onReplay={(blockId) => void replayBlock(blockId)}
                onPace={(d) => void adjustPace(d)}
                onChipClick={(blockId, q) => void clickChip(blockId, q)}
              />
            </div>
          )}
        </section>
      )}

      <SelectionPopover
        containerRef={cardPanelRef}
        onAsk={(text) => void askSelection(activeBlockId, text)}
      />
    </div>
  )
}
