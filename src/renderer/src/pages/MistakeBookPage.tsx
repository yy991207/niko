import { useCallback, useEffect, useState, type ReactElement } from 'react'
import type {
  AnswerMistakeResult,
  LearningSessionDTO,
  MistakeRecordDTO,
} from '@shared/schemas/ipc'
import { Badge } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog'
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
            <Card key={mistake.id}>
              <CardHeader className="space-y-1 p-4 pb-2">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-sm">{mistake.chapter}</CardTitle>
                  <div className="flex items-center gap-2">
                    <Badge variant={mistake.is_resolved ? 'secondary' : 'destructive'}>
                      {mistake.is_resolved ? '已掌握' : '待巩固'}
                    </Badge>
                    <span className="text-xs text-muted-foreground">
                      {formatTime(mistake.created_at)}
                    </span>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-2 p-4 pt-0 text-sm">
                <PlainMath text={mistake.question.content.question} />
                <p className="text-xs text-muted-foreground">
                  你的答案：{mistake.wrong_key}　正确答案：{mistake.question.content.correct_answer}
                  　重练次数：{mistake.retry_count}
                </p>
                <div className="rounded-lg bg-muted p-3">
                  <p className="mb-1 font-semibold">解析</p>
                  <PlainMath text={mistake.question.content.analysis} />
                </div>
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
                  <span className="font-semibold">注意：</span>
                  <PlainMath text={mistake.question.content.attention} />
                </div>
                <Button size="sm" variant="outline" onClick={() => openRetry(mistake)}>
                  一键重练
                </Button>
              </CardContent>
            </Card>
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

      <Dialog
        open={Boolean(retrying)}
        onOpenChange={(open) => {
          if (!open) setRetrying(null)
        }}
      >
        <DialogContent className="max-h-[88vh] max-w-[560px] overflow-y-auto">
          {retrying && (
            <>
              <DialogHeader>
                <DialogTitle>重练错题</DialogTitle>
                <DialogDescription>{retrying.chapter}</DialogDescription>
              </DialogHeader>
              <div className="space-y-3 text-sm">
                <PlainMath text={retrying.question.content.question} />
                <div className="space-y-2">
                  {retrying.question.content.options.map((option) => {
                    const isSelected = selectedKey === option.key
                    const isCorrect = option.key === retrying.question.content.correct_answer
                    const answered = Boolean(result)
                    return (
                      <button
                        key={option.key}
                        type="button"
                        disabled={answered}
                        onClick={() => void submitRetry(option.key)}
                        className={cn(
                          'flex w-full items-start gap-2 rounded-lg border px-3 py-2 text-left text-sm transition-colors',
                          !answered && 'hover:border-primary hover:bg-primary/5',
                          answered && isCorrect && 'border-emerald-500 bg-emerald-50',
                          answered && isSelected && !isCorrect && 'border-destructive bg-red-50',
                          answered && !isCorrect && !isSelected && 'opacity-60'
                        )}
                      >
                        <span className="font-semibold">{option.key}.</span>
                        <PlainMath text={option.text} className="flex-1" />
                      </button>
                    )
                  })}
                </div>
                {result && (
                  <div className="space-y-2">
                    <div
                      className={cn(
                        'rounded-lg p-3',
                        result.correct ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-800'
                      )}
                    >
                      {result.correct ? '回答正确，错题已标记为已掌握。' : '回答错误，再看看解析吧。'}
                    </div>
                    <div className="rounded-lg bg-muted p-3">
                      <p className="mb-1 font-semibold">解析</p>
                      <PlainMath text={retrying.question.content.analysis} />
                    </div>
                    <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
                      <span className="font-semibold">注意：</span>
                      <PlainMath text={retrying.question.content.attention} />
                    </div>
                  </div>
                )}
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setRetrying(null)}>
                  关闭
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </main>
  )
}
