import type { ReactElement } from 'react'
import type { PitfallAnalysisBlock } from '@shared/schemas/lesson.schema'
import PlainMath from './PlainMath'
import TextbookCard from './TextbookCard'
import Section from './Section'

interface Props {
  block: PitfallAnalysisBlock
  active: boolean
  readOnly?: boolean
  activeSection?: string | null
  onReplay: () => void
  onPace: (direction: 'SLOWER' | 'FASTER') => void
}

export default function PitfallCard({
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
      badge="易错剖析"
      badgeVariant="destructive"
      title={block.title}
      active={active}
      readOnly={readOnly}
      onReplay={onReplay}
      onPace={onPace}
    >
      <Section section="pitfall" activeSection={activeSection} cardActive={active}>
        <span className="font-semibold">易错点：</span>
        <PlainMath text={block.content.pitfall_name} />
      </Section>
      <Section
        section="trap"
        activeSection={activeSection}
        cardActive={active}
        className="rounded-xl bg-muted/60 p-3.5 ring-1 ring-inset ring-border/50 personal:rounded-lg"
      >
        <p className="mb-1 text-[13px] font-semibold">陷阱例题</p>
        <PlainMath text={block.content.trap_question} />
        <p className="mt-2">
          <span className="font-semibold">答案：</span>
          <PlainMath text={block.content.answer} />
        </p>
      </Section>
      <Section
        section="attention"
        activeSection={activeSection}
        cardActive={active}
        className="rounded-xl bg-muted/60 p-3.5 ring-1 ring-inset ring-border/50 personal:rounded-lg"
      >
        <span className="font-semibold">注意：</span>
        <PlainMath text={block.content.attention} />
      </Section>
    </TextbookCard>
  )
}
