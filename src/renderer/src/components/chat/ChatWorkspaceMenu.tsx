import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactElement,
  type SyntheticEvent,
} from 'react'
import { Check, ChevronDown, FolderKanban, Plus, Search } from 'lucide-react'
import type { WorkspaceDTO } from '@shared/schemas/ipc'
import { cn } from '@renderer/lib/utils'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import { useHoverMenu } from '@renderer/lib/useHoverMenu'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover'
import { InputGroupButton } from '../ui/input-group'

interface Props {
  workspaceId: string
  className?: string
  onSelect?: (workspaceId: string) => void | Promise<void>
}

const WORKSPACE_NAME_MAX = 60
const WORKSPACE_SEARCH_MAX = 40
const WORKSPACE_LIST_LIMIT = 100

// 输入框底部的工作空间选择器：搜索/选择项目、新建项目、选择「不在项目中工作」
export default function ChatWorkspaceMenu({
  workspaceId,
  className,
  onSelect,
}: Props): ReactElement {
  // 与其他底部菜单一致：鼠标滑过自动展开，移开后延时收起，同时保留点击操作
  const workspaceMenu = useHoverMenu()
  const open = workspaceMenu.open
  const [workspaces, setWorkspaces] = useState<WorkspaceDTO[]>([])
  const [keyword, setKeyword] = useState('')
  const [creating, setCreating] = useState(false)
  const [newName, setNewName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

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

  // 弹层关闭后清空搜索和新建态，避免下次展开残留上次输入
  useEffect(() => {
    if (open) return
    setKeyword('')
    setCreating(false)
    setNewName('')
    setError('')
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
    await onSelect?.(id)
    workspaceMenu.setOpen(false)
  }

  // 新建工作空间并自动绑定当前对话
  const submitCreate = async (): Promise<void> => {
    const name = newName.trim()
    if (!name || busy) return
    setBusy(true)
    setError('')
    try {
      const created = await window.tutorApi.createWorkspace(name)
      await reload()
      setNewName('')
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
    <Popover
      open={open}
      onOpenChange={(next) => workspaceMenu.setOpen(next)}
    >
      <span
        {...workspaceMenu.triggerHandlers}
        className="inline-flex min-w-0"
      >
        <PopoverTrigger asChild>
          <InputGroupButton
            size="sm"
            variant="ghost"
            className={cn(
              'h-7 max-w-[220px] gap-1.5 rounded-full border border-border bg-transparent px-2.5 text-xs text-muted-foreground shadow-none hover:bg-accent hover:text-foreground',
              className
            )}
            aria-label="选择项目"
            title="选择项目"
          >
            <FolderKanban className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{current?.name || '选择项目'}</span>
            <ChevronDown className="h-3 w-3 shrink-0 opacity-60" />
          </InputGroupButton>
        </PopoverTrigger>
      </span>
      <PopoverContent
        align="start"
        side="top"
        className="w-72 p-2"
        onClick={stopBubble}
        onMouseDown={stopBubble}
        onKeyDown={stopBubble}
        // 悬停展开时不抢走主输入框焦点，点击后再正常聚焦
        onOpenAutoFocus={(event) => event.preventDefault()}
        onPointerEnter={workspaceMenu.contentHandlers.onPointerEnter}
        onPointerLeave={workspaceMenu.contentHandlers.onPointerLeave}
      >
        {creating ? (
          <div>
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
                    setError('')
                  }
                }}
                placeholder="项目名称（最多 60 字）"
                maxLength={WORKSPACE_NAME_MAX}
                disabled={busy}
                className="h-8 border-0 bg-transparent px-1 text-xs shadow-none focus-visible:border-0 focus-visible:ring-0"
              />
              <Button
                type="button"
                size="xs"
                disabled={!newName.trim() || busy}
                onClick={() => void submitCreate()}
              >
                {busy ? '创建中' : '创建'}
              </Button>
            </div>
            {error && <div className="mt-1 px-1 text-[11px] text-destructive">{error}</div>}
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
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => void pick(item.id)}
                      title={item.path}
                      className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] transition-colors hover:bg-accent"
                    >
                      <Check
                        className={cn(
                          'h-3.5 w-3.5 shrink-0',
                          selected ? 'opacity-100' : 'opacity-0'
                        )}
                      />
                      <span className="min-w-0 flex-1 truncate">{item.name}</span>
                    </button>
                  )
                })
              )}
            </div>
            <div className="mt-2 space-y-1 border-t border-border pt-2">
              <button
                type="button"
                onClick={() => {
                  setKeyword('')
                  setCreating(true)
                  setError('')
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
                不在项目中工作
              </button>
            </div>
          </>
        )}
      </PopoverContent>
    </Popover>
  )
}
