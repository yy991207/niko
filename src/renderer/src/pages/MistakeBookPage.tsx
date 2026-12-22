import { useCallback, useEffect, useState, type ReactElement } from 'react'
import type {
  AnswerMistakeResult,
  LearningSessionDTO,
  MistakeRecordDTO,
} from '@shared/schemas/ipc'
import { Badge } from '../components/ui/badge'
import ActionButton from '../components/common/ActionButton'
import SurfaceCard from '../components/common/SurfaceCard'
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogTitle,
} from '../components/liquid-glass/glass-dialog'
import PlainMath from '../components/textbook/PlainMath'
import { cn } from '@renderer/lib/utils'

function formatTime(timestamp: number): string {
  const date = new Date(timestamp)
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`
}

export default function MistakeBookPage(): ReactElement {
  const [mistakes, setMistakes] = useState<MistakeRecordDTO[]>([])
  const [sessions, setSessions] = useState<LearningSessionDTO[]>([])
  const [loading, setLoading] = useState(true)
  const [retrying, setRetrying] = useState<MistakeRecordDTO | null>(null)
  const [selectedKey, setSelectedKey] = useState<'A' | 'B' | 'C' | 'D' | null>(null)
  const [result, setResult] = useState<AnswerMistakeResult | null>(null)

  const reload = useCallback(async (): Promise<void> => {
    setLoading(true)
    try {
      const [mistakeList, sessionList] = await Promise.all([
        window.tutorApi.listMistakes(),
        window.tutorApi.listSessions(),
      ])
      setMistakes(mistakeList)
      setSessions(sessionList)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  const openRetry = (mistake: MistakeRecordDTO): void => {
    setRetrying(mistake)
    setSelectedKey(null)
    setResult(null)
  }

  const submitRetry = async (key: 'A' | 'B' | 'C' | 'D'): Promise<void> => {
    if (!retrying || result) return
    setSelectedKey(key)
    const res = await window.tutorApi.answerMistake(retrying.id, key)
    setResult(res)
    await reload()
  }

  return (
    <main className="min-h-0 flex-1 overflow-y-auto p-6">
      <div className="mx-auto max-w-3xl space-y-6">
        <section className="space-y-3">
          <h2 className="text-base font-semibold">错题本</h2>
          {loading && <p className="text-sm text-muted-foreground">加载中…</p>}
          {!loading && mistakes.length === 0 && (
            <p className="text-sm text-muted-foreground">还没有错题记录，做错的题会自动收录到这里。</p>
          )}
          {mistakes.map((mistake) => (
            <SurfaceCard key={mistake.id} className="overflow-hidden">
              <div className="space-y-1 p-4 pb-2">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold">{mistake.chapter}</h3>
                  <div className="flex items-center gap-2">
                    <Badge variant={mistake.is_resolved ? 'secondary' : 'destructive'}>
                      {mistake.is_resolved ? '已掌握' : '待巩固'}
                    </Badge>
                    <span className="text-xs text-muted-foreground">
                      {formatTime(mistake.created_at)}
                    </span>
                  </div>
                </div>
              </div>
              <div className="space-y-2 p-4 pt-0 text-sm">
                <PlainMath text={mistake.question.content.question} />
                <p className="text-xs text-muted-foreground">
                  你的答案：{mistake.wrong_key}　正确答案：{mistake.question.content.correct_answer}
                  　重练次数：{mistake.retry_count}
                </p>
                <div className="rounded-xl bg-muted/60 p-3 ring-1 ring-inset ring-border/50 personal:rounded-lg">
                  <p className="mb-1 font-semibold">解析</p>
                  <PlainMath text={mistake.question.content.analysis} />
                </div>
                <div className="rounded-xl border border-warning/30 bg-warning/[0.08] p-3 personal:rounded-lg">
                  <span className="font-semibold">注意：</span>
                  <PlainMath text={mistake.question.content.attention} />
                </div>
                <ActionButton size="sm" variant="outline" onClick={() => openRetry(mistake)}>
                  一键重练
                </ActionButton>
              </div>
            </SurfaceCard>
          ))}
        </section>

        <section className="space-y-3">
          <h2 className="text-base font-semibold">学习记录</h2>
          {!loading && sessions.length === 0 && (
            <p className="text-sm text-muted-foreground">还没有学习记录。</p>
          )}
          {sessions.map((session) => (
            <div
              key={session.id}
              className="flex items-center justify-between rounded-lg border bg-card px-4 py-3 text-sm"
            >
              <div>
                <p className="font-medium">
                  {session.subject} {session.chapter}
                </p>
                <p className="text-xs text-muted-foreground">
                  最近学习：{formatTime(session.updated_at)}
                  {session.accuracy !== null &&
                    `　正确率：${Math.round(session.accuracy * 100)}%`}
                </p>
              </div>
              <Badge variant={session.status === 'MASTERED' ? 'secondary' : 'outline'}>
                {session.status === 'MASTERED' ? '已掌握' : '学习中'}
              </Badge>
            </div>
          ))}
        </section>
      </div>

      <GlassDialog
        open={Boolean(retrying)}
        onOpenChange={(open) => {
          if (!open) setRetrying(null)
        }}
      >
        <GlassDialogContent className="max-h-[88vh] overflow-hidden">
          {retrying && (
            <>
              <GlassDialogTitle>重练错题</GlassDialogTitle>
              <GlassDialogDescription>{retrying.chapter}</GlassDialogDescription>
              <div className="min-h-0 max-h-[56vh] space-y-3 overflow-y-auto px-1 pb-1 text-sm">
                <PlainMath text={retrying.question.content.question} />
                <div className="space-y-2">
                  {retrying.question.content.options.map((option) => {
                    const isSelected = selectedKey === option.key
                    const isCorrect = option.key === retrying.question.content.correct_answer
                    const answered = Boolean(result)
                    return (
                      <ActionButton
                        key={option.key}
                        variant="outline"
                        size="sm"
                        disabled={answered}
                        onClick={() => void submitRetry(option.key)}
                        className={cn(
                          '!h-auto w-full !justify-start gap-2 !whitespace-normal px-3.5 py-2.5 text-left text-sm',
                          !answered && '!border-primary/40 hover:!bg-primary/[0.04]',
                          answered && isCorrect && '!border-success/50 !bg-success/[0.08]',
                          answered && isSelected && !isCorrect && '!border-destructive/50 !bg-destructive/[0.06]',
                          answered && !isCorrect && !isSelected && 'opacity-60'
                        )}
                      >
                        <span className="font-semibold">{option.key}.</span>
                        <PlainMath text={option.text} className="flex-1" />
                      </ActionButton>
                    )
                  })}
                </div>
                {result && (
                  <div className="space-y-2">
                    <div
                      className={cn(
                        'rounded-xl border p-3.5 text-[13px] leading-relaxed personal:rounded-lg',
                        result.correct
                          ? 'border-success/25 bg-success/[0.07] text-success'
                          : 'border-destructive/25 bg-destructive/[0.06] text-destructive'
                      )}
                    >
                      {result.correct ? '回答正确，错题已标记为已掌握。' : '回答错误，再看看解析吧。'}
                    </div>
                    <div className="rounded-xl bg-muted/60 p-3.5 ring-1 ring-inset ring-border/50 personal:rounded-lg">
                      <p className="mb-1 font-semibold">解析</p>
                      <PlainMath text={retrying.question.content.analysis} />
                    </div>
                    <div className="rounded-xl border border-warning/30 bg-warning/[0.08] p-3.5 text-[13px] leading-relaxed personal:rounded-lg">
                      <span className="font-semibold">注意：</span>
                      <PlainMath text={retrying.question.content.attention} />
                    </div>
                  </div>
                )}
              </div>
              <GlassDialogFooter>
                <GlassDialogClose onClick={() => setRetrying(null)}>关闭</GlassDialogClose>
              </GlassDialogFooter>
            </>
          )}
        </GlassDialogContent>
      </GlassDialog>
    </main>
  )
}
