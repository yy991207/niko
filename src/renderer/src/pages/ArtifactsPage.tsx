import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react'
import {
  BookOpen,
  ChevronDown,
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
import type { ArtifactDTO, ArtifactDetailDTO, LearningSessionDTO } from '@shared/schemas/ipc'
import { useLessonStore } from '../stores/useLessonStore'
import { useEduMode } from '../stores/useEduMode'
import { SKIN_ACCENT_HEX } from '../lib/skins'
import ActionButton from '../components/common/ActionButton'
import { Checkbox as GlassCheckbox } from '../components/liquid-glass/controls/Checkbox'
import {
  GlassMenu,
  GlassMenuContent,
  GlassMenuGroup,
  GlassMenuItem,
  GlassMenuLabel,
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
import { formatDateTime } from '../utils/time'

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
  const [studyMenuOpen, setStudyMenuOpen] = useState(false)
  const [sessions, setSessions] = useState<LearningSessionDTO[]>([])
  const [sessionListLoading, setSessionListLoading] = useState(false)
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

  // 「去上课」下拉展开时刷新当前账户的已有对话列表（按最近学习时间倒序）
  const handleStudyMenuOpenChange = (next: boolean): void => {
    setStudyMenuOpen(next)
    if (!next) return
    setSessionListLoading(true)
    window.tutorApi
      .listSessions()
      .then((list) => setSessions(list))
      .catch(() => setSessions([]))
      .finally(() => setSessionListLoading(false))
  }

  // 「新的对话」：创建一条绑定该产物 id 的新会话，载入学习页（沿用现有音频与讲解逻辑）
  const goStudyInNewSession = async (artifact: ArtifactDetailDTO): Promise<void> => {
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

  // 选择已有对话去上课：把产物加入该对话并载入学习页，右侧预览定位到这份产物
  const goStudyInExistingSession = async (
    artifact: ArtifactDetailDTO,
    sessionId: string
  ): Promise<void> => {
    if (attaching) return
    setAttaching(true)
    setStudyError('')
    try {
      await window.tutorApi.attachArtifactToSession(artifact.id, sessionId)
      await useLessonStore.getState().loadSession(sessionId)
      if (useLessonStore.getState().sessionId === sessionId) {
        useLessonStore.getState().openArtifact(artifact.id)
      }
      onGoStudy?.()
    } catch (err) {
      setStudyError(err instanceof Error ? err.message : '进入对话失败，请重试')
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

  // 删除产物后，若当前学习会话绑定过被删产物则重新载入，使会话按产物 id 查不到已删产物
  const reloadSessionIfBound = async (ids: string[]): Promise<void> => {
    const store = useLessonStore.getState()
    const sid = store.sessionId
    if (!sid) return
    const affected =
      ids.includes(store.artifactId ?? '') ||
      store.sessionArtifacts.some((item) => ids.includes(item.id))
    if (!affected) return
    await store.loadSession(sid)
  }

  const handleDelete = async (): Promise<void> => {
    if (!deleteTarget) return
    const deletedId = deleteTarget.id
    await window.tutorApi.deleteArtifact(deletedId)
    if (activeId === deletedId) {
      close()
    }
    await load()
    await reloadSessionIfBound([deletedId])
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
                      {artifact.block_count} 张卡片 · {formatDateTime(artifact.updated_at)}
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
                  <GlassMenu open={studyMenuOpen} onOpenChange={handleStudyMenuOpenChange}>
                    <GlassMenuTrigger
                      className="!h-8 shrink-0 !gap-1.5 !px-3 !text-xs"
                      aria-label="去上课"
                      title="去上课"
                    >
                      {creatingSession || attaching ? (
                        <Loader2 className="animate-spin" />
                      ) : (
                        <GraduationCap />
                      )}
                      去上课
                      <ChevronDown className="opacity-60" />
                    </GlassMenuTrigger>
                    <GlassMenuContent align="start" side="bottom" className="w-72">
                      <GlassMenuGroup>
                        <GlassMenuLabel>去上课</GlassMenuLabel>
                        <GlassMenuItem onSelect={() => void goStudyInNewSession(detail)}>
                          <Plus /> 新的对话
                        </GlassMenuItem>
                      </GlassMenuGroup>
                      <GlassMenuSeparator />
                      <GlassMenuGroup>
                        <GlassMenuLabel>
                          {sessions.length > 10 ? '已有对话（最近 10 条）' : '已有对话'}
                        </GlassMenuLabel>
                        {sessionListLoading ? (
                          <div className="px-3.5 py-2 text-xs opacity-60">正在加载对话…</div>
                        ) : sessions.length === 0 ? (
                          <div className="px-3.5 py-2 text-xs opacity-60">暂无已有对话</div>
                        ) : (
                          sessions.slice(0, 10).map((item) => (
                            <GlassMenuItem
                              key={item.id}
                              onSelect={() => void goStudyInExistingSession(detail, item.id)}
                              className="!h-auto min-h-10 py-2"
                            >
                              <span className="min-w-0 flex-1 truncate">
                                {item.subject ? `${item.subject} ${item.chapter}` : item.chapter}
                              </span>
                              <span className="shrink-0 text-[11px] font-normal tabular-nums opacity-55">
                                {formatDateTime(item.updated_at)}
                              </span>
                            </GlassMenuItem>
                          ))
                        )}
                      </GlassMenuGroup>
                    </GlassMenuContent>
                  </GlassMenu>
                </>
              }
              subtitle={`${detail.block_count} 张卡片 · 更新于 ${formatDateTime(detail.updated_at)}`}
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
          await reloadSessionIfBound(ids)
          setBatchDeleteOpen(false)
          exitBatchMode()
        }}
      />
    </div>
  )
}
