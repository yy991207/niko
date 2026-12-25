import { useCallback, useEffect, useState, type ReactElement } from 'react'
import { ArrowLeftRight, History, NotebookPen } from 'lucide-react'
import type {
  AnswerMistakeResult,
  LearningSessionDTO,
  MistakeRecordDTO,
} from '@shared/schemas/ipc'
import { Badge } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import { ScrollArea } from '../components/ui/scroll-area'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '../components/ui/dialog'
import PlainMath from '../components/textbook/PlainMath'
import QuizOptionButton from '../components/textbook/QuizOptionButton'
import { formatDateTime } from '../utils/time'
import { cn } from '@renderer/lib/utils'

type MistakeView = 'mistakes' | 'sessions'

interface Props {
  // 切换到资料库「产物」页签
  onSwitchTab: () => void
}

// 资料库「错题本」页签内容：左侧二级分类栏 + 右侧白色平铺列表（列头 + 细线行）
export default function MistakeBookPage({ onSwitchTab }: Props): ReactElement {
  const [mistakes, setMistakes] = useState<MistakeRecordDTO[]>([])
  const [sessions, setSessions] = useState<LearningSessionDTO[]>([])
  const [loading, setLoading] = useState(true)
  const [view, setView] = useState<MistakeView>('mistakes')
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

  // 左侧二级分类项样式：激活浅灰底，其余悬停浅灰
  const navRowClass = (active: boolean): string =>
    cn(
      'flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[13px] transition-colors',
      active ? 'bg-[#ebebeb] font-medium text-foreground' : 'text-[#3a3a3a] hover:bg-[#efefef]'
    )

  return (
    <div className="flex min-h-0 min-w-0 flex-1 bg-white">
      {/* 左侧二级分类栏：标题旁提供切换到产物页签的按钮 */}
      <aside className="flex w-[240px] shrink-0 flex-col border-r border-sidebar-border bg-[#fafafa]">
        <header className="flex h-12 shrink-0 items-center gap-1 px-4">
          <span className="text-[15px] font-semibold text-foreground">错题本</span>
          <Button
            variant="ghost"
            size="icon-sm"
            className="text-muted-foreground hover:text-foreground"
            aria-label="切换到产物"
            title="切换到产物"
            onClick={onSwitchTab}
          >
            <ArrowLeftRight />
          </Button>
        </header>
        <nav className="space-y-0.5 px-2 pt-1">
          <button
            type="button"
            onClick={() => setView('mistakes')}
            aria-current={view === 'mistakes' ? 'page' : undefined}
            className={navRowClass(view === 'mistakes')}
          >
            <NotebookPen className="h-4 w-4 shrink-0 text-[#555]" />
            错题记录
            <span className="ml-auto text-[11px] tabular-nums text-[#999]">{mistakes.length}</span>
          </button>
          <button
            type="button"
            onClick={() => setView('sessions')}
            aria-current={view === 'sessions' ? 'page' : undefined}
            className={navRowClass(view === 'sessions')}
          >
            <History className="h-4 w-4 shrink-0 text-[#555]" />
            学习记录
            <span className="ml-auto text-[11px] tabular-nums text-[#999]">{sessions.length}</span>
          </button>
        </nav>
      </aside>

      {/* 右侧白色内容区：平铺表格列表（标题与页签在资料库页头） */}
      <section className="flex min-h-0 min-w-0 flex-1 flex-col bg-white">
        {/* 顶部拖动栏：与左侧标题行对齐，保证资料库顶部可拖动窗口 */}
        <header className="flex h-12 shrink-0" />
        <ScrollArea className="min-h-0 flex-1" viewportClassName="px-6 pb-8 pt-1">
          {view === 'mistakes' ? (
            <div className="mx-auto w-full max-w-[1000px]">
              {/* 列头：名称 / 状态 / 时间 / 操作 */}
              <div className="grid grid-cols-[minmax(0,1fr)_92px_150px_96px] items-center gap-4 border-b border-[#f0f0f0] px-1 py-2 text-[12px] text-[#8c8c8c]">
                <span>题目</span>
                <span>状态</span>
                <span>收录时间</span>
                <span className="text-right">操作</span>
              </div>
              {loading && (
                <p className="px-1 py-8 text-[13px] text-muted-foreground">加载中…</p>
              )}
              {!loading && mistakes.length === 0 && (
                <p className="px-1 py-8 text-[13px] text-muted-foreground">
                  还没有错题记录，做错的题会自动收录到这里。
                </p>
              )}
              {mistakes.map((mistake) => (
                <div key={mistake.id} className="border-b border-[#f0f0f0] px-1 py-4">
                  <div className="grid grid-cols-[minmax(0,1fr)_92px_150px_96px] items-start gap-4">
                    <div className="min-w-0">
                      <div className="text-[12px] text-muted-foreground">{mistake.chapter}</div>
                      <div className="mt-1 text-[13px] leading-6">
                        <PlainMath text={mistake.question.content.question} />
                      </div>
                      <p className="mt-1.5 text-[12px] text-muted-foreground">
                        你的答案：{mistake.wrong_key}　正确答案：
                        {mistake.question.content.correct_answer}
                      </p>
                    </div>
                    <div className="pt-0.5">
                      <Badge variant={mistake.is_resolved ? 'secondary' : 'destructive'}>
                        {mistake.is_resolved ? '已掌握' : '待巩固'}
                      </Badge>
                      <div className="mt-1.5 text-[11px] tabular-nums text-muted-foreground">
                        重练 {mistake.retry_count} 次
                      </div>
                    </div>
                    <div className="pt-0.5 text-[12px] tabular-nums text-muted-foreground">
                      {formatDateTime(mistake.created_at)}
                    </div>
                    <div className="flex justify-end pt-0.5">
                      <Button variant="outline" size="sm" onClick={() => openRetry(mistake)}>
                        一键重练
                      </Button>
                    </div>
                  </div>
                  {/* 解析与注意占满整行宽度，避免在窄列内换行影响阅读 */}
                  <div className="mt-3 rounded-[10px] bg-[#f7f7f7] p-3 text-[13px] leading-6">
                    <p className="mb-1 font-medium">解析</p>
                    <PlainMath text={mistake.question.content.analysis} />
                  </div>
                  <div className="mt-2 rounded-[10px] border border-amber-200 bg-amber-50 p-3 text-[13px] leading-6">
                    <span className="font-medium">注意：</span>
                    <PlainMath text={mistake.question.content.attention} />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="mx-auto w-full max-w-[1000px]">
              <div className="grid grid-cols-[minmax(0,1fr)_170px_92px_92px] items-center gap-4 border-b border-[#f0f0f0] px-1 py-2 text-[12px] text-[#8c8c8c]">
                <span>章节</span>
                <span>最近学习</span>
                <span>正确率</span>
                <span>状态</span>
              </div>
              {!loading && sessions.length === 0 && (
                <p className="px-1 py-8 text-[13px] text-muted-foreground">还没有学习记录。</p>
              )}
              {sessions.map((session) => (
                <div
                  key={session.id}
                  className="grid grid-cols-[minmax(0,1fr)_170px_92px_92px] items-center gap-4 border-b border-[#f0f0f0] px-1 py-3.5"
                >
                  <p className="truncate text-[13px] font-medium">
                    {session.subject} {session.chapter}
                  </p>
                  <span className="text-[12px] tabular-nums text-muted-foreground">
                    {formatDateTime(session.updated_at)}
                  </span>
                  <span className="text-[12px] tabular-nums text-muted-foreground">
                    {session.accuracy !== null ? `${Math.round(session.accuracy * 100)}%` : '—'}
                  </span>
                  <Badge variant={session.status === 'MASTERED' ? 'secondary' : 'outline'}>
                    {session.status === 'MASTERED' ? '已掌握' : '学习中'}
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </ScrollArea>
      </section>

      {/* 重练弹窗：内部滚动区固定最大高度，作答后展示结果与解析 */}
      <Dialog
        open={Boolean(retrying)}
        onOpenChange={(open) => {
          if (!open) setRetrying(null)
        }}
      >
        <DialogContent className="max-h-[88vh] max-w-[560px] overflow-hidden p-5">
          {retrying && (
            <>
              <DialogTitle>重练错题</DialogTitle>
              <DialogDescription>{retrying.chapter}</DialogDescription>
              <ScrollArea className="min-h-0 max-h-[56vh]" viewportClassName="space-y-3 text-[13px] leading-6">
                <PlainMath text={retrying.question.content.question} />
                <div className="space-y-2">
                  {retrying.question.content.options.map((option) => (
                    <QuizOptionButton
                      key={option.key}
                      optionKey={option.key}
                      text={option.text}
                      selected={selectedKey === option.key}
                      correct={option.key === retrying.question.content.correct_answer}
                      answered={Boolean(result)}
                      disabled={Boolean(result)}
                      onSelect={(key) => void submitRetry(key)}
                    />
                  ))}
                </div>
                {result && (
                  <div className="space-y-3">
                    <div
                      className={cn(
                        'rounded-[10px] border p-3 text-[13px] leading-6',
                        result.correct
                          ? 'border-green-200 bg-green-50 text-green-700'
                          : 'border-red-200 bg-red-50 text-red-600'
                      )}
                    >
                      {result.correct
                        ? '回答正确，错题已标记为已掌握。'
                        : '回答错误，再看看解析吧。'}
                    </div>
                    <div className="rounded-[10px] bg-[#f7f7f7] p-3 text-[13px] leading-6">
                      <p className="mb-1 font-medium">解析</p>
                      <PlainMath text={retrying.question.content.analysis} />
                    </div>
                    <div className="rounded-[10px] border border-amber-200 bg-amber-50 p-3 text-[13px] leading-6">
                      <span className="font-medium">注意：</span>
                      <PlainMath text={retrying.question.content.attention} />
                    </div>
                  </div>
                )}
              </ScrollArea>
              <DialogFooter>
                <DialogClose asChild>
                  <Button variant="outline" size="sm">
                    关闭
                  </Button>
                </DialogClose>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
