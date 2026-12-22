import type { ReactElement, RefObject } from 'react'
import { BookOpen } from 'lucide-react'
import type { CourseOutlineBlock, LessonBlock, NarrationSegment } from '@shared/schemas/lesson.schema'
import NarrationLine from './NarrationLine'
import CourseOverviewCard from './CourseOverviewCard'
import KnowledgeCard from './KnowledgeCard'
import ExampleCard from './ExampleCard'
import PitfallCard from './PitfallCard'
import QuizCard from './QuizCard'
import QuizEntryCard from './QuizEntryCard'

interface Props {
  blocks: LessonBlock[]
  narration?: NarrationSegment[]
  activeBlockId?: string | null
  activeSection?: string | null
  interactive?: boolean
  containerRef?: RefObject<HTMLDivElement | null>
  emptyText?: string
  onReplay?: (blockId: string) => void
  onPace?: (direction: 'SLOWER' | 'FASTER') => void
  onChipClick?: (blockId: string, question: string) => void
}

// 产物预览组件：按卡片顺序渲染一节课的全部教辅内容，学习页与产物页共用
export default function ArtifactPreview({
  blocks,
  narration = [],
  activeBlockId = null,
  activeSection = null,
  interactive = true,
  containerRef,
  emptyText = '暂无内容',
  onReplay,
  onPace,
  onChipClick,
}: Props): ReactElement {
  if (blocks.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2.5 rounded-2xl border border-dashed border-border/80 bg-card/60 px-6 py-10 text-center text-sm text-muted-foreground personal:rounded-xl">
        <BookOpen className="h-5 w-5 text-muted-foreground/70" />
        {emptyText}
      </div>
    )
  }

  // 只在产物中显示开场、模块衔接、收束三类念白；卡片区块的讲稿已随卡片展示，不重复渲染
  const isNarrationLine = (section: string) =>
    section === 'opening' || section === 'closing' || section.startsWith('transition')
  const opening = narration.filter((n) => n.section === 'opening')
  const afterBlock = new Map<string, NarrationSegment[]>()
  for (const line of narration) {
    if (!isNarrationLine(line.section) || line.section === 'opening' || line.section === 'closing' || !line.block_id) continue
    const list = afterBlock.get(line.block_id) ?? []
    list.push(line)
    afterBlock.set(line.block_id, list)
  }
  const renderNarration = (line: NarrationSegment, key: string) => (
    <NarrationLine
      key={key}
      text={line.text}
      section={line.section}
      active={activeSection === line.section}
    />
  )

  // 课程目录卡片单独渲染为顶部“课程导学”，不参与正片卡片顺序
  const outline =
    blocks.find((block): block is CourseOutlineBlock => block.type === 'COURSE_OUTLINE') ?? null
  // 学习页里所有小测题统一在右侧答题页作答：讲义只显示一个统一答题入口
  const displayBlocks = blocks.filter(
    (block) =>
      block.type !== 'COURSE_OUTLINE' && !(interactive && block.type === 'INTERACTIVE_QUIZ')
  )

  return (
    <div ref={containerRef} className="space-y-4 personal:space-y-3">
      {outline && <CourseOverviewCard block={outline} />}
      {opening.map((line, i) => renderNarration(line, `opening-${i}`))}
      {displayBlocks.map((block) => {
        const active = activeBlockId === block.block_id
        const readOnly = !interactive
        const card = (() => {
        switch (block.type) {
          case 'KNOWLEDGE_POINT':
            return (
              <KnowledgeCard
                key={block.block_id}
                block={block}
                active={active}
                activeSection={activeSection}
                readOnly={readOnly}
                onReplay={() => onReplay?.(block.block_id)}
                onPace={(d) => onPace?.(d)}
                onChipClick={(q) => onChipClick?.(block.block_id, q)}
              />
            )
          case 'EXAMPLE_PROBLEM':
            return (
              <ExampleCard
                key={block.block_id}
                block={block}
                active={active}
                activeSection={activeSection}
                readOnly={readOnly}
                onReplay={() => onReplay?.(block.block_id)}
                onPace={(d) => onPace?.(d)}
              />
            )
          case 'PITFALL_ANALYSIS':
            return (
              <PitfallCard
                key={block.block_id}
                block={block}
                active={active}
                activeSection={activeSection}
                readOnly={readOnly}
                onReplay={() => onReplay?.(block.block_id)}
                onPace={(d) => onPace?.(d)}
              />
            )
          case 'INTERACTIVE_QUIZ':
            return (
              <QuizCard
                key={block.block_id}
                block={block}
                isVariant={block.block_id.startsWith('v-')}
                active={active}
                activeSection={activeSection}
                readOnly={readOnly}
                onReplay={() => onReplay?.(block.block_id)}
                onPace={(d) => onPace?.(d)}
              />
            )
          case 'COURSE_OUTLINE':
            return null
        }
        })()
        return (
          <div key={block.block_id} className="space-y-4">
            {card}
            {(afterBlock.get(block.block_id) ?? []).map((line, i) =>
              renderNarration(line, `${block.block_id}-narration-${i}`)
            )}
          </div>
        )
      })}
      {interactive && <QuizEntryCard />}
      {narration
        .filter((n) => n.section === 'closing')
        .map((line, i) => renderNarration(line, `closing-${i}`))}
    </div>
  )
}
