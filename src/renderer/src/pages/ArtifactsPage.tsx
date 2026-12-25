import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react'
import {
  BookOpen,
  ChevronDown,
  EllipsisVertical,
  MessageSquarePlus,
  ListChecks,
  ArrowLeftRight,
  Loader2,
  Package,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react'
import type { ArtifactDTO, ArtifactDetailDTO, LearningSessionDTO } from '@shared/schemas/ipc'
import { useLessonStore } from '../stores/useLessonStore'
import { Button } from '../components/ui/button'
import { Input } from '../components/ui/input'
import { Checkbox } from '../components/ui/checkbox'
import { ScrollArea } from '../components/ui/scroll-area'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '../components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../components/ui/dropdown-menu'
import ActionButton from '../components/common/ActionButton'
import ListItem from '../components/common/ListItem'
import EmptyState from '../components/common/EmptyState'
import ConfirmDialog from '../components/common/ConfirmDialog'
import ArtifactViewer, { formatLabel } from '../components/artifacts/ArtifactViewer'
import { formatDateTime } from '../utils/time'

interface Props {
  // 进入目标对话后切到学习页
  onOpenConversation?: () => void
  // 切换到资料库「错题本」页签
  onSwitchTab: () => void
}

// 资料库「产物」页签内容：左侧产物列表（可拖动宽度）+ 右侧只读预览
export default function ArtifactsPage({ onOpenConversation, onSwitchTab }: Props): ReactElement {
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
  const [addMenuOpen, setAddMenuOpen] = useState(false)
  const [sessions, setSessions] = useState<LearningSessionDTO[]>([])
  const [sessionListLoading, setSessionListLoading] = useState(false)
  const [addError, setAddError] = useState('')
  const [batchMode, setBatchMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [batchDeleteOpen, setBatchDeleteOpen] = useState(false)
  // 左侧产物列表宽度：可拖动分隔条调整，并记住上次宽度（220~460）
  const [listWidth, setListWidth] = useState<number>(() => {
    const saved = Number(localStorage.getItem('artifacts.listWidth'))
    return Number.isFinite(saved) && saved >= 220 && saved <= 460 ? saved : 300
  })
  const initialOpenedRef = useRef(false)

  const load = useCallback(async (): Promise<void> => {
    try {
      setArtifacts(await window.tutorApi.listArtifacts())
    } finally {
      setLoading(false)
    }
  }, [])

  // 打开产物：优先按库内虚拟路径读取内容，旧数据没有路径时退回按 id 查询
  const open = useCallback(async (id: string): Promise<void> => {
    setActiveId(id)
    setAddError('')
    const target = artifacts.find((item) => item.id === id)
    const data = target?.path
      ? await window.tutorApi.readArtifactByPath(target.path)
      : await window.tutorApi.getArtifact(id)
    setDetail(data)
  }, [artifacts])

  // 跳转到产物绑定的源对话
  const goToSession = async (sessionId: string): Promise<void> => {
    try {
      await useLessonStore.getState().loadSession(sessionId)
      onOpenConversation?.()
    } catch (err) {
      setAddError(err instanceof Error ? err.message : '打开对话失败')
    }
  }

  // 「添加到对话」下拉展开时刷新当前账户的已有对话列表（按最近学习时间倒序）
  const handleAddMenuOpenChange = (next: boolean): void => {
    setAddMenuOpen(next)
    if (!next) return
    setSessionListLoading(true)
    window.tutorApi
      .listSessions()
      .then((list) => setSessions(list))
      .catch(() => setSessions([]))
      .finally(() => setSessionListLoading(false))
  }

  // 「新的对话」：创建一条绑定该产物 id 的新会话，并进入目标对话
  const addToNewConversation = async (artifact: ArtifactDetailDTO): Promise<void> => {
    if (creatingSession) return
    setCreatingSession(true)
    setAddError('')
    try {
      const { sessionId } = await window.tutorApi.createSessionFromArtifact(artifact.id)
      await useLessonStore.getState().loadSession(sessionId)
      onOpenConversation?.()
    } catch (err) {
      setAddError(err instanceof Error ? err.message : '创建对话失败，请重试')
    } finally {
      setCreatingSession(false)
    }
  }

  // 选择已有对话：把产物加入该对话并进入目标对话，右侧预览定位到这份产物
  const addToExistingConversation = async (
    artifact: ArtifactDetailDTO,
    sessionId: string
  ): Promise<void> => {
    if (attaching) return
    setAttaching(true)
    setAddError('')
    try {
      await window.tutorApi.attachArtifactToSession(artifact.id, sessionId)
      await useLessonStore.getState().loadSession(sessionId)
      if (useLessonStore.getState().sessionId === sessionId) {
        useLessonStore.getState().openArtifact(artifact.id)
      }
      onOpenConversation?.()
    } catch (err) {
      setAddError(err instanceof Error ? err.message : '添加失败，请重试')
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
  // 拖动左侧列表与右侧预览之间的分隔条，实时改变列表宽度
  const beginResizeList = (event: React.MouseEvent): void => {
    event.preventDefault()
    const startX = event.clientX
    const startWidth = listWidth
    const onMove = (ev: MouseEvent): void => {
      const next = Math.min(460, Math.max(220, startWidth + ev.clientX - startX))
      setListWidth(next)
      localStorage.setItem('artifacts.listWidth', String(next))
    }
    const onUp = (): void => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      document.body.style.userSelect = ''
    }
    document.body.style.userSelect = 'none'
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }

  const allArtifactsSelected =
    artifacts.length > 0 && artifacts.every((item) => selectedIds.has(item.id))
  const toggleSelectAllArtifacts = (): void => {
    setSelectedIds(allArtifactsSelected ? new Set() : new Set(artifacts.map((item) => item.id)))
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 bg-white">
      <aside
        className="flex shrink-0 flex-col border-r border-sidebar-border bg-[#fafafa]"
        style={{ width: listWidth }}
      >
        {/* 左栏标题：参考 WorkBuddy 资料库二级侧栏的轻量标题行，标题旁提供切换页签按钮 */}
        <header className="flex h-12 shrink-0 items-center justify-between px-4">
          <div className="flex items-center gap-1">
            <span className="text-[15px] font-semibold text-foreground">产物</span>
            <Button
              variant="ghost"
              size="icon-sm"
              className="text-muted-foreground hover:text-foreground"
              aria-label="切换到错题本"
              title="切换到错题本"
              onClick={onSwitchTab}
            >
              <ArrowLeftRight />
            </Button>
          </div>
          {batchMode ? (
            <Button variant="ghost" size="xs" onClick={exitBatchMode}>
              取消
            </Button>
          ) : (
            <span className="text-[11px] tabular-nums text-muted-foreground">
              {artifacts.length} 份
            </span>
          )}
        </header>
        {batchMode && (
          <div className="flex items-center gap-2 px-3 pb-2">
            <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
              已选 {selectedIds.size} 项
            </span>
            <Button variant="ghost" size="xs" onClick={toggleSelectAllArtifacts}>
              {allArtifactsSelected ? '取消全选' : '全选'}
            </Button>
            <Button
              variant="destructive"
              size="xs"
              disabled={selectedIds.size === 0}
              onClick={() => setBatchDeleteOpen(true)}
            >
              <Trash2 />
              删除
            </Button>
          </div>
        )}
        <ScrollArea className="min-h-0 flex-1" viewportClassName="space-y-0.5 px-2 pb-2 pt-1">
          {loading ? (
            <div className="space-y-0.5">
              {[0, 1, 2].map((index) => (
                <div key={index} className="animate-pulse rounded-lg px-2.5 py-3">
                  <div className="h-3.5 w-2/3 rounded bg-[#ededed]" />
                  <div className="mt-2 h-3 w-1/2 rounded bg-[#f2f2f2]" />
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
                onOpenConversation && (
                  <ActionButton variant="soft" size="sm" onClick={onOpenConversation}>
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
                    active={activeId === artifact.id}
                    selectable={batchMode}
                    selection={
                      batchMode ? (
                        <Checkbox
                          checked={selected}
                          onCheckedChange={() => toggleSelectArtifact(artifact.id)}
                          aria-label={`选择 ${artifact.title}`}
                        />
                      ) : undefined
                    }
                    onSelect={
                      batchMode
                        ? () => toggleSelectArtifact(artifact.id)
                        : () => void open(artifact.id)
                    }
                    icon={<Package className="h-4 w-4 text-[#15803d]" />}
                    title={artifact.title}
                    meta={
                      <span className="tabular-nums">
                        {formatLabel(artifact.format)}
                        {artifact.kind === 'lesson' ? ` · ${artifact.block_count} 张卡片` : ''} ·{' '}
                        {formatDateTime(artifact.updated_at)}
                      </span>
                    }
                    actions={
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label="更多操作"
                            title="更多操作"
                          >
                            <EllipsisVertical />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" side="bottom">
                          <DropdownMenuItem onSelect={() => openRename(artifact)}>
                            <Pencil /> 重命名
                          </DropdownMenuItem>
                          <DropdownMenuItem onSelect={enterBatchMode}>
                            <ListChecks /> 批量操作
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            onSelect={() => setDeleteTarget(artifact)}
                            className="text-destructive"
                          >
                            <Trash2 /> 删除
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    }
                  />
                )
              })}
            </div>
          )}
        </ScrollArea>
      </aside>

      {/* 左右分栏拖动条：拖动改变产物列表宽度 */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="拖动调整产物列表宽度"
        title="拖动调整产物列表宽度"
        onMouseDown={beginResizeList}
        className="group relative w-[5px] shrink-0 cursor-col-resize"
      >
        <div className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-border transition-colors group-hover:bg-[#c9c9c9] group-active:bg-[#c9c9c9]" />
      </div>

      <section className="flex min-w-0 flex-1 flex-col">
        {/* 顶部拖动栏：始终保留，保证资料库任意状态下都能拖动窗口 */}
        <header className="flex h-12 shrink-0 items-center justify-end gap-1.5 px-4">
          {detail && (
            <div className="flex shrink-0 items-center gap-1.5">
              {/* 源对话被删除时只提示，不可跳转 */}
              {detail.session_id ? (
                <Button
                  variant="outline"
                  size="sm"
                  aria-label="前往会话"
                  title="前往产物绑定的对话"
                  onClick={() => void goToSession(detail.session_id as string)}
                >
                  前往会话
                </Button>
              ) : (
                <span className="text-xs text-muted-foreground">源对话已删除</span>
              )}
              {/* 添加到对话菜单：刷新会话列表、新建会话与选择已有对话 */}
              <DropdownMenu open={addMenuOpen} onOpenChange={handleAddMenuOpenChange}>
                <DropdownMenuTrigger asChild>
                  <Button size="sm" aria-label="添加到对话" title="添加到对话">
                    {creatingSession || attaching ? (
                      <Loader2 className="animate-spin" />
                    ) : (
                      <MessageSquarePlus />
                    )}
                    添加到对话
                    <ChevronDown />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" side="bottom" className="w-72">
                  <DropdownMenuGroup>
                    <DropdownMenuLabel>添加到对话</DropdownMenuLabel>
                    <DropdownMenuItem onSelect={() => void addToNewConversation(detail)}>
                      <Plus /> 新的对话
                    </DropdownMenuItem>
                  </DropdownMenuGroup>
                    <DropdownMenuSeparator />
                    <DropdownMenuGroup>
                      <DropdownMenuLabel>
                        {sessions.length > 10 ? '已有对话（最近 10 条）' : '已有对话'}
                      </DropdownMenuLabel>
                      {sessionListLoading ? (
                        <div className="px-2.5 py-2 text-[13px] text-muted-foreground">
                          正在加载对话…
                        </div>
                      ) : sessions.length === 0 ? (
                        <div className="px-2.5 py-2 text-[13px] text-muted-foreground">
                          暂无已有对话
                        </div>
                      ) : (
                        sessions.slice(0, 10).map((item) => (
                          <DropdownMenuItem
                            key={item.id}
                            onSelect={() => void addToExistingConversation(detail, item.id)}
                            className="!h-auto min-h-10 py-2"
                          >
                            <span className="min-w-0 flex-1 truncate">
                              {item.subject ? `${item.subject} ${item.chapter}` : item.chapter}
                            </span>
                            <span className="shrink-0 text-[11px] font-normal tabular-nums text-muted-foreground">
                              {formatDateTime(item.updated_at)}
                            </span>
                          </DropdownMenuItem>
                        ))
                      )}
                    </DropdownMenuGroup>
                  </DropdownMenuContent>
                </DropdownMenu>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon-sm" aria-label="更多操作" title="更多操作">
                      <EllipsisVertical />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" side="bottom">
                    <DropdownMenuItem onSelect={() => openRename(detail)}>
                      <Pencil /> 重命名
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onSelect={() => setDeleteTarget(detail)}
                      className="text-destructive"
                    >
                      <Trash2 /> 删除
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="关闭产物预览"
                  title="关闭产物预览"
                  onClick={close}
                >
                  <X />
                </Button>
            </div>
          )}
        </header>
        {detail ? (
          <>
            {addError && (
              <p className="shrink-0 px-4 pt-2 text-[12px] text-destructive">{addError}</p>
            )}
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-4 pb-4">
              <ArtifactViewer detail={detail} />
            </div>
          </>
        ) : (
          <div className="flex flex-1 items-center justify-center p-6">
            <EmptyState
              icon={<BookOpen />}
              title={loading ? '正在加载产物…' : '选择一份产物开始查看'}
              description={
                artifacts.length === 0
                  ? '还没有生成过产物，先去学习页学一节课吧。'
                  : '在左侧点击任意一份产物，这里会展示完整的教辅内容。'
              }
              action={
                artifacts.length === 0 && onOpenConversation ? (
                  <ActionButton variant="soft" size="sm" onClick={onOpenConversation}>
                    去学习页
                  </ActionButton>
                ) : undefined
              }
            />
          </div>
        )}
      </section>

      {/* 重命名弹窗：回车提交，保留名称非空校验 */}
      <Dialog
        open={Boolean(renameTarget)}
        onOpenChange={(open) => {
          if (!open) {
            setRenameTarget(null)
            setError('')
          }
        }}
      >
        <DialogContent className="max-w-[400px] overflow-hidden">
          <DialogTitle>重命名产物</DialogTitle>
          <DialogDescription>给这份教辅产物起一个容易记住的名字。</DialogDescription>
          <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault()
              void submitRename()
            }}
          >
            <Input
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
              className="h-10"
            />
            {error && <p className="text-[13px] text-destructive">{error}</p>}
            <DialogFooter>
              <DialogClose asChild>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setRenameTarget(null)
                    setError('')
                  }}
                >
                  取消
                </Button>
              </DialogClose>
              <Button type="submit" size="sm">
                保存
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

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
