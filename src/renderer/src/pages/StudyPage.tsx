import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react'
import { FileText, PanelLeft, Pause, Play, Plus, Send, Trash2, X } from 'lucide-react'
import { useLessonStore } from '../stores/useLessonStore'
import { Badge } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import { Textarea } from '../components/ui/textarea'
import ArtifactPreview from '../components/textbook/ArtifactPreview'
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
  const answers = useLessonStore((s) => s.answers)
  const activeBlockId = useLessonStore((s) => s.activeBlockId)
  const activeSection = useLessonStore((s) => s.activeSection)
  const openArtifactId = useLessonStore((s) => s.openArtifactId)
  const messages = useLessonStore((s) => s.messages)
  const sessions = useLessonStore((s) => s.sessions)
  const streaming = useLessonStore((s) => s.streaming)
  const error = useLessonStore((s) => s.error)
  const errorCode = useLessonStore((s) => s.errorCode)
  const mastered = useLessonStore((s) => s.mastered)
  const idleTriggered = useLessonStore((s) => s.idleTriggered)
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
  const submitOption = useLessonStore((s) => s.submitOption)
  const requestHint = useLessonStore((s) => s.requestHint)
  const replayBlock = useLessonStore((s) => s.replayBlock)
  const askSelection = useLessonStore((s) => s.askSelection)
  const clickChip = useLessonStore((s) => s.clickChip)
  const adjustPace = useLessonStore((s) => s.adjustPace)
  const triggerIdle = useLessonStore((s) => s.triggerIdle)
  const sendUserInput = useLessonStore((s) => s.sendUserInput)
  const toggleAudioPause = useLessonStore((s) => s.toggleAudioPause)
  const playbackRate = useLessonStore((s) => s.playbackRate)
  const cyclePlaybackRate = useLessonStore((s) => s.cyclePlaybackRate)

  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [input, setInput] = useState('')
  const [sending, setSending] = useState(false)
  const chatEndRef = useRef<HTMLDivElement>(null)
  const cardPanelRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void loadSessions()
  }, [loadSessions])

  // 对话区自动滚动到底部
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [messages.length, streaming, blocks.length])

  // 右侧卡片面板打开/切换时回到顶部
  useEffect(() => {
    cardPanelRef.current?.scrollTo({ top: 0 })
  }, [openArtifactId])

  // 30 秒卡壳关怀：停留在未作答练习题界面且无任何操作时触发一次
  const unansweredQuizId = useMemo(() => {
    const all = [...blocks, ...Object.values(variants)]
    const quiz = all.find(
      (block) => block.type === 'INTERACTIVE_QUIZ' && !answers[block.block_id]
    )
    return quiz ? quiz.block_id : null
  }, [blocks, variants, answers])

  useEffect(() => {
    if (!unansweredQuizId || streaming || idleTriggered[unansweredQuizId]) return
    let timer = window.setTimeout(() => {
      void triggerIdle(unansweredQuizId)
    }, 30000)
    const resetTimer = (): void => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        void triggerIdle(unansweredQuizId)
      }, 30000)
    }
    const events: (keyof WindowEventMap)[] = ['mousedown', 'keydown', 'scroll', 'mousemove']
    events.forEach((name) => window.addEventListener(name, resetTimer))
    return () => {
      window.clearTimeout(timer)
      events.forEach((name) => window.removeEventListener(name, resetTimer))
    }
  }, [unansweredQuizId, streaming, idleTriggered, triggerIdle])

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
          sidebarOpen ? 'w-64 border-r' : 'w-0 border-r-0'
        )}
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
          {(audioPlaying || playbackRate !== 1) && (
            <div className="ml-auto flex shrink-0 items-center gap-2">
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
              {messages.map((message) => {
                if (message.role === 'user') {
                  return (
                    <div key={message.id} className="flex flex-col items-end gap-0.5">
                      <div className="max-w-[85%] rounded-xl bg-primary px-3 py-2 text-sm text-primary-foreground">
                        {message.text}
                      </div>
                      {message.createdAt && (
                        <span className="px-1 text-[11px] text-muted-foreground">
                          {formatClock(message.createdAt)}
                        </span>
                      )}
                    </div>
                  )
                }
                if (message.kind === 'artifact') {
                  const isCurrent = message.artifactId === artifactId
                  const isOpen = isCurrent && artifactOpen
                  return (
                    <div key={message.id} className="flex justify-start">
                      <button
                        type="button"
                        onClick={() => openArtifact(isCurrent ? message.artifactId ?? null : null)}
                        className={cn(
                          'flex w-full max-w-[85%] items-center gap-3 rounded-xl border px-4 py-3 text-left transition-colors hover:border-primary hover:bg-primary/5',
                          isOpen ? 'border-primary bg-primary/5' : 'bg-card'
                        )}
                      >
                        <FileText className="h-8 w-8 shrink-0 text-primary" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium">
                            {message.text}
                          </span>
                          <span className="block text-xs text-muted-foreground">
                            {isCurrent && blocks.length > 0
                              ? `已生成 ${blocks.length} 张教辅卡片`
                              : '同步教辅结果卡片'}
                          </span>
                        </span>
                        <span className="shrink-0 text-xs text-muted-foreground">点击查看</span>
                      </button>
                    </div>
                  )
                }
                return (
                  <div key={message.id} className="flex flex-col items-start gap-0.5">
                    <div className="max-w-[85%] whitespace-pre-wrap rounded-xl bg-muted px-3 py-2 text-sm">
                      {message.text}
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
                sessionId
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

      {/* 右侧：产物预览面板（可关闭） */}
      {artifactOpen && (
        <section className="flex w-[46%] min-w-[380px] max-w-[640px] shrink-0 flex-col border-l bg-muted/20">
          <div className="flex h-12 shrink-0 items-center justify-between border-b bg-card px-4">
            <span className="truncate text-sm font-medium">{chapterInput}</span>
            <Button
              variant="ghost"
              size="icon"
              title="关闭卡片面板"
              onClick={() => openArtifact(null)}
            >
              <X />
            </Button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-4">
            <ArtifactPreview
              blocks={previewBlocks}
              narration={narration}
              answers={answers}
              activeBlockId={activeBlockId}
              activeSection={activeSection}
              interactive
              containerRef={cardPanelRef}
              emptyText={
                streaming ? '正在生成同步教辅内容，请稍候…' : '该会话暂无教辅内容'
              }
              onSelectOption={(blockId, key) => void submitOption(blockId, key)}
              onHint={(blockId) => void requestHint(blockId)}
              onReplay={(blockId) => void replayBlock(blockId)}
              onPace={(d) => void adjustPace(d)}
              onChipClick={(blockId, q) => void clickChip(blockId, q)}
            />
          </div>
        </section>
      )}

      <SelectionPopover
        containerRef={cardPanelRef}
        onAsk={(text) => void askSelection(activeBlockId, text)}
      />
    </div>
  )
}
