import type { ReactElement, RefObject } from 'react'
import type { LessonBlock, NarrationSegment } from '@shared/schemas/lesson.schema'
import type { QuizAnswerState } from '../../stores/useLessonStore'
import NarrationLine from './NarrationLine'
import KnowledgeCard from './KnowledgeCard'
import ExampleCard from './ExampleCard'
import PitfallCard from './PitfallCard'
import QuizCard from './QuizCard'

interface Props {
  blocks: LessonBlock[]
  narration?: NarrationSegment[]
  answers?: Record<string, QuizAnswerState>
  activeBlockId?: string | null
  activeSection?: string | null
  interactive?: boolean
  containerRef?: RefObject<HTMLDivElement | null>
  emptyText?: string
  onSelectOption?: (blockId: string, key: 'A' | 'B' | 'C' | 'D') => void
  onHint?: (blockId: string) => void
  onReplay?: (blockId: string) => void
  onPace?: (direction: 'SLOWER' | 'FASTER') => void
  onChipClick?: (blockId: string, question: string) => void
}

// 产物预览组件：按卡片顺序渲染一节课的全部教辅内容，学习页与产物页共用
export default function ArtifactPreview({
  blocks,
  narration = [],
  answers = {},
  activeBlockId = null,
  activeSection = null,
  interactive = true,
  containerRef,
  emptyText = '暂无内容',
  onSelectOption,
  onHint,
  onReplay,
  onPace,
  onChipClick,
}: Props): ReactElement {
  if (blocks.length === 0) {
    return (
      <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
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
    <NarrationLine key={key} text={line.text} active={activeSection === line.section} />
  )

  return (
    <div ref={containerRef} className="space-y-4">
      {opening.map((line, i) => renderNarration(line, `opening-${i}`))}
      {blocks.map((block, blockIndex) => {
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
                answer={answers[block.block_id]}
                active={active}
                activeSection={activeSection}
                readOnly={readOnly}
                onSelect={(key) => onSelectOption?.(block.block_id, key)}
                onHint={() => onHint?.(block.block_id)}
                onReplay={() => onReplay?.(block.block_id)}
                onPace={(d) => onPace?.(d)}
              />
            )
        }
        })()
        return (
          <div key={block.block_id} className="space-y-4">
            {card}
            {(afterBlock.get(block.block_id) ?? []).map((line, i) =>
              renderNarration(line, `${block.block_id}-narration-${i}`)
            )}
            {blockIndex === blocks.length - 1 &&
              narration
                .filter((n) => n.section === 'closing')
                .map((line, i) => renderNarration(line, `closing-${i}`))}
          </div>
        )
      })}
    </div>
  )
}
