import type { ReactElement } from 'react'
import type { KnowledgePointBlock } from '@shared/schemas/lesson.schema'
import { Button } from '../ui/button'
import MathText from './MathText'
import TextbookCard from './TextbookCard'

interface Props {
  block: KnowledgePointBlock
  active: boolean
  readOnly?: boolean
  onReplay: () => void
  onPace: (direction: 'SLOWER' | 'FASTER') => void
  onChipClick: (question: string) => void
}

export default function KnowledgeCard({
  block,
  active,
  readOnly = false,
  onReplay,
  onPace,
  onChipClick,
}: Props): ReactElement {
  return (
    <TextbookCard
      blockId={block.block_id}
      badge="知识梳理"
      title={block.title}
      active={active}
      readOnly={readOnly}
      onReplay={onReplay}
      onPace={onPace}
    >
      <div>
        <span className="font-semibold">概念定义：</span>
        <MathText text={block.content.definition} />
      </div>

      {block.content.tips.length > 0 && (
        <div className="rounded-lg bg-muted p-3">
          <p className="mb-1 font-semibold">温馨提示</p>
          <ol className="list-decimal space-y-1 pl-5">
            {block.content.tips.map((tip, index) => (
              <li key={index}>
                <MathText text={tip} />
              </li>
            ))}
          </ol>
        </div>
      )}

      {!readOnly && block.content.preset_questions.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground">猜你想问：</span>
          {block.content.preset_questions.map((question, index) => (
            <Button
              key={index}
              variant="outline"
              size="sm"
              className="h-auto whitespace-normal py-1 text-left text-xs"
              onClick={() => onChipClick(question)}
            >
              {question}
            </Button>
          ))}
        </div>
      )}
    </TextbookCard>
  )
}
