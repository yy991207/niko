import { useEffect, useState, type MouseEvent as ReactMouseEvent, type ReactElement, type ReactNode } from 'react'
import {
  ChevronsUpDown,
  EllipsisVertical,
  ListChecks,
  LogOut,
  Library,
  MessageCircleQuestion,
  Plus,
  Settings,
  Trash2,
} from 'lucide-react'
import type { AccountDTO, LearningSessionDTO } from '@shared/schemas/ipc'
import { useLessonStore } from '../../stores/useLessonStore'
import { formatMonthDayTime } from '../../utils/time'
import { cn } from '@renderer/lib/utils'
import { Button } from '../ui/button'
import { ScrollArea } from '../ui/scroll-area'
import { Checkbox } from '../ui/checkbox'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover'
import { Separator } from '../ui/separator'
import ConfirmDialog from '../common/ConfirmDialog'
import EmptyState from '../common/EmptyState'

export type AppView = 'study' | 'library'

interface Props {
  view: AppView
  onNavigate: (v: AppView) => void
  onOpenSettings: () => void
  account: AccountDTO
  onLogout: () => void | Promise<void>
}

const SIDEBAR_MIN_WIDTH = 200
const SIDEBAR_MAX_WIDTH = 420

const NAV_ITEMS: { value: AppView; label: string; icon: ReactNode }[] = [
  { value: 'library', label: '资料库', icon: <Library className="h-4 w-4 shrink-0" /> },
]

// 侧栏通用导航行样式：激活浅灰底加深字重，其余悬停浅灰
function navRowClass(active: boolean): string {
  return cn(
    'flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[13px] transition-colors',
    active ? 'bg-[#e8e8e8] font-medium text-foreground' : 'text-[#3a3a3a] hover:bg-[#efefef]'
  )
}

// 会话标题：优先「学科 章节」，无学科时仅显示章节
function sessionTitle(session: LearningSessionDTO): string {
  return session.subject ? `${session.subject} ${session.chapter}` : session.chapter
}

