import type { ReactElement } from 'react'
import { ClipboardList } from 'lucide-react'
import { useLessonStore } from '../../stores/useLessonStore'
import ActionButton from '../common/ActionButton'
import SurfaceCard from '../common/SurfaceCard'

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
    <SurfaceCard className="flex flex-wrap items-center gap-3 border-primary/20 bg-primary/[0.045] p-4 personal:rounded-xl">
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary ring-1 ring-inset ring-primary/15 personal:rounded-lg">
        <ClipboardList className="h-4 w-4" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">同步小测</p>
        <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
          共 {quizzes.length} 题（基础题 · 应用题 · 易错陷阱题）
          {done > 0 ? ` · 已答 ${done} / ${quizzes.length}` : ''}
        </p>
      </div>
      <ActionButton size="sm" onClick={() => enterQuiz()}>
        {done === 0 ? '开始答题' : '继续答题'}
      </ActionButton>
    </SurfaceCard>
  )
}
