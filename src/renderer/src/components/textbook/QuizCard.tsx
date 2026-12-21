import type { ReactElement } from 'react'
import type { InteractiveQuizBlock } from '@shared/schemas/lesson.schema'
import { Button } from '../ui/button'
import PlainMath from './PlainMath'
import TextbookCard from './TextbookCard'
import Section from './Section'

interface Props {
  block: InteractiveQuizBlock
  isVariant?: boolean
  active: boolean
  readOnly?: boolean
  activeSection?: string | null
  onReplay: () => void
  onPace: (direction: 'SLOWER' | 'FASTER') => void
  onEnterQuiz?: (blockId: string) => void
}

const DIFFICULTY_LABEL: Record<InteractiveQuizBlock['difficulty'], string> = {
  BASIC: '基础题',
  APPLICATION: '应用题',
  TRAP: '易错陷阱题',
}

// 讲义里的同步小测卡片：只展示题目，作答统一在右侧答题页完成
export default function QuizCard({
  block,
  isVariant = false,
  active,
  readOnly = false,
  activeSection = null,
  onReplay,
  onPace,
  onEnterQuiz,
}: Props): ReactElement {
  return (
    <TextbookCard
      blockId={block.block_id}
      badge={isVariant ? '变式训练' : '同步小测'}
      badgeVariant={isVariant ? 'default' : 'secondary'}
      title={block.title}
      active={active}
      readOnly={readOnly}
      onReplay={onReplay}
      onPace={onPace}
    >
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <span>{DIFFICULTY_LABEL[block.difficulty]}</span>
      </div>
      <Section section="question" activeSection={activeSection} cardActive={active}>
        <PlainMath text={block.content.question} />
      </Section>

      <Section
        section="options"
        activeSection={activeSection}
        cardActive={active}
        className="space-y-2"
      >
        {block.content.options.map((option) => (
          <div
            key={option.key}
            className="flex w-full items-start gap-2 rounded-lg border bg-card px-3 py-2 text-left text-sm"
          >
            <span className="font-semibold">{option.key}.</span>
            <PlainMath text={option.text} className="flex-1" />
          </div>
        ))}
      </Section>

      {!readOnly && (
        <Button size="sm" onClick={() => onEnterQuiz?.(block.block_id)}>
          去答题
        </Button>
      )}
    </TextbookCard>
  )
}
