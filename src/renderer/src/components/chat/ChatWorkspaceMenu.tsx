import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactElement,
  type SyntheticEvent,
} from 'react'
import { Check, FolderKanban, FolderOpen, Plus, Search, X } from 'lucide-react'
import type { WorkspaceDTO } from '@shared/schemas/ipc'
import { cn } from '@renderer/lib/utils'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover'
import { InputGroupButton } from '../ui/input-group'

interface Props {
  workspaceId: string
  className?: string
  onSelect?: (workspaceId: string) => void | Promise<void>
}

const WORKSPACE_NAME_MAX = 60
const WORKSPACE_SEARCH_MAX = 40
const WORKSPACE_LIST_LIMIT = 10

// 从所选文件夹路径取默认项目名
function folderNameFromPath(folderPath: string): string {
  const trimmed = folderPath.replace(/[\\/]+$/, '')
  const name = trimmed.split(/[\\/]/).pop() ?? ''
  return name.slice(0, WORKSPACE_NAME_MAX)
}

// 输入框底部的工作空间选择器：搜索/选择项目、新建项目、选择「未分类」
export default function ChatWorkspaceMenu({
  workspaceId,
  className,
  onSelect,
}: Props): ReactElement {
  // 点击触发按钮展开；仅点击外部、按 Esc 或选择后关闭
  const [open, setOpen] = useState(false)
  const [workspaces, setWorkspaces] = useState<WorkspaceDTO[]>([])
  const [keyword, setKeyword] = useState('')
  const [creating, setCreating] = useState(false)
  const [newName, setNewName] = useState('')
  const [folderPath, setFolderPath] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // 待二次确认删除的项目 id，空串表示没有处于确认态的行
  const [confirmId, setConfirmId] = useState('')

  const reload = useCallback(async (): Promise<void> => {
    try {
      setWorkspaces(await window.tutorApi.listWorkspaces())
    } catch {
      setWorkspaces([])
    }
  }, [])

  // 挂载、切换会话和工作空间变化时刷新列表，保证触发按钮能显示当前项目名称
  useEffect(() => {
    void reload()
  }, [reload, workspaceId])

  useEffect(() => {
    if (open) void reload()
  }, [open, reload])

  // 弹层关闭后清空搜索、新建态与删除确认态，避免下次展开残留上次输入
  useEffect(() => {
    if (open) return
    setKeyword('')
    setCreating(false)
    setNewName('')
    setFolderPath('')
    setError('')
    setConfirmId('')
  }, [open])

  const current = useMemo(
    () => workspaces.find((item) => item.id === workspaceId) ?? null,
    [workspaces, workspaceId]
  )
  const filtered = useMemo(() => {
    const key = keyword.trim().toLowerCase()
    const list = key
      ? workspaces.filter(
          (item) =>
            item.name.toLowerCase().includes(key) || item.path.toLowerCase().includes(key)
        )
      : workspaces
    return list.slice(0, WORKSPACE_LIST_LIMIT)
  }, [workspaces, keyword])

  // 选择某项后立即通知上层；解除绑定传空串
  const pick = async (id: string): Promise<void> => {
    setError('')
    setConfirmId('')
    await onSelect?.(id)
    setOpen(false)
  }

  // 删除项目：首次点击只进入确认态，再次点击才真删（只删记录，不删磁盘文件夹）
  const deleteItem = async (id: string): Promise<void> => {
    if (busy) return
    if (confirmId !== id) {
      setConfirmId(id)
      setError('')
      return
    }
    setBusy(true)
    setError('')
    try {
      await window.tutorApi.deleteWorkspace(id)
      window.dispatchEvent(new Event('tutor:workspaces-updated'))
      await reload()
      // 删的是当前选中项目时切回未分类，但不关闭弹层
      if (id === workspaceId) await onSelect?.('')
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除项目失败')
    } finally {
      setConfirmId('')
      setBusy(false)
    }
  }

  // 通过系统文件夹选择框选择一个机器上已有的文件夹作为项目目录
  const pickFolder = async (): Promise<void> => {
    setError('')
    try {
      const picked = await window.tutorApi.pickWorkspaceFolder()
      if (!picked) return
      setFolderPath(picked)
      setNewName((prev) => prev.trim() || folderNameFromPath(picked))
    } catch (err) {
      setError(err instanceof Error ? err.message : '选择文件夹失败')
    }
  }

  // 基于已选文件夹新建工作空间并自动绑定当前对话
  const submitCreate = async (): Promise<void> => {
    const name = newName.trim()
    if (!name || !folderPath || busy) return
    setBusy(true)
    setError('')
    try {
      const created = await window.tutorApi.createWorkspace({ name, path: folderPath })
      window.dispatchEvent(new Event('tutor:workspaces-updated'))
      await reload()
      setNewName('')
      setFolderPath('')
      await pick(created.id)
    } catch (err) {
      setError(err instanceof Error ? err.message : '新建项目失败')
    } finally {
      setBusy(false)
    }
  }

  // 阻止浮层内事件沿 React 树冒泡到输入组，避免点击输入框时被输入组的聚焦逻辑抢走焦点导致弹层关闭
  const stopBubble = (event: SyntheticEvent): void => {
    event.stopPropagation()
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <span className="inline-flex min-w-0">
        <PopoverTrigger asChild>
          <InputGroupButton
            size="sm"
            variant="ghost"
            className={cn(
              'h-7 max-w-[220px] gap-1.5 rounded-full border-0 bg-transparent px-2 text-xs text-muted-foreground shadow-none hover:bg-transparent hover:text-foreground',
              className
            )}
            aria-label="选择项目"
            title="选择项目"
          >
            <FolderKanban className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{current?.name || '选择项目'}</span>
          </InputGroupButton>
        </PopoverTrigger>
      </span>
      <PopoverContent
        align="start"
        side="top"
        className="w-56 p-2"
        onClick={stopBubble}
        onMouseDown={stopBubble}
        onKeyDown={stopBubble}
        // 弹层内输入框自行聚焦，不抢主输入框焦点
        onOpenAutoFocus={(event) => event.preventDefault()}
      >
        {creating ? (
          <div className="space-y-1.5">
            <div className="flex items-center gap-1.5">
              <FolderKanban className="ml-1 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              <Input
                autoFocus
                value={newName}
                onChange={(event) =>
                  setNewName(event.target.value.slice(0, WORKSPACE_NAME_MAX))
                }
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    void submitCreate()
                  } else if (event.key === 'Escape') {
                    event.preventDefault()
                    setCreating(false)
                    setNewName('')
                    setFolderPath('')
                    setError('')
                  }
                }}
                placeholder="项目名称（最多 60 字）"
                maxLength={WORKSPACE_NAME_MAX}
                disabled={busy}
                className="h-8 border-0 bg-transparent px-1 text-xs shadow-none focus-visible:border-0 focus-visible:ring-0"
              />
            </div>
            <button
              type="button"
              onClick={() => void pickFolder()}
              title={folderPath || '选择机器上已有的文件夹'}
              disabled={busy}
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-muted-foreground transition-colors hover:bg-accent disabled:pointer-events-none disabled:opacity-50"
            >
              <FolderOpen className="h-3.5 w-3.5 shrink-0" />
              <span className="min-w-0 flex-1 truncate">
                {folderPath || '选择已有文件夹'}
              </span>
            </button>
            {error && <div className="px-1 text-[11px] text-destructive">{error}</div>}
            <div className="flex items-center justify-end gap-1.5">
              <Button
                type="button"
                size="xs"
                variant="ghost"
                disabled={busy}
                onClick={() => {
                  setCreating(false)
                  setNewName('')
                  setFolderPath('')
                  setError('')
                }}
              >
                取消
              </Button>
              <Button
                type="button"
                size="xs"
                disabled={!newName.trim() || !folderPath || busy}
                onClick={() => void submitCreate()}
              >
                {busy ? '创建中' : '创建项目'}
              </Button>
            </div>
          </div>
        ) : (
          <>
            <div className="flex items-center gap-2 border-b border-border pb-2">
              <Search className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              <Input
                value={keyword}
                onChange={(event) => setKeyword(event.target.value.slice(0, WORKSPACE_SEARCH_MAX))}
                placeholder="搜索项目"
                maxLength={WORKSPACE_SEARCH_MAX}
                className="h-7 border-0 bg-transparent px-0 text-xs shadow-none focus-visible:ring-0"
              />
            </div>
            <div className="mt-2 max-h-[260px] overflow-y-auto">
              {filtered.length === 0 ? (
                <div className="px-2 py-3 text-xs text-muted-foreground">
                  {keyword ? '没有匹配的项目' : '还没有项目，点下方新建'}
                </div>
              ) : (
                filtered.map((item) => {
                  const selected = item.id === workspaceId
                  const confirming = confirmId === item.id
                  return (
                    <div
                      key={item.id}
                      className="group flex items-center gap-1 rounded-md pr-1 transition-colors hover:bg-accent"
                    >
                      <button
                        type="button"
                        onClick={() => void pick(item.id)}
                        title={item.path}
                        className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px]"
                      >
                        <Check
                          className={cn(
                            'h-3.5 w-3.5 shrink-0',
                            selected ? 'opacity-100' : 'opacity-0'
                          )}
                        />
                        <span className="min-w-0 flex-1 truncate">{item.name}</span>
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        aria-label={confirming ? `确认删除 ${item.name}` : `删除 ${item.name}`}
                        title={confirming ? '再次点击确认删除项目记录（不删除磁盘文件夹）' : '删除项目'}
                        onClick={(event) => {
                          event.stopPropagation()
                          void deleteItem(item.id)
                        }}
                        className={cn(
                          'inline-flex h-6 shrink-0 items-center justify-center rounded',
                          confirming
                            ? 'px-1.5 text-[11px] text-destructive transition-colors hover:bg-destructive/10 disabled:pointer-events-none disabled:opacity-50'
                            : 'w-6 text-muted-foreground opacity-0 transition-opacity hover:text-destructive focus-visible:opacity-100 group-hover:opacity-100'
                        )}
                      >
                        {confirming ? '确认删除' : <X className="h-3.5 w-3.5" />}
                      </button>
                    </div>
                  )
                })
              )}
              {error && <div className="px-1 text-[11px] text-destructive">{error}</div>}
            </div>
            <div className="mt-2 space-y-1 border-t border-border pt-2">
              <button
                type="button"
                onClick={() => {
                  setKeyword('')
                  setCreating(true)
                  setNewName('')
                  setFolderPath('')
                  setError('')
                  setConfirmId('')
                }}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] transition-colors hover:bg-accent"
              >
                <Plus className="h-3.5 w-3.5" />
                新建项目
              </button>
              <button
                type="button"
                onClick={() => void pick('')}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] transition-colors hover:bg-accent"
              >
                <Check
                  className={cn(
                    'h-3.5 w-3.5 shrink-0',
                    workspaceId === '' ? 'opacity-100' : 'opacity-0'
                  )}
                />
                未分类
              </button>
            </div>
          </>
        )}
      </PopoverContent>
    </Popover>
  )
}
