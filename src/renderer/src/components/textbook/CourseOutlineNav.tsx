import type { ReactElement } from 'react'
import { ListTree } from 'lucide-react'
import type { OutlineItemKind } from '@shared/schemas/lesson.schema'
import { cn } from '@renderer/lib/utils'

export interface OutlineNavItem {
  id: string
  kind: OutlineItemKind
  block_id: string
  title: string
  summary: string
  // 对应卡片是否已经生成（生成中尚未生成的条目置灰不可点）
  ready: boolean
}

export interface OutlineNavGroup {
  kind: OutlineItemKind
  label: string
  items: OutlineNavItem[]
}

interface Props {
  title: string
  groups: OutlineNavGroup[]
  activeId: string | null
  onSelect: (item: OutlineNavItem) => void
  onOverview?: () => void
}

// 预览区左侧课程目录：按四大模块分组展示，点击条目快捷跳转到对应卡片
export default function CourseOutlineNav({
  title,
  groups,
  activeId,
  onSelect,
  onOverview,
}: Props): ReactElement {
  const overviewActive = activeId === 'outline'
  return (
    <aside className="flex w-[188px] shrink-0 flex-col border-r border-border/50 bg-card/35 personal:w-[168px]">
      <button
        type="button"
        onClick={onOverview}
        title="回到课程导学"
        className={cn(
          'shrink-0 border-b border-border/40 px-3 py-3 text-left transition-colors hover:bg-muted/50',
          overviewActive && 'bg-primary/[0.06]'
        )}
      >
        <span className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-muted-foreground">
          <ListTree className="h-3.5 w-3.5" />
          本课目录
        </span>
        <span className="mt-1 block line-clamp-2 text-[12px] font-medium leading-snug text-foreground/85">
          {title}
        </span>
      </button>
      <nav
        aria-label="课程目录"
        className="min-h-0 flex-1 space-y-3 overflow-y-auto px-2 py-2.5 [scrollbar-width:thin]"
      >
        {groups.map((group) => (
          <div key={group.kind}>
            <p className="px-1.5 pb-1 text-[10.5px] font-medium tracking-wide text-muted-foreground/75">
              {group.label}
            </p>
            <ul className="space-y-0.5">
              {group.items.map((item) => {
                const active = activeId === item.block_id
                return (
                  <li key={`${group.kind}-${item.block_id}`}>
                    <button
                      type="button"
                      disabled={!item.ready}
                      onClick={() => onSelect(item)}
                      title={item.summary ? `${item.title}：${item.summary}` : item.title}
                      aria-current={active ? 'location' : undefined}
                      className={cn(
                        'flex w-full items-start gap-1.5 rounded-lg px-1.5 py-1.5 text-left text-[12px] leading-[1.45] transition-colors personal:rounded-md',
                        active
                          ? 'bg-primary/10 font-medium text-primary'
                          : 'text-foreground/80',
                        item.ready ? 'hover:bg-muted/70' : 'cursor-default opacity-45'
                      )}
                    >
                      <span
                        className={cn(
                          'mt-[6px] h-1.5 w-1.5 shrink-0 rounded-full',
                          active ? 'bg-primary' : 'bg-muted-foreground/40'
                        )}
                      />
                      <span className="min-w-0 flex-1 break-words">{item.title}</span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>
        ))}
      </nav>
    </aside>
  )
}