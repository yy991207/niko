import type { ReactElement, RefObject } from 'react'
import type { LessonBlock } from '@shared/schemas/lesson.schema'
import type { QuizAnswerState } from '../../stores/useLessonStore'
import KnowledgeCard from './KnowledgeCard'
import ExampleCard from './ExampleCard'
import PitfallCard from './PitfallCard'
import QuizCard from './QuizCard'

interface Props {
  blocks: LessonBlock[]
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

  return (
    <div ref={containerRef} className="space-y-4">
      {blocks.map((block) => {
        const active = activeBlockId === block.block_id
        const readOnly = !interactive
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
      })}
    </div>
  )
}
