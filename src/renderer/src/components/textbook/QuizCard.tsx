import type { ReactElement } from 'react'
import { Lightbulb } from 'lucide-react'
import type { InteractiveQuizBlock } from '@shared/schemas/lesson.schema'
import type { QuizAnswerState } from '../../stores/useLessonStore'
import { Button } from '../ui/button'
import { cn } from '@renderer/lib/utils'
import PlainMath from './PlainMath'
import TextbookCard from './TextbookCard'
import Section from './Section'

interface Props {
  block: InteractiveQuizBlock
  answer?: QuizAnswerState
  isVariant?: boolean
  active: boolean
  readOnly?: boolean
  activeSection?: string | null
  onSelect: (key: 'A' | 'B' | 'C' | 'D') => void
  onHint: () => void
  onReplay: () => void
  onPace: (direction: 'SLOWER' | 'FASTER') => void
}

const DIFFICULTY_LABEL: Record<InteractiveQuizBlock['difficulty'], string> = {
  BASIC: '基础题',
  APPLICATION: '应用题',
  TRAP: '易错陷阱题',
}

export default function QuizCard({
  block,
  answer,
  isVariant = false,
  active,
  readOnly = false,
  activeSection = null,
  onSelect,
  onHint,
  onReplay,
  onPace,
}: Props): ReactElement {
  const answered = Boolean(answer) || readOnly
  const correctKey = block.content.correct_answer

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
        {block.content.options.map((option) => {
          const isSelected = answer?.selected === option.key
          const isCorrect = option.key === correctKey
          const showCorrect = answered && isCorrect
          const showWrong = answered && isSelected && !isCorrect
          return (
            <button
              key={option.key}
              type="button"
              disabled={answered}
              onClick={() => onSelect(option.key)}
              className={cn(
                'flex w-full items-start gap-2 rounded-lg border px-3 py-2 text-left text-sm transition-colors',
                !answered && 'hover:border-primary hover:bg-primary/5',
                showCorrect && 'border-emerald-500 bg-emerald-50',
                showWrong && 'border-destructive bg-red-50',
                answered && !showCorrect && !showWrong && 'opacity-60'
              )}
            >
              <span className="font-semibold">{option.key}.</span>
              <PlainMath text={option.text} className="flex-1" />
            </button>
          )
        })}
      </Section>

      {!answered && (
        <Button variant="outline" size="sm" onClick={onHint}>
          <Lightbulb />
          💡 我需要一点提示
        </Button>
      )}

      {answered && (
        <div className="space-y-2">
          {answer && (
            <div
              className={cn(
                'rounded-lg p-3 text-sm',
                answer.correct ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-800'
              )}
            >
              {answer.correct
                ? `回答正确：${correctKey}`
                : `回答错误：你选了 ${answer.selected}，正确答案是 ${correctKey}`}
            </div>
          )}
          <div className="rounded-lg bg-muted p-3">
            <p className="mb-1 font-semibold">解析</p>
            <PlainMath text={block.content.analysis} />
          </div>
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
            <span className="font-semibold">注意：</span>
            <PlainMath text={block.content.attention} />
          </div>
        </div>
      )}
    </TextbookCard>
  )
}
