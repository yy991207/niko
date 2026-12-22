import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react'
import {
  BookOpen,
  EllipsisVertical,
  GraduationCap,
  ListChecks,
  Loader2,
  Package,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react'
import type { ArtifactDTO, ArtifactDetailDTO } from '@shared/schemas/ipc'
import { useLessonStore } from '../stores/useLessonStore'
import { useEduMode } from '../stores/useEduMode'
import { SKIN_ACCENT_HEX } from '../lib/skins'
import ActionButton from '../components/common/ActionButton'
import { Checkbox as GlassCheckbox } from '../components/liquid-glass/controls/Checkbox'
import {
  GlassMenu,
  GlassMenuContent,
  GlassMenuItem,
  GlassMenuSeparator,
  GlassMenuTrigger,
} from '../components/liquid-glass/glass-menu'
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogTitle,
} from '../components/liquid-glass/glass-dialog'
import PanelHeader from '../components/common/PanelHeader'
import ListItem from '../components/common/ListItem'
import EmptyState from '../components/common/EmptyState'
import ConfirmDialog from '../components/common/ConfirmDialog'
import ArtifactPreview from '../components/textbook/ArtifactPreview'

function formatTime(timestamp: number): string {
  const date = new Date(timestamp)
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`
}

interface Props {
  onGoStudy?: () => void
}

export default function ArtifactsPage({ onGoStudy }: Props): ReactElement {
  const [artifacts, setArtifacts] = useState<ArtifactDTO[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [detail, setDetail] = useState<ArtifactDetailDTO | null>(null)
  const [loading, setLoading] = useState(true)
  const [renameTarget, setRenameTarget] = useState<ArtifactDTO | null>(null)
  const [renameTitle, setRenameTitle] = useState('')
  const [error, setError] = useState('')
  const [deleteTarget, setDeleteTarget] = useState<ArtifactDTO | null>(null)
  const [creatingSession, setCreatingSession] = useState(false)
  const [attaching, setAttaching] = useState(false)
  const currentSessionId = useLessonStore((s) => s.sessionId)
  const [studyError, setStudyError] = useState('')
  const [batchMode, setBatchMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [batchDeleteOpen, setBatchDeleteOpen] = useState(false)
  const eduMode = useEduMode((s) => s.mode)
  const initialOpenedRef = useRef(false)

  const load = useCallback(async (): Promise<void> => {
    try {
      setArtifacts(await window.tutorApi.listArtifacts())
    } finally {
      setLoading(false)
    }
  }, [])

  const open = useCallback(async (id: string): Promise<void> => {
    setActiveId(id)
    setStudyError('')
    const data = await window.tutorApi.getArtifact(id)
    setDetail(data)
  }, [])

  // 产物详情“去学习”：创建一条绑定该产物 id 的新会话，载入学习页（沿用现有音频与讲解逻辑）
  const goStudyFromArtifact = async (artifact: ArtifactDetailDTO): Promise<void> => {
    if (creatingSession) return
    setCreatingSession(true)
    setStudyError('')
    try {
      const { sessionId } = await window.tutorApi.createSessionFromArtifact(artifact.id)
      await useLessonStore.getState().loadSession(sessionId)
      // 默认发言作为真实用户请求发给 Agent 并写入会话历史（老师可读取当前绑定的产物内容后回复）
      void useLessonStore.getState().sendUserInput(artifact.title.trim() || '开始学习')
      onGoStudy?.()
    } catch (err) {
      setStudyError(err instanceof Error ? err.message : '创建学习会话失败，请重试')
    } finally {
      setCreatingSession(false)
    }
  }

  // 把已有产物添加到当前对话，并在学习页右侧预览显示
  const attachToCurrentSession = async (artifact: ArtifactDetailDTO): Promise<void> => {
    if (!currentSessionId || attaching) return
    setAttaching(true)
    setStudyError('')
    try {
      await useLessonStore.getState().attachArtifactToSession(artifact.id)
      onGoStudy?.()
    } catch (err) {
      setStudyError(err instanceof Error ? err.message : '添加失败，请重试')
    } finally {
      setAttaching(false)
    }
  }

  useEffect(() => {
    void load()
  }, [load])

  // 首次加载后自动打开第一份产物，少点一步
  useEffect(() => {
    if (loading || initialOpenedRef.current || artifacts.length === 0) return
    initialOpenedRef.current = true
    void open(artifacts[0].id)
  }, [loading, artifacts, open])

  const close = (): void => {
    setActiveId(null)
    setDetail(null)
  }

  const openRename = (artifact: ArtifactDTO): void => {
    setRenameTarget(artifact)
    setRenameTitle(artifact.title)
    setError('')
  }

  const submitRename = async (): Promise<void> => {
    if (!renameTarget) return
    const title = renameTitle.trim()
    if (!title) {
      setError('名称不能为空')
      return
    }
    await window.tutorApi.renameArtifact(renameTarget.id, title)
    if (detail && detail.id === renameTarget.id) {
      setDetail({ ...detail, title })
    }
    setRenameTarget(null)
    await load()
  }

  const handleDelete = async (): Promise<void> => {
    if (!deleteTarget) return
    await window.tutorApi.deleteArtifact(deleteTarget.id)
    if (activeId === deleteTarget.id) {
      close()
    }
    await load()
  }

  const enterBatchMode = (): void => {
    setSelectedIds(new Set())
    setBatchMode(true)
  }
  const exitBatchMode = (): void => {
    setBatchMode(false)
    setSelectedIds(new Set())
  }
  const toggleSelectArtifact = (id: string): void => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }
  const allArtifactsSelected =
    artifacts.length > 0 && artifacts.every((item) => selectedIds.has(item.id))
  const toggleSelectAllArtifacts = (): void => {
    setSelectedIds(allArtifactsSelected ? new Set() : new Set(artifacts.map((item) => item.id)))
  }

  return (
    <div className="flex min-h-0 flex-1">
      <aside className="flex w-[288px] shrink-0 flex-col border-r border-border/50 bg-card/60 backdrop-blur-xl personal:w-[272px]">
        <PanelHeader
          title="全部产物"
          actions={
            batchMode ? (
              <ActionButton
                variant="ghost"
                size="sm"
                className="!h-7 !px-2 text-xs"
                onClick={exitBatchMode}
              >
                取消
              </ActionButton>
            ) : (
              <span className="text-[11px] tabular-nums text-muted-foreground">
                {artifacts.length} 份
              </span>
            )
          }
        />
        {batchMode && (
          <div className="flex items-center gap-2 px-2.5 pb-2 pt-0.5">
            <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
              已选 {selectedIds.size} 项
            </span>
            <ActionButton
              variant="ghost"
              size="sm"
              className="!h-7 !px-2 text-xs"
              onClick={toggleSelectAllArtifacts}
            >
              {allArtifactsSelected ? '取消全选' : '全选'}
            </ActionButton>
            <ActionButton
              variant="destructive"
              size="sm"
              icon={<Trash2 />}
              className="!h-7 !px-2.5 text-xs"
              disabled={selectedIds.size === 0}
              onClick={() => setBatchDeleteOpen(true)}
            >
              删除
            </ActionButton>
          </div>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          {loading ? (
            <div className="space-y-2 p-1">
              {[0, 1, 2].map((index) => (
                <div
                  key={index}
                  className="animate-pulse rounded-xl border border-border/60 bg-card p-3 personal:rounded-lg"
                >
                  <div className="h-3.5 w-2/3 rounded bg-muted" />
                  <div className="mt-2 h-3 w-1/2 rounded bg-muted/70" />
                </div>
              ))}
            </div>
          ) : artifacts.length === 0 ? (
            <EmptyState
              compact
              className="pt-10"
              icon={<Package />}
              title="还没有产物"
              description="去学习页输入章节，生成第一份同步教辅。"
              action={
                onGoStudy && (
                  <ActionButton variant="soft" size="sm" onClick={onGoStudy}>
                    去学习页
                  </ActionButton>
                )
              }
            />
          ) : (
            <div className="space-y-0.5">
              {artifacts.map((artifact) => {
                const selected = selectedIds.has(artifact.id)
                return (
                <ListItem
                  key={artifact.id}
                  active={batchMode ? selected : activeId === artifact.id}
                  selectable={batchMode}
                  selection={
                    batchMode ? (
                      <GlassCheckbox label="" checked={selected} size="sm" color={SKIN_ACCENT_HEX[eduMode]} />
                    ) : undefined
                  }
                  onSelect={
                    batchMode ? () => toggleSelectArtifact(artifact.id) : () => void open(artifact.id)
                  }
                  icon={
                    <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary/[0.08] text-primary ring-1 ring-inset ring-primary/10 personal:rounded-md">
                      <Package className="h-3.5 w-3.5" />
                    </span>
                  }
                  title={artifact.title}
                  meta={
                    <span className="tabular-nums">
                      {artifact.block_count} 张卡片 · {formatTime(artifact.updated_at)}
                    </span>
                  }
                  actions={
                    <GlassMenu>
                      <GlassMenuTrigger
                        aria-label="更多操作"
                        title="更多操作"
                        className="!h-8 !w-8 !px-0"
                      >
                        <EllipsisVertical />
                      </GlassMenuTrigger>
                      <GlassMenuContent align="end" side="bottom">
                        <GlassMenuItem onSelect={() => openRename(artifact)}>
                          <Pencil /> 重命名
                        </GlassMenuItem>
                        <GlassMenuItem onSelect={enterBatchMode}>
                          <ListChecks /> 批量操作
                        </GlassMenuItem>
                        <GlassMenuSeparator />
                        <GlassMenuItem
                          onSelect={() => setDeleteTarget(artifact)}
                          className="text-destructive"
                        >
                          <Trash2 /> 删除
                        </GlassMenuItem>
                      </GlassMenuContent>
                    </GlassMenu>
                  }
                />
                )
              })}
            </div>
          )}
        </div>
      </aside>

      <section className="flex min-w-0 flex-1 flex-col">
        {detail ? (
          <>
            <PanelHeader
              title={
                <>
                  <span className="min-w-0 truncate">{detail.title}</span>
                  <ActionButton
                    variant="ghost"
                    size="iconSm"
                    icon={creatingSession ? <Loader2 className="animate-spin" /> : <GraduationCap />}
                    className="shrink-0 text-muted-foreground hover:text-primary"
                    aria-label="去学习"
                    title="去学习"
                    disabled={creatingSession}
                    onClick={() => void goStudyFromArtifact(detail)}
                  />
                  <ActionButton
                    variant="ghost"
                    size="iconSm"
                    icon={attaching ? <Loader2 className="animate-spin" /> : <Plus />}
                    className="shrink-0 text-muted-foreground hover:text-primary"
                    aria-label="加入当前对话"
                    title={currentSessionId ? '加入当前对话' : '请先打开或新建一个对话'}
                    disabled={!currentSessionId || attaching}
                    onClick={() => void attachToCurrentSession(detail)}
                  />
                </>
              }
              subtitle={`${detail.block_count} 张卡片 · 更新于 ${formatTime(detail.updated_at)}`}
              actions={
                <ActionButton
                  variant="ghost"
                  size="iconSm"
                  icon={<X />}
                  className="text-muted-foreground hover:text-foreground"
                  aria-label="关闭产物预览"
                  title="关闭产物预览"
                  onClick={close}
                />
              }
            />
            {studyError && <p className="px-4 pt-2 text-xs text-destructive">{studyError}</p>}
            <div className="min-h-0 flex-1 overflow-y-auto p-4">
              <div className="mx-auto w-full max-w-3xl">
                <ArtifactPreview
                  blocks={detail.blocks}
                  narration={detail.narration}
                  interactive={false}
                  emptyText="该产物暂无内容"
                />
              </div>
            </div>
          </>
        ) : (
          <div className="canvas-bg flex flex-1 items-center justify-center p-6">
            <EmptyState
              icon={<BookOpen />}
              title={loading ? '正在加载产物…' : '选择一份产物开始查看'}
              description={
                artifacts.length === 0
                  ? '还没有生成过产物，先去学习页学一节课吧。'
                  : '在左侧点击任意一份产物，这里会展示完整的教辅内容。'
              }
              action={
                artifacts.length === 0 && onGoStudy ? (
                  <ActionButton variant="soft" size="sm" onClick={onGoStudy}>
                    去学习页
                  </ActionButton>
                ) : undefined
              }
            />
          </div>
        )}
      </section>

      <GlassDialog
        open={Boolean(renameTarget)}
        onOpenChange={(open) => {
          if (!open) {
            setRenameTarget(null)
            setError('')
          }
        }}
      >
        <GlassDialogContent className="overflow-hidden">
          <GlassDialogTitle>重命名产物</GlassDialogTitle>
          <GlassDialogDescription>给这份教辅产物起一个容易记住的名字。</GlassDialogDescription>
          <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault()
              void submitRename()
            }}
          >
            <input
              name="artifactTitle"
              aria-label="产物名称"
              value={renameTitle}
              maxLength={100}
              required
              autoFocus
              autoComplete="off"
              onChange={(e) => {
                setRenameTitle(e.target.value)
                if (error) setError('')
              }}
              onFocus={(e) => e.currentTarget.select()}
              placeholder="例如：相反数 同步教辅"
              className="-mx-2 h-12 rounded-full bg-current/8 px-5 text-[15px] text-foreground outline-none placeholder:text-muted-foreground/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[hsl(var(--primary))]"
            />
            {error && <p className="text-[13px] text-destructive">{error}</p>}
            <GlassDialogFooter>
              <GlassDialogClose
                onClick={() => {
                  setRenameTarget(null)
                  setError('')
                }}
              >
                取消
              </GlassDialogClose>
              <GlassDialogClose
                type="submit"
                variant="solid"
                className="!bg-primary text-primary-foreground hover:!brightness-95"
              >
                保存
              </GlassDialogClose>
            </GlassDialogFooter>
          </form>
        </GlassDialogContent>
      </GlassDialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
        title="删除这份产物？"
        description={
          deleteTarget
            ? `「${deleteTarget.title}」删除后无法恢复，对应的对话记录会保留。`
            : undefined
        }
        confirmText="删除"
        onConfirm={handleDelete}
      />

      <ConfirmDialog
        open={batchDeleteOpen}
        onOpenChange={(open) => {
          if (!open) setBatchDeleteOpen(false)
        }}
        title={`删除选中的 ${selectedIds.size} 份产物？`}
        description="删除后无法恢复，对应的对话记录会保留。"
        confirmText="删除"
        onConfirm={async () => {
          const ids = [...selectedIds]
          await window.tutorApi.deleteArtifacts(ids)
          if (activeId && ids.includes(activeId)) {
            close()
          }
          await load()
          setBatchDeleteOpen(false)
          exitBatchMode()
        }}
      />
    </div>
  )
}
