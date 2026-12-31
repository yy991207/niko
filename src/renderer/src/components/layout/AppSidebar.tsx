import { useEffect, useState, type MouseEvent as ReactMouseEvent, type ReactElement, type ReactNode } from 'react'
import {
  Check,
  ChevronRight,
  ChevronsUpDown,
  CircleAlert,
  CircleCheck,
  Download,
  EllipsisVertical,
  Loader2,
  ListChecks,
  LogOut,
  Library,
  PanelLeft,
  Palette,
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
import { useThemeStore, type ThemeMode } from '../../stores/useThemeStore'
import ConfirmDialog from '../common/ConfirmDialog'
import EmptyState from '../common/EmptyState'

export type AppView = 'study' | 'library'

interface Props {
  view: AppView
  onNavigate: (v: AppView) => void
  onOpenSettings: () => void
  account: AccountDTO
  onLogout: () => void | Promise<void>
  // 收起左侧栏
  onToggleSidebar: () => void
}

const SIDEBAR_MIN_WIDTH = 200
const SIDEBAR_MAX_WIDTH = 420

const THEME_OPTIONS: { value: ThemeMode; label: string; swatchClass: string }[] = [
  { value: 'dark', label: '黑色', swatchClass: 'bg-[#1f1f1f] border-[#4a4a4a]' },
  { value: 'light', label: '白色', swatchClass: 'bg-white border-border' },
]

const NAV_ITEMS: { value: AppView; label: string; icon: ReactNode }[] = [
  { value: 'library', label: '资料库', icon: <Library className="h-4 w-4 shrink-0" /> },
]

// 侧栏通用导航行样式：激活浅灰底加深字重，其余悬停浅灰
function navRowClass(active: boolean): string {
  return cn(
    'flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[13px] transition-colors',
    active ? 'bg-accent font-medium text-foreground' : 'text-sidebar-foreground hover:bg-accent'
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
  onToggleSidebar,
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
  // 正在导出会话记录的会话 id，导出中禁用该项避免重复点击
  const [exportingId, setExportingId] = useState<string | null>(null)
  const [themeMenuOpen, setThemeMenuOpen] = useState(false)
  const theme = useThemeStore((s) => s.theme)
  const setTheme = useThemeStore((s) => s.setTheme)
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

  const handleExportSession = async (session: LearningSessionDTO): Promise<void> => {
    setExportingId(session.id)
    try {
      const result = await window.tutorApi.exportSession(session.id)
      // 用户取消保存不提示；真正的失败把主进程返回的原因打印出来
      if (!result.success && result.message) {
        console.error('导出会话记录失败：', result.message)
      }
    } catch (err) {
      console.error('导出会话记录失败：', err)
    } finally {
      setExportingId(null)
    }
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
      {/* 顶部拖拽条：避开窗口左上角红黄绿控制按钮，同时提供拖动窗口的热区；右侧为收起侧栏按钮 */}
      <div className="flex h-12 shrink-0 items-center justify-end px-2 [-webkit-app-region:drag]">
        <Button
          variant="ghost"
          size="icon-sm"
          className="text-muted-foreground hover:text-foreground [-webkit-app-region:no-drag]"
          aria-label="收起左边栏"
          title="收起左边栏"
          onClick={onToggleSidebar}
        >
          <PanelLeft />
        </Button>
      </div>
      {/* 导航区 */}
      <nav className="space-y-0.5 px-2">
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
      <div className="px-3 pb-1.5 pt-4 text-[11px] text-muted-foreground">最近</div>
      {batchMode && (
        <div className="flex flex-wrap items-center gap-1 px-2.5 pb-1.5">
          <span className="mr-auto truncate text-[11px] text-muted-foreground">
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
            title="还没有对话记录"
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
                  active ? 'bg-accent' : 'hover:bg-accent'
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
                  className={cn(
                    'flex min-w-0 flex-1 flex-col gap-0.5 rounded-lg py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-black/10',
                    // 右侧预留给悬停出现的更多操作按钮，避免标题省略号被三点按钮压住
                    batchMode ? 'px-2.5' : 'pl-2.5 pr-10'
                  )}
                >
                  <span
                    className={cn(
                      'truncate text-[13px] leading-5',
                      active ? 'font-medium text-foreground' : 'text-foreground'
                    )}
                  >
                    {sessionTitle(session)}
                  </span>
                  <span className="truncate text-[11px] leading-4 text-muted-foreground">
                    {formatMonthDayTime(session.updated_at)}
                  </span>
                </button>
                {!batchMode && (
                  <>
                    {/* 未悬停时只展示最近一次回复状态的单个黑白 icon；鼠标悬停/聚焦/菜单打开时让位给三点操作按钮 */}
                    {session.replyState !== 'idle' && (
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute right-2 top-3 flex h-4 w-4 items-center justify-center text-muted-foreground transition-opacity group-hover:opacity-0 group-focus-within:opacity-0"
                      >
                        {session.replyState === 'ing' ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : session.replyState === 'success' ? (
                          <CircleCheck className="h-4 w-4" />
                        ) : (
                          <CircleAlert className="h-4 w-4" />
                        )}
                      </span>
                    )}
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        {/* 菜单打开时隐藏三点按钮，避免与状态图标重合 */}
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label="更多操作"
                          className="absolute right-1 top-1.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 data-[state=open]:opacity-0"
                        >
                          <EllipsisVertical />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" side="bottom">
                        <DropdownMenuItem onSelect={enterBatchMode}>
                          <ListChecks /> 批量操作
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          disabled={exportingId === session.id}
                          onSelect={() => void handleExportSession(session)}
                        >
                          <Download /> 导出会话记录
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
                  </>
                )}
              </div>
            )
          })
        )}
      </ScrollArea>

      {/* 底部账户区 */}
      <div className="border-t border-sidebar-border p-2">
        <Popover
          open={menuOpen}
          onOpenChange={(open) => {
            setMenuOpen(open)
            if (!open) setThemeMenuOpen(false)
          }}
        >
          <PopoverTrigger asChild>
            <button
              type="button"
              className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left transition-colors hover:bg-accent"
            >
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#dff3e6] text-[12px] font-medium text-[#15803d] dark:bg-success/20 dark:text-success">
                {avatarInitial}
              </span>
              <span className="min-w-0 flex-1 truncate text-[13px]">{account.username}</span>
              <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            </button>
          </PopoverTrigger>
          <PopoverContent side="top" align="start" className="w-[236px] p-0">
            <div className="p-1">
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false)
                  onOpenSettings()
                }}
                className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] transition-colors hover:bg-accent"
              >
                <Settings className="h-4 w-4 shrink-0" />
                设置
              </button>
              <button
                type="button"
                aria-expanded={themeMenuOpen}
                onClick={() => setThemeMenuOpen((prev) => !prev)}
                className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] transition-colors hover:bg-accent"
              >
                <Palette className="h-4 w-4 shrink-0" />
                <span className="flex-1 text-left">主题色</span>
                <ChevronRight
                  className={cn(
                    'h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform',
                    themeMenuOpen && 'rotate-90'
                  )}
                />
              </button>
              {themeMenuOpen && (
                <div className="mb-1 ml-6 mt-0.5 flex flex-col gap-0.5 border-l border-border pl-2">
                  {THEME_OPTIONS.map((option) => {
                    const active = theme === option.value
                    return (
                      <button
                        key={option.value}
                        type="button"
                        aria-current={active ? 'true' : undefined}
                        onClick={() => setTheme(option.value)}
                        className={cn(
                          'flex items-center gap-2 rounded-lg px-2 py-1.5 text-[12px] transition-colors hover:bg-accent',
                          active
                            ? 'bg-accent font-medium text-foreground'
                            : 'text-muted-foreground'
                        )}
                      >
                        <span
                          className={cn(
                            'h-3.5 w-3.5 shrink-0 rounded-full border',
                            option.swatchClass
                          )}
                        />
                        <span className="flex-1 text-left">{option.label}</span>
                        {active && <Check className="h-3.5 w-3.5 shrink-0" />}
                      </button>
                    )
                  })}
                </div>
              )}
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false)
                  void onLogout()
                }}
                className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] transition-colors hover:bg-accent"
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
        <div className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-transparent transition-colors group-hover:bg-muted-foreground/40 group-active:bg-muted-foreground/60" />
      </div>
    </aside>
  )
}
