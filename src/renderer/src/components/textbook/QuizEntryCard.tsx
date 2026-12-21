import type { ReactElement } from 'react'
import { useLessonStore } from '../../stores/useLessonStore'
import { Button } from '../ui/button'

// 讲义里的统一答题入口：所有小测题都在右侧答题页完成
export default function QuizEntryCard(): ReactElement {
  const blocks = useLessonStore((s) => s.blocks)
  const answers = useLessonStore((s) => s.answers)
  const enterQuiz = useLessonStore((s) => s.enterQuiz)

  const quizzes = blocks.filter(
    (b) => b.type === 'INTERACTIVE_QUIZ' && !b.block_id.startsWith('v-')
  )
  if (quizzes.length === 0) return <></>
  const done = quizzes.filter((b) => answers[b.block_id]).length

  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-4">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">同步小测</p>
        <p className="mt-0.5 text-xs text-muted-foreground">
          共 {quizzes.length} 题（基础题 · 应用题 · 易错陷阱题）
          {done > 0 ? ` · 已答 ${done} / ${quizzes.length}` : ''}
        </p>
      </div>
      <Button size="sm" onClick={() => enterQuiz()}>
        {done === 0 ? '开始答题' : '继续答题'}
      </Button>
    </div>
  )
}