// 主侧栏：品牌导航 + 最近会话（含批量删除）+ 底部账户菜单
export default function AppSidebar({
  view,
  onNavigate,
  onOpenSettings,
  account,
  onLogout,
}: Props): ReactElement {
  const sessions = useLessonStore((s) => s.sessions)
  const sessionId = useLessonStore((s) => s.sessionId)
  const loadSessions = useLessonStore((s) => s.loadSessions)
  const loadSession = useLessonStore((s) => s.loadSession)
  const deleteSession = useLessonStore((s) => s.deleteSession)
  const deleteSessions = useLessonStore((s) => s.deleteSessions)

  const [menuOpen, setMenuOpen] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<LearningSessionDTO | null>(null)
  const [batchMode, setBatchMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [batchDeleteOpen, setBatchDeleteOpen] = useState(false)
  // 侧栏宽度：可左右拖动调整（200~420），持久化到 localStorage
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    const saved = Number(localStorage.getItem('app.sidebarWidth'))
    return Number.isFinite(saved) && saved >= SIDEBAR_MIN_WIDTH && saved <= SIDEBAR_MAX_WIDTH
      ? saved
      : 240
  })

  const beginResize = (event: ReactMouseEvent): void => {
    event.preventDefault()
    const startX = event.clientX
    const startWidth = sidebarWidth
    const onMove = (ev: MouseEvent): void => {
      const next = Math.min(
        SIDEBAR_MAX_WIDTH,
        Math.max(SIDEBAR_MIN_WIDTH, startWidth + ev.clientX - startX)
      )
      setSidebarWidth(next)
      localStorage.setItem('app.sidebarWidth', String(next))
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

  useEffect(() => {
    void loadSessions()
  }, [loadSessions])

  const handleNewSession = (): void => {
    useLessonStore.getState().newSession()
    onNavigate('study')
  }

  const handleOpenSession = (id: string): void => {
    void loadSession(id)
    onNavigate('study')
  }

  const enterBatchMode = (): void => {
    setSelectedIds(new Set())
    setBatchMode(true)
  }

  const exitBatchMode = (): void => {
    setBatchMode(false)
    setSelectedIds(new Set())
  }

  const toggleSelect = (id: string): void => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const allSelected = sessions.length > 0 && sessions.every((item) => selectedIds.has(item.id))

  const toggleSelectAll = (): void => {
    setSelectedIds(allSelected ? new Set() : new Set(sessions.map((item) => item.id)))
  }

  const avatarInitial = (account.username.trim().charAt(0) || '?').toUpperCase()

  return (
    <aside
      className="relative flex shrink-0 flex-col border-r border-sidebar-border bg-sidebar"
      style={{ width: sidebarWidth }}
    >
      {/* 导航区：顶部留出一行，避开窗口左上角的红黄绿控制按钮 */}
      <nav className="space-y-0.5 px-2 pt-12">
        <button type="button" onClick={handleNewSession} className={navRowClass(false)}>
          <Plus className="h-4 w-4 shrink-0" />
          新建会话
        </button>
        {NAV_ITEMS.map((item) => (
          <button
            key={item.value}
            type="button"
            onClick={() => onNavigate(item.value)}
            aria-current={view === item.value ? 'page' : undefined}
            className={navRowClass(view === item.value)}
          >
            {item.icon}
            {item.label}
          </button>
        ))}
      </nav>

      {/* 最近会话 */}
      <div className="px-3 pb-1.5 pt-4 text-[11px] text-[#999]">最近</div>
      {batchMode && (
        <div className="flex flex-wrap items-center gap-1 px-2.5 pb-1.5">
          <span className="mr-auto truncate text-[11px] text-[#999]">
            已选 {selectedIds.size} 项
          </span>
          <Button variant="ghost" size="xs" onClick={toggleSelectAll}>
            {allSelected ? '取消全选' : '全选'}
          </Button>
          <Button
            variant="destructive"
            size="xs"
            disabled={selectedIds.size === 0}
            onClick={() => setBatchDeleteOpen(true)}
          >
            删除
          </Button>
          <Button variant="ghost" size="xs" onClick={exitBatchMode}>
            取消
          </Button>
        </div>
      )}
      <ScrollArea className="min-h-0 flex-1" viewportClassName="space-y-0.5 px-2 pb-2">
        {sessions.length === 0 ? (
          <EmptyState
            compact
            icon={<MessageCircleQuestion />}
            title="还没有对话记录"
            description="输入一个章节，开始第一课"
          />
        ) : (
          sessions.map((session) => {
            const active = batchMode ? selectedIds.has(session.id) : sessionId === session.id
            const selected = selectedIds.has(session.id)
            return (
              <div
                key={session.id}
                onClick={batchMode ? () => toggleSelect(session.id) : undefined}
                className={cn(
                  'group relative flex items-center rounded-lg',
                  active ? 'bg-[#e8e8e8]' : 'hover:bg-[#efefef]'
                )}
              >
                {batchMode && (
                  <span
                    className="pointer-events-none flex shrink-0 items-center pl-2.5"
                    aria-hidden
                  >
                    <Checkbox checked={selected} tabIndex={-1} />
                  </span>
                )}
                <button
                  type="button"
                  aria-pressed={batchMode ? selected : undefined}
                  onClick={batchMode ? undefined : () => handleOpenSession(session.id)}
                  className="flex min-w-0 flex-1 flex-col gap-0.5 rounded-lg px-2.5 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-black/10"
                >
                  <span
                    className={cn(
                      'truncate text-[13px] leading-5',
                      active ? 'font-medium text-foreground' : 'text-foreground'
                    )}
                  >
                    {sessionTitle(session)}
                  </span>
                  <span className="truncate text-[11px] leading-4 text-[#999]">
                    {formatMonthDayTime(session.updated_at)}
                  </span>
                </button>
                {!batchMode && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="更多操作"
                        className="absolute right-1 top-1.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 data-[state=open]:opacity-100"
                      >
                        <EllipsisVertical />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" side="bottom">
                      <DropdownMenuItem onSelect={enterBatchMode}>
                        <ListChecks /> 批量操作
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        onSelect={() => setDeleteTarget(session)}
                        className="text-destructive"
                      >
                        <Trash2 /> 删除
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </div>
            )
          })
        )}
      </ScrollArea>

      {/* 底部账户区 */}
      <div className="border-t border-sidebar-border p-2">
        <Popover open={menuOpen} onOpenChange={setMenuOpen}>
          <PopoverTrigger asChild>
            <button
              type="button"
              className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left transition-colors hover:bg-[#ececec]"
            >
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#dff3e6] text-[12px] font-medium text-[#15803d]">
                {avatarInitial}
              </span>
              <span className="min-w-0 flex-1 truncate text-[13px]">{account.username}</span>
              <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-[#999]" />
            </button>
          </PopoverTrigger>
          <PopoverContent side="top" align="start" className="w-[236px] p-0">
            <div className="flex items-center gap-3 p-4">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#dff3e6] text-[13px] font-medium text-[#15803d]">
                {avatarInitial}
              </span>
              <div className="min-w-0">
                <div className="truncate text-[14px] font-medium">{account.username}</div>
                <div className="text-[11px] text-muted-foreground">当前账号</div>
              </div>
            </div>
            <Separator />
            <div className="p-1">
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false)
                  onOpenSettings()
                }}
                className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] transition-colors hover:bg-[#f2f2f2]"
              >
                <Settings className="h-4 w-4 shrink-0" />
                设置
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false)
                  void onLogout()
                }}
                className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] transition-colors hover:bg-[#f2f2f2]"
              >
                <LogOut className="h-4 w-4 shrink-0" />
                退出登录
              </button>
            </div>
          </PopoverContent>
        </Popover>
      </div>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
        title="删除这条对话记录？"
        description={
          deleteTarget
            ? `「${deleteTarget.chapter}」的对话记录将被删除，已生成的产物内容会保留。`
            : undefined
        }
        confirmText="删除"
        onConfirm={async () => {
          if (deleteTarget) await deleteSession(deleteTarget.id)
          setDeleteTarget(null)
        }}
      />

      <ConfirmDialog
        open={batchDeleteOpen}
        onOpenChange={(open) => {
          if (!open) setBatchDeleteOpen(false)
        }}
        title={`删除选中的 ${selectedIds.size} 条对话记录？`}
        description="这些会话的对话记录将被删除，已生成的产物内容会保留。"
        confirmText="删除"
        onConfirm={async () => {
          const ids = [...selectedIds]
          if (ids.length > 0) await deleteSessions(ids)
          setBatchDeleteOpen(false)
          exitBatchMode()
        }}
      />

      {/* 右侧拖动条：拖动改变侧栏宽度 */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="拖动调整左侧栏宽度"
        title="拖动调整左侧栏宽度"
        onMouseDown={beginResize}
        className="group absolute inset-y-0 -right-[3px] z-20 w-[6px] cursor-col-resize"
      >
        <div className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-transparent transition-colors group-hover:bg-[#c9c9c9] group-active:bg-[#c9c9c9]" />
      </div>
    </aside>
  )
}
