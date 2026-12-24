import type { ReactElement } from 'react'
import { ClipboardList } from 'lucide-react'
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
    <div className="flex flex-wrap items-center gap-3 rounded-[14px] border border-[#ececec] bg-white p-4">
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-[#f7f7f7] text-muted-foreground">
        <ClipboardList className="h-4 w-4" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-[14px] font-medium tracking-tight">同步小测</p>
        <p className="mt-0.5 text-[12px] leading-5 text-muted-foreground">
          共 {quizzes.length} 题
          {done > 0 ? ` · 已答 ${done} / ${quizzes.length}` : ''}
        </p>
      </div>
      <Button size="sm" onClick={() => enterQuiz()}>
        {done === 0 ? '开始答题' : '继续答题'}
      </Button>
    </div>
  )
}
