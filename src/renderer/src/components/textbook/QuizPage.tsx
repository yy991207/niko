import type { ReactElement } from 'react'
import { ArrowLeft, CheckCircle2, Lightbulb, RefreshCw, Volume2, XCircle } from 'lucide-react'
import type { InteractiveQuizBlock } from '@shared/schemas/lesson.schema'
import { useLessonStore } from '../../stores/useLessonStore'
import { Button } from '../ui/button'
import { cn } from '@renderer/lib/utils'
import PlainMath from './PlainMath'

const DIFFICULTY_LABEL: Record<InteractiveQuizBlock['difficulty'], string> = {
  BASIC: '基础题',
  APPLICATION: '应用题',
  TRAP: '易错陷阱题',
}

// 右侧答题页：一次一道题，点选项即提交；作答后只给文字解析，语音讲解由学生点播
export default function QuizPage(): ReactElement {
  const blocks = useLessonStore((s) => s.blocks)
  const variants = useLessonStore((s) => s.variants)
  const answers = useLessonStore((s) => s.answers)
  const limitReached = useLessonStore((s) => s.limitReached)
  const quizQueue = useLessonStore((s) => s.quizQueue)
  const quizIndex = useLessonStore((s) => s.quizIndex)
  const quizFinished = useLessonStore((s) => s.quizFinished)
  const quizBusy = useLessonStore((s) => s.quizBusy)
  const variantBusy = useLessonStore((s) => s.variantBusy)
  const exitQuiz = useLessonStore((s) => s.exitQuiz)
  const submitOption = useLessonStore((s) => s.submitOption)
  const requestVariant = useLessonStore((s) => s.requestVariant)
  const nextQuiz = useLessonStore((s) => s.nextQuiz)
  const explainQuiz = useLessonStore((s) => s.explainQuiz)
  const explainAllQuiz = useLessonStore((s) => s.explainAllQuiz)
  const requestHint = useLessonStore((s) => s.requestHint)

  const findQuiz = (id: string): InteractiveQuizBlock | undefined =>
    variants[id] ?? (blocks.find((b) => b.block_id === id) as InteractiveQuizBlock | undefined)

  if (quizFinished) {
    return (
      <div className="flex h-full flex-col">
        <div className="space-y-4 p-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold">同步小测完成</h3>
              <p className="mt-1 text-xs text-muted-foreground">
                想听哪道题的讲解？点对应题目听老师讲，也可以一次全听。
              </p>
            </div>
            <Button variant="outline" size="sm" onClick={exitQuiz}>
              <ArrowLeft className="h-4 w-4" />
              返回讲义
            </Button>
          </div>
          <div className="space-y-2">
            {quizQueue.map((id, i) => {
              const quiz = findQuiz(id)
              if (!quiz) return null
              const answer = answers[id]
              return (
                <div key={id} className="rounded-xl border border-border/80 bg-card p-3.5 personal:rounded-lg">
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <span>第 {i + 1} 题</span>
                    <span>{quiz.title}</span>
                    {answer &&
                      (answer.correct ? (
                        <span className="flex items-center gap-1 text-success">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          答对
                        </span>
                      ) : (
                        <span className="flex items-center gap-1 text-destructive">
                          <XCircle className="h-3.5 w-3.5" />
                          答错（选 {answer.selected}）
                        </span>
                      ))}
                  </div>
                  <p className="mt-1 line-clamp-2 text-sm">
                    <PlainMath text={quiz.content.question} />
                  </p>
                  <div className="mt-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => void explainQuiz(id)}
                    >
                      <Volume2 className="h-3.5 w-3.5" />
                      听老师讲讲这道题
                    </Button>
                  </div>
                </div>
              )
            })}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => void explainAllQuiz()}>
              <Volume2 className="h-3.5 w-3.5" />
              全部听一遍
            </Button>
            <Button size="sm" variant="outline" onClick={exitQuiz}>
              不用了，返回讲义
            </Button>
          </div>
        </div>
      </div>
    )
  }

  const currentId = quizQueue[quizIndex]
  const quiz = currentId ? findQuiz(currentId) : undefined
  if (!currentId || !quiz) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-sm text-muted-foreground">
        <span>暂无题目</span>
        <Button variant="outline" size="sm" onClick={exitQuiz}>
          <ArrowLeft className="h-4 w-4" />
          返回讲义
        </Button>
      </div>
    )
  }

  const answer = answers[currentId]
  const answered = Boolean(answer)
  const correctKey = quiz.content.correct_answer
  const isVariant = currentId.startsWith('v-')

  return (
    <div className="flex h-full flex-col">
      <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-border/70 bg-card px-4 py-2">
        <Button variant="ghost" size="sm" onClick={exitQuiz}>
          <ArrowLeft className="h-4 w-4" />
          返回讲义
        </Button>
        <span className="text-[13px] font-medium tabular-nums">
          第 {quizIndex + 1} / {quizQueue.length} 题
        </span>
      </div>

      <div className="space-y-3 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={cn(
              'rounded-full px-2 py-0.5 text-[11px] font-medium personal:rounded-md',
              isVariant ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'
            )}
          >
            {isVariant ? '变式训练' : quiz.title}
          </span>
          <span className="text-xs text-muted-foreground">{DIFFICULTY_LABEL[quiz.difficulty]}</span>
        </div>

        <div className="rounded-xl border border-border/80 bg-card p-4 text-sm leading-7 personal:rounded-lg">
          <PlainMath text={quiz.content.question} />
        </div>

        <div className="space-y-2">
          {quiz.content.options.map((option) => {
            const isSelected = answer?.selected === option.key
            const isCorrect = option.key === correctKey
            const showCorrect = answered && isCorrect
            const showWrong = answered && isSelected && !isCorrect
            return (
              <button
                key={option.key}
                type="button"
                disabled={answered || quizBusy}
                onClick={() => void submitOption(currentId, option.key)}
                className={cn(
                  'flex w-full items-start gap-2 rounded-xl border border-border/80 bg-card px-3.5 py-2.5 text-left text-sm transition-colors personal:rounded-lg',
                  !answered && 'hover:border-primary/40 hover:bg-primary/[0.04]',
                  showCorrect && 'border-success/50 bg-success/[0.08]',
                  showWrong && 'border-destructive/50 bg-destructive/[0.06]',
                  answered && !showCorrect && !showWrong && 'opacity-60'
                )}
              >
                <span className="font-semibold">{option.key}.</span>
                <PlainMath text={option.text} className="flex-1" />
              </button>
            )
          })}
        </div>

        {!answered && (
          <Button variant="outline" size="sm" onClick={() => void requestHint(currentId)}>
            <Lightbulb className="h-4 w-4" />
            我需要一点提示
          </Button>
        )}

        {answered && (
          <div className="space-y-2">
            <div
              className={cn(
                'rounded-xl border p-3.5 text-[13px] leading-relaxed personal:rounded-lg',
                answer?.correct ? 'border-success/25 bg-success/[0.07] text-success' : 'border-destructive/25 bg-destructive/[0.06] text-destructive'
              )}
            >
              {answer?.correct
                ? `回答正确：${correctKey}`
                : `回答错误：你选了 ${answer?.selected}，正确答案是 ${correctKey}`}
            </div>
            <div className="rounded-xl bg-muted/60 p-3.5 ring-1 ring-inset ring-border/50 personal:rounded-lg">
              <p className="mb-1 font-semibold">解析</p>
              <PlainMath text={quiz.content.analysis} />
            </div>
            <div className="rounded-xl bg-muted/60 p-3.5 ring-1 ring-inset ring-border/50 personal:rounded-lg">
              <span className="font-semibold">注意：</span>
              <PlainMath text={quiz.content.attention} />
            </div>

            {!answer?.correct && limitReached[currentId] && (
              <div className="rounded-xl border border-warning/30 bg-warning/[0.08] p-3.5 text-[13px] leading-relaxed personal:rounded-lg">
                这道题已经换了几道同类变式题，先放一放，看看解析，回头去错题本再练。
              </div>
            )}

            {variantBusy ? (
              <div className="text-sm text-muted-foreground">正在生成同类变式题…</div>
            ) : (
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void explainQuiz(currentId)}
                >
                  <Volume2 className="h-3.5 w-3.5" />
                  听老师讲讲这道题
                </Button>
                {!answer?.correct && !limitReached[currentId] && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void requestVariant(currentId)}
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    来道同类题练练
                  </Button>
                )}
                <Button size="sm" onClick={nextQuiz}>
                  下一题
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
