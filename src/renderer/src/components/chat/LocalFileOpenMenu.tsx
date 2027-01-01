import { useState, type ReactElement } from 'react'
import { ChevronDown, FolderOpen } from 'lucide-react'
import type { LocalFileOpenApp } from '@shared/schemas/ipc'
import { Button } from '../ui/button'
import { cn } from '@renderer/lib/utils'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu'

// 本地附件的「打开方式」下拉：主按钮用系统默认程序打开，下拉箭头列出可打开该文件的应用与「文件夹中打开」
// 应用列表首次展开时才向主进程查询（macOS 枚举较慢），并按文件路径缓存，避免重复拉起 osascript

// 前端兜底截断：与主进程上限保持一致，防止异常长列表撑开菜单
const MAX_OPEN_WAYS = 12

// 按文件路径缓存应用列表（会话内复用）
const waysCache = new Map<string, LocalFileOpenApp[]>()

interface LocalFileOpenMenuProps {
  path: string
  // card：附件卡片右侧分体按钮（打开 + 箭头）；image：图片缩略图右上角小箭头
  variant?: 'card' | 'image'
  className?: string
}

// 菜单内容：应用列表（限高滚动）+ 底部分隔线 + 文件夹中打开
function OpenWaysMenuBody({
  loading,
  error,
  apps,
  onOpenWith,
  onReveal,
}: {
  loading: boolean
  error: string
  apps: LocalFileOpenApp[]
  onOpenWith: (appPath: string) => void
  onReveal: () => void
}): ReactElement {
  return (
    <>
      <div className="max-h-64 overflow-y-auto">
        {loading && (
          <div className="px-2 py-1.5 text-xs text-muted-foreground">正在查找可用应用…</div>
        )}
        {!loading && apps.length === 0 && (
          <DropdownMenuItem disabled>{error || '无更多可选应用'}</DropdownMenuItem>
        )}
        {!loading &&
          apps.slice(0, MAX_OPEN_WAYS).map((app) => (
            <DropdownMenuItem key={app.path} onSelect={() => onOpenWith(app.path)}>
              {app.icon ? (
                <img src={app.icon} alt="" className="size-4 shrink-0 rounded" draggable={false} />
              ) : (
                <span className="size-4 shrink-0 rounded bg-muted" aria-hidden="true" />
              )}
              <span className="truncate">{app.name}</span>
            </DropdownMenuItem>
          ))}
      </div>
      <DropdownMenuSeparator />
      <DropdownMenuItem onSelect={onReveal}>
        <FolderOpen />
        <span>文件夹中打开</span>
      </DropdownMenuItem>
    </>
  )
}

export default function LocalFileOpenMenu({
  path,
  variant = 'card',
  className,
}: LocalFileOpenMenuProps): ReactElement {
  const [open, setOpen] = useState(false)
  const [apps, setApps] = useState<LocalFileOpenApp[]>(() => waysCache.get(path) ?? [])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  // 展开时懒加载应用列表：已缓存直接复用，失败时提示且不缓存
  const handleOpenChange = (next: boolean): void => {
    setOpen(next)
    if (!next || loading || waysCache.has(path)) return
    setLoading(true)
    setError('')
    // 用 async 包住同步异常（如旧版 preload 没有该方法），保证 loading 一定能结束
    void (async () => {
      try {
        const result = await window.tutorApi.getLocalFileOpenWays(path)
        if (!result.success) {
          setError(result.error ?? '查询打开方式失败')
          setApps([])
          return
        }
        waysCache.set(path, result.apps)
        setApps(result.apps)
      } catch {
        setError('查询打开方式失败')
      } finally {
        setLoading(false)
      }
    })()
  }

  // 用系统默认程序打开
  const openDefault = (): void => {
    void window.tutorApi.openLocalFile(path)
  }
  // 用指定应用打开
  const openWith = (appPath: string): void => {
    void window.tutorApi.openLocalFileWith(path, appPath)
  }
  // 在系统文件管理器中定位文件
  const reveal = (): void => {
    void window.tutorApi.revealLocalFile(path)
  }

  // 阻止事件冒泡到附件卡片本体（卡片点击=默认程序打开）
  const stop = (event: { stopPropagation: () => void }): void => event.stopPropagation()

  const menu = (
    <DropdownMenu open={open} onOpenChange={handleOpenChange}>
      <DropdownMenuTrigger asChild>
        {variant === 'card' ? (
          <Button
            variant="outline"
            className="h-6 w-6 rounded-l-none rounded-r-[8px] border-l-0 px-0"
            aria-label="选择打开方式"
            title="选择打开方式"
            onClick={stop}
            onKeyDown={stop}
          >
            <ChevronDown className="size-3.5" />
          </Button>
        ) : (
          <Button
            variant="soft"
            className="size-5 rounded-full p-0 [&_svg]:size-3"
            aria-label="选择打开方式"
            title="选择打开方式"
            onClick={stop}
            onKeyDown={stop}
          >
            <ChevronDown />
          </Button>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44">
        <OpenWaysMenuBody
          loading={loading}
          error={error}
          apps={apps}
          onOpenWith={openWith}
          onReveal={reveal}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  )

  if (variant === 'image') {
    // 图片缩略图：仅右上角提供下拉箭头，点缩略图本体仍是查看大图
    return <div className={cn('absolute right-1.5 top-1.5 z-10', className)}>{menu}</div>
  }

  return (
    <div className={cn('relative z-20 flex shrink-0 items-center', className)}>
      <Button
        variant="outline"
        className="h-6 rounded-r-none border-r-0 px-2 text-xs"
        title="用系统默认程序打开"
        onClick={(event) => {
          stop(event)
          openDefault()
        }}
        onKeyDown={stop}
      >
        打开
      </Button>
      {menu}
    </div>
  )
}
