import type { ReactElement } from 'react'
import { ListTree } from 'lucide-react'
import type { OutlineItemKind } from '@shared/schemas/lesson.schema'
import { cn } from '@renderer/lib/utils'
import { ScrollArea } from '../ui/scroll-area'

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
  // 目录宽度可由父级传入并拖动调整；不传时用默认 188px
  width?: number
}

// 预览区左侧课程目录：白底细边框，按四大模块分组展示，点击条目快捷跳转到对应卡片
export default function CourseOutlineNav({
  title,
  groups,
  activeId,
  onSelect,
  onOverview,
  width = 188,
}: Props): ReactElement {
  const overviewActive = activeId === 'outline'
  return (
    <aside className="flex shrink-0 flex-col bg-white" style={{ width }}>
      <button
        type="button"
        onClick={onOverview}
        title="回到课程导学"
        className={cn(
          'shrink-0 border-b border-border px-3 py-3 text-left transition-colors hover:bg-[#f7f7f7]',
          overviewActive && 'bg-[#f5f5f5]'
        )}
      >
        <span className="flex items-center gap-1.5 text-[11px] font-medium tracking-wide text-muted-foreground">
          <ListTree className="h-3.5 w-3.5" />
          本课目录
        </span>
        <span className="mt-1 block line-clamp-2 text-[12px] font-medium leading-snug text-foreground">
          {title}
        </span>
      </button>
      <ScrollArea
        aria-label="课程目录"
        className="min-h-0 flex-1"
        viewportClassName="space-y-3 px-2 py-2.5"
      >
        {groups.map((group) => (
          <div key={group.kind}>
            <p className="px-1.5 pb-1 text-[11px] font-medium tracking-wide text-muted-foreground">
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
                        'flex w-full items-start gap-1.5 rounded-[8px] px-1.5 py-1.5 text-left text-[12px] leading-[1.45] transition-colors',
                        active
                          ? 'bg-[#f2f2f2] font-medium text-foreground'
                          : 'text-foreground/80',
                        item.ready ? 'hover:bg-[#f7f7f7]' : 'cursor-default opacity-45'
                      )}
                    >
                      <span
                        className={cn(
                          'mt-[6px] h-1.5 w-1.5 shrink-0 rounded-full',
                          active ? 'bg-primary' : 'bg-[#c9c9c9]'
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
      </ScrollArea>
    </aside>
  )
}
