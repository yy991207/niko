import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react'
import { Send } from 'lucide-react'
import type { LessonBlock } from '@shared/schemas/lesson.schema'
import { useLessonStore } from '../stores/useLessonStore'
import { Button } from '../components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card'
import { Input } from '../components/ui/input'
import { Textarea } from '../components/ui/textarea'
import KnowledgeCard from '../components/textbook/KnowledgeCard'
import ExampleCard from '../components/textbook/ExampleCard'
import PitfallCard from '../components/textbook/PitfallCard'
import QuizCard from '../components/textbook/QuizCard'
import MathText from '../components/textbook/MathText'
import SelectionPopover from '../components/tracker/SelectionPopover'

interface Props {
  onOpenSettings: () => void
}

export default function StudyPage({ onOpenSettings }: Props): ReactElement {
  const sessionId = useLessonStore((s) => s.sessionId)
  const chapterInput = useLessonStore((s) => s.chapterInput)
  const blocks = useLessonStore((s) => s.blocks)
  const variants = useLessonStore((s) => s.variants)
  const answers = useLessonStore((s) => s.answers)
  const activeBlockId = useLessonStore((s) => s.activeBlockId)
  const streaming = useLessonStore((s) => s.streaming)
  const error = useLessonStore((s) => s.error)
  const errorCode = useLessonStore((s) => s.errorCode)
  const interactions = useLessonStore((s) => s.interactions)
  const mastered = useLessonStore((s) => s.mastered)
  const idleTriggered = useLessonStore((s) => s.idleTriggered)

  const startLesson = useLessonStore((s) => s.startLesson)
  const reset = useLessonStore((s) => s.reset)
  const clearError = useLessonStore((s) => s.clearError)
  const submitOption = useLessonStore((s) => s.submitOption)
  const requestHint = useLessonStore((s) => s.requestHint)
  const replayBlock = useLessonStore((s) => s.replayBlock)
  const askSelection = useLessonStore((s) => s.askSelection)
  const clickChip = useLessonStore((s) => s.clickChip)
  const adjustPace = useLessonStore((s) => s.adjustPace)
  const triggerIdle = useLessonStore((s) => s.triggerIdle)
  const sendUserInput = useLessonStore((s) => s.sendUserInput)

  const [input, setInput] = useState('')
  const [question, setQuestion] = useState('')
  const [sending, setSending] = useState(false)
  const contentRef = useRef<HTMLDivElement>(null)
  const interactionsEndRef = useRef<HTMLDivElement>(null)

  const started = Boolean(sessionId) || streaming

  // 当前卡片自动滚动到视野中心
  useEffect(() => {
    if (!activeBlockId) return
    const element = document.getElementById(`block-${activeBlockId}`)
    element?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [activeBlockId])

  // 答疑面板滚动到底部
  useEffect(() => {
    interactionsEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [interactions.length])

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

  const handleStart = (): void => {
    const value = input.trim()
    if (!value) return
    void startLesson(value)
  }

  const handleSendQuestion = async (): Promise<void> => {
    const value = question.trim()
    if (!value || sending) return
    setQuestion('')
    setSending(true)
    try {
      await sendUserInput(value)
    } finally {
      setSending(false)
    }
  }

  const renderBlock = (block: LessonBlock): ReactElement => {
    const active = activeBlockId === block.block_id
    switch (block.type) {
      case 'KNOWLEDGE_POINT':
        return (
          <KnowledgeCard
            key={block.block_id}
            block={block}
            active={active}
            onReplay={() => void replayBlock(block.block_id)}
            onPace={(d) => void adjustPace(d)}
            onChipClick={(q) => void clickChip(block.block_id, q)}
          />
        )
      case 'EXAMPLE_PROBLEM':
        return (
          <ExampleCard
            key={block.block_id}
            block={block}
            active={active}
            onReplay={() => void replayBlock(block.block_id)}
            onPace={(d) => void adjustPace(d)}
          />
        )
      case 'PITFALL_ANALYSIS':
        return (
          <PitfallCard
            key={block.block_id}
            block={block}
            active={active}
            onReplay={() => void replayBlock(block.block_id)}
            onPace={(d) => void adjustPace(d)}
          />
        )
      case 'INTERACTIVE_QUIZ':
        return (
          <QuizCard
            key={block.block_id}
            block={block}
            answer={answers[block.block_id]}
            active={active}
            onSelect={(key) => void submitOption(block.block_id, key)}
            onHint={() => void requestHint(block.block_id)}
            onReplay={() => void replayBlock(block.block_id)}
            onPace={(d) => void adjustPace(d)}
          />
        )
    }
  }

  if (!started) {
    return (
      <main className="flex flex-1 items-center justify-center overflow-y-auto p-6">
        <Card className="w-full max-w-xl">
          <CardHeader>
            <CardTitle className="text-lg">开始同步学习</CardTitle>
            <CardDescription>
              输入年级、学科与章节或知识点，例如：七年级数学上册 1.2.3 相反数
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <Input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleStart()
              }}
              placeholder="七年级数学上册 1.2.3 相反数"
            />
            <Button onClick={handleStart} disabled={!input.trim()}>
              开始学习
            </Button>
            {error && (
              <div className="flex flex-wrap items-center gap-2 rounded-lg border border-destructive/40 bg-red-50 px-3 py-2 text-sm text-destructive">
                <span>{error}</span>
                {errorCode === 'NOT_CONFIGURED' && (
                  <Button size="sm" variant="outline" onClick={onOpenSettings}>
                    去设置
                  </Button>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      </main>
    )
  }

  const variantList = Object.values(variants)

  return (
    <main className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center justify-between gap-3 border-b bg-card px-6 py-2">
        <div className="flex items-center gap-2 text-sm">
          <span className="font-medium">{chapterInput}</span>
          {streaming && <span className="text-muted-foreground">AI 老师正在备课…</span>}
          {mastered && (
            <span className="rounded bg-emerald-100 px-2 py-0.5 text-xs text-emerald-700">
              本节已掌握，可以进入下一节学习
            </span>
          )}
        </div>
        <Button variant="ghost" size="sm" onClick={reset}>
          重新开始
        </Button>
      </div>

      {error && (
        <div className="mx-6 mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-destructive/40 bg-red-50 px-3 py-2 text-sm text-destructive">
          <span className="flex-1">{error}</span>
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

      <div ref={contentRef} className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
        <div className="mx-auto max-w-3xl space-y-4">
          {blocks.map(renderBlock)}

          {variantList.length > 0 && (
            <div className="pt-2">
              <h3 className="mb-2 text-sm font-semibold text-muted-foreground">变式训练</h3>
              <div className="space-y-4">
                {variantList.map((variant) => (
                  <QuizCard
                    key={variant.block_id}
                    block={variant}
                    isVariant
                    answer={answers[variant.block_id]}
                    active={activeBlockId === variant.block_id}
                    onSelect={(key) => void submitOption(variant.block_id, key)}
                    onHint={() => void requestHint(variant.block_id)}
                    onReplay={() => void replayBlock(variant.block_id)}
                    onPace={(d) => void adjustPace(d)}
                  />
                ))}
              </div>
            </div>
          )}

          {interactions.length > 0 && (
            <div className="space-y-2 rounded-xl border bg-card p-4">
              <h3 className="text-sm font-semibold text-muted-foreground">AI 老师答疑</h3>
              {interactions.map((item) => (
                <div key={item.id} className="rounded-lg bg-muted p-3 text-sm">
                  <MathText text={item.text} />
                </div>
              ))}
              <div ref={interactionsEndRef} />
            </div>
          )}

          {streaming && blocks.length === 0 && (
            <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
              正在生成同步教辅内容，请稍候…
            </div>
          )}
        </div>
      </div>

      <div className="shrink-0 border-t bg-card px-6 py-3">
        <div className="mx-auto flex max-w-3xl items-end gap-2">
          <Textarea
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                void handleSendQuestion()
              }
            }}
            placeholder="有任何没听懂的地方，直接问 AI 老师（Enter 发送）"
            className="min-h-[44px] flex-1 resize-none"
            rows={1}
          />
          <Button
            onClick={() => void handleSendQuestion()}
            disabled={!question.trim() || sending}
          >
            <Send />
            发送
          </Button>
        </div>
      </div>

      <SelectionPopover
        containerRef={contentRef}
        onAsk={(text) => void askSelection(activeBlockId, text)}
      />
    </main>
  )
}
