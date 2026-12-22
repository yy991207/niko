import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type RefObject,
} from 'react'
import type {
  CourseOutlineBlock,
  LessonBlock,
  NarrationSegment,
  OutlineItemKind,
} from '@shared/schemas/lesson.schema'
import ArtifactPreview from './ArtifactPreview'
import CourseOutlineNav, { type OutlineNavGroup, type OutlineNavItem } from './CourseOutlineNav'

const GROUP_META: { kind: OutlineItemKind; label: string }[] = [
  { kind: 'KNOWLEDGE_POINT', label: '知识梳理' },
  { kind: 'EXAMPLE_PROBLEM', label: '典例精讲' },
  { kind: 'PITFALL_ANALYSIS', label: '易错剖析' },
  { kind: 'INTERACTIVE_QUIZ', label: '同步小测' },
]

interface Props {
  blocks: LessonBlock[]
  narration?: NarrationSegment[]
  activeBlockId?: string | null
  activeSection?: string | null
  interactive?: boolean
  emptyText?: string
  // 预览区内容滚动容器（学习页复用 panelScrollRef 以便切产物时回到顶部）
  scrollRef?: RefObject<HTMLDivElement | null>
  // 卡片内容容器（划词答疑 / 跟随播放定位用）
  contentRef?: RefObject<HTMLDivElement | null>
  onReplay?: (blockId: string) => void
  onPace?: (direction: 'SLOWER' | 'FASTER') => void
  onChipClick?: (blockId: string, question: string) => void
  // 学习页点击目录中的小测条目时直接进入答题页（可定位到对应题目）
  onEnterQuiz?: (blockId?: string) => void
}

// 课程预览布局：左侧为课程目录（可点击快捷跳转），右侧为可滚动的讲义内容
export default function LessonPreview({
  blocks,
  narration = [],
  activeBlockId = null,
  activeSection = null,
  interactive = true,
  emptyText = '暂无内容',
  scrollRef,
  contentRef,
  onReplay,
  onPace,
  onChipClick,
  onEnterQuiz,
}: Props): ReactElement {
  const innerScrollRef = useRef<HTMLDivElement | null>(null)
  const activeScrollRef = scrollRef ?? innerScrollRef
  const [activeId, setActiveId] = useState<string | null>(null)

  const outline = useMemo(
    () => blocks.find((block): block is CourseOutlineBlock => block.type === 'COURSE_OUTLINE') ?? null,
    [blocks]
  )
  const blockIdSet = useMemo(() => new Set(blocks.map((block) => block.block_id)), [blocks])
  const navGroups = useMemo<OutlineNavGroup[]>(() => {
    if (!outline) return []
    return GROUP_META.map((meta) => ({
      kind: meta.kind,
      label: meta.label,
      items: outline.content.items
        .filter((item) => item.kind === meta.kind)
        .map<OutlineNavItem>((item) => ({
          ...item,
          ready: blockIdSet.has(item.block_id),
        })),
    })).filter((group) => group.items.length > 0)
  }, [outline, blockIdSet])

  const anchorKey = useMemo(() => blocks.map((block) => block.block_id).join('|'), [blocks])

  // 滚动定位：以预览区内容容器顶部 88px 为参考线，高亮当前所在卡片对应的目录条目
  useEffect(() => {
    const container = activeScrollRef.current
    if (!container) return
    let raf = 0
    const update = (): void => {
      raf = 0
      const anchors = Array.from(container.querySelectorAll<HTMLElement>('[data-block-id]'))
      if (anchors.length === 0) {
        setActiveId(null)
        return
      }
      const containerTop = container.getBoundingClientRect().top
      let current = anchors[0].dataset.blockId ?? null
      for (const el of anchors) {
        if (el.getBoundingClientRect().top - containerTop <= 88) {
          current = el.dataset.blockId ?? current
        } else {
          break
        }
      }
      setActiveId(current)
    }
    const onScroll = (): void => {
      if (!raf) raf = requestAnimationFrame(update)
    }
    update()
    container.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => {
      container.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
      if (raf) cancelAnimationFrame(raf)
    }
  }, [activeScrollRef, anchorKey, interactive])

  const scrollToBlock = (blockId: string): void => {
    const container = activeScrollRef.current
    if (!container) return
    if (blockId === 'outline') {
      container.scrollTo({ top: 0, behavior: 'smooth' })
      setActiveId('outline')
      return
    }
    const target = container.querySelector<HTMLElement>(`[data-block-id="${blockId}"]`)
    if (!target) return
    setActiveId(blockId)
    target.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const selectItem = (item: OutlineNavItem): void => {
    if (!item.ready) return
    // 学习页小测统一在答题页完成：点击目录里的小测条目直接进入答题页并定位到该题
    if (interactive && item.kind === 'INTERACTIVE_QUIZ' && onEnterQuiz) {
      onEnterQuiz(item.block_id)
      return
    }
    scrollToBlock(item.block_id)
  }

  return (
    <div className="flex min-h-0 flex-1">
      {outline && navGroups.length > 0 && (
        <CourseOutlineNav
          title={outline.title}
          groups={navGroups}
          activeId={activeId}
          onSelect={selectItem}
          onOverview={() => scrollToBlock('outline')}
        />
      )}
      <div ref={activeScrollRef} className="min-h-0 flex-1 overflow-y-auto p-4">
        <div className="mx-auto w-full max-w-2xl">
          <ArtifactPreview
            blocks={blocks}
            narration={narration}
            activeBlockId={activeBlockId}
            activeSection={activeSection}
            interactive={interactive}
            containerRef={contentRef}
            emptyText={emptyText}
            onReplay={onReplay}
            onPace={onPace}
            onChipClick={onChipClick}
          />
        </div>
      </div>
    </div>
  )
}