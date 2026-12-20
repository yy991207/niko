import type { ReactElement } from 'react'
import type { ExampleProblemBlock } from '@shared/schemas/lesson.schema'
import MathText from './MathText'
import TextbookCard from './TextbookCard'

interface Props {
  block: ExampleProblemBlock
  active: boolean
  readOnly?: boolean
  onReplay: () => void
  onPace: (direction: 'SLOWER' | 'FASTER') => void
}

export default function ExampleCard({
  block,
  active,
  readOnly = false,
  onReplay,
  onPace,
}: Props): ReactElement {
  return (
    <TextbookCard
      blockId={block.block_id}
      badge="典例精讲"
      title={block.title}
      active={active}
      readOnly={readOnly}
      onReplay={onReplay}
      onPace={onPace}
    >
      <div>
        <p className="mb-1 font-semibold">题目</p>
        <MathText text={block.content.question} />
      </div>
      <div className="rounded-lg bg-muted p-3">
        <p className="mb-1 font-semibold">解析</p>
        <MathText text={block.content.analysis} />
      </div>
      <div>
        <p className="mb-1 font-semibold">解</p>
        <MathText text={block.content.solution} />
      </div>
    </TextbookCard>
  )
}
