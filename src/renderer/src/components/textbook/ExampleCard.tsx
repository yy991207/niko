import type { ReactElement } from 'react'
import type { ExampleProblemBlock } from '@shared/schemas/lesson.schema'
import MathText from './MathText'
import TextbookCard from './TextbookCard'
import Section from './Section'

interface Props {
  block: ExampleProblemBlock
  active: boolean
  readOnly?: boolean
  activeSection?: string | null
  onReplay: () => void
  onPace: (direction: 'SLOWER' | 'FASTER') => void
}

export default function ExampleCard({
  block,
  active,
  readOnly = false,
  activeSection = null,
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
      <Section section="question" activeSection={activeSection}>
        <p className="mb-1 font-semibold">题目</p>
        <MathText text={block.content.question} />
      </Section>
      <Section section="analysis" activeSection={activeSection} className="rounded-lg bg-muted p-3">
        <p className="mb-1 font-semibold">解析</p>
        <MathText text={block.content.analysis} />
      </Section>
      <Section section="solution" activeSection={activeSection}>
        <p className="mb-1 font-semibold">解</p>
        <MathText text={block.content.solution} />
      </Section>
    </TextbookCard>
  )
}
