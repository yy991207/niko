import type { ReactElement } from 'react'
import { ArrowLeft, CheckCircle2, Lightbulb, RefreshCw, Volume2, XCircle } from 'lucide-react'
import type { InteractiveQuizBlock } from '@shared/schemas/lesson.schema'
import { useLessonStore } from '../../stores/useLessonStore'
import { Button } from '../ui/button'
import { cn } from '@renderer/lib/utils'
import { ScrollArea } from '../ui/scroll-area'
import PlainMath from './PlainMath'
import QuizOptionButton from './QuizOptionButton'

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
      <ScrollArea className="h-full bg-white" viewportClassName="flex flex-col">
        <div className="space-y-4 p-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-[15px] font-semibold">同步小测完成</h3>
              <p className="mt-1 text-[12px] text-muted-foreground">
                想听哪道题的讲解？点对应题目听老师讲，也可以一次全听。
              </p>
            </div>
            <Button variant="outline" size="sm" onClick={exitQuiz}>
              <ArrowLeft />
              返回讲义
            </Button>
          </div>
          <div className="space-y-2">
            {quizQueue.map((id, i) => {
              const quiz = findQuiz(id)
              if (!quiz) return null
              const answer = answers[id]
              return (
                <div key={id} className="rounded-[14px] border border-[#ececec] bg-white p-3.5">
                  <div className="flex items-center gap-2 text-[12px] text-muted-foreground">
                    <span>第 {i + 1} 题</span>
                    <span>{quiz.title}</span>
                    {answer &&
                      (answer.correct ? (
                        <span className="flex items-center gap-1 text-green-700">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          答对
                        </span>
                      ) : (
                        <span className="flex items-center gap-1 text-red-600">
                          <XCircle className="h-3.5 w-3.5" />
                          答错（选 {answer.selected}）
                        </span>
                      ))}
                  </div>
                  <p className="mt-1 line-clamp-2 text-[13px] leading-6">
                    <PlainMath text={quiz.content.question} />
                  </p>
                  <div className="mt-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => void explainQuiz(id)}
                    >
                      <Volume2 />
                      听老师讲讲这道题
                    </Button>
                  </div>
                </div>
              )
            })}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => void explainAllQuiz()}>
              <Volume2 />
              全部听一遍
            </Button>
            <Button size="sm" variant="outline" onClick={exitQuiz}>
              不用了，返回讲义
            </Button>
          </div>
        </div>
      </ScrollArea>
    )
  }

  const currentId = quizQueue[quizIndex]
  const quiz = currentId ? findQuiz(currentId) : undefined
  if (!currentId || !quiz) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 bg-white p-6 text-[13px] text-muted-foreground">
        <span>暂无题目</span>
        <Button variant="outline" size="sm" onClick={exitQuiz}>
          <ArrowLeft />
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
    <div className="flex h-full flex-col bg-white">
      <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-border bg-white px-4 py-2">
        <Button variant="ghost" size="sm" onClick={exitQuiz}>
          <ArrowLeft />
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
              'rounded-md px-2 py-0.5 text-[11px] font-medium',
              isVariant ? 'bg-[#1a1a1a] text-white' : 'bg-[#f2f2f2] text-muted-foreground'
            )}
          >
            {isVariant ? '变式训练' : quiz.title}
          </span>
          <span className="text-[12px] text-muted-foreground">
            {DIFFICULTY_LABEL[quiz.difficulty]}
          </span>
        </div>

        <div className="rounded-[14px] border border-[#ececec] bg-white p-4 text-[13px] leading-6">
          <PlainMath text={quiz.content.question} />
        </div>

        <div className="space-y-2">
          {quiz.content.options.map((option) => (
            <QuizOptionButton
              key={option.key}
              optionKey={option.key}
              text={option.text}
              selected={answer?.selected === option.key}
              correct={option.key === correctKey}
              answered={answered}
              disabled={answered || quizBusy}
              onSelect={(key) => void submitOption(currentId, key)}
            />
          ))}
        </div>

        {!answered && (
          <Button variant="outline" size="sm" onClick={() => void requestHint(currentId)}>
            <Lightbulb />
            我需要一点提示
          </Button>
        )}

        {answered && (
          <div className="space-y-2">
            <div
              className={cn(
                'rounded-[10px] border p-3 text-[13px] leading-6',
                answer?.correct
                  ? 'border-green-200 bg-green-50 text-green-700'
                  : 'border-red-200 bg-red-50 text-red-600'
              )}
            >
              {answer?.correct
                ? `回答正确：${correctKey}`
                : `回答错误：你选了 ${answer?.selected}，正确答案是 ${correctKey}`}
            </div>
            <div className="rounded-[10px] bg-[#f7f7f7] p-3 text-[13px] leading-6">
              <p className="mb-1 font-medium">解析</p>
              <PlainMath text={quiz.content.analysis} />
            </div>
            <div className="rounded-[10px] border border-amber-200 bg-amber-50 p-3 text-[13px] leading-6">
              <span className="font-medium">注意：</span>
              <PlainMath text={quiz.content.attention} />
            </div>

            {!answer?.correct && limitReached[currentId] && (
              <div className="rounded-[10px] border border-amber-200 bg-amber-50 p-3 text-[13px] leading-6 text-amber-700">
                这道题已经换了几道同类变式题，先放一放，看看解析，回头去错题本再练。
              </div>
            )}

            {variantBusy ? (
              <div className="text-[13px] text-muted-foreground">正在生成同类变式题…</div>
            ) : (
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" onClick={() => void explainQuiz(currentId)}>
                  <Volume2 />
                  听老师讲讲这道题
                </Button>
                {!answer?.correct && !limitReached[currentId] && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void requestVariant(currentId)}
                  >
                    <RefreshCw />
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
