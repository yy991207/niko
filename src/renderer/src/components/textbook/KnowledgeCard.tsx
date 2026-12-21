import type { ReactElement } from 'react'
import type { KnowledgePointBlock } from '@shared/schemas/lesson.schema'
import { Lightbulb } from 'lucide-react'
import PlainMath from './PlainMath'
import TextbookCard from './TextbookCard'
import Section from './Section'

interface Props {
  block: KnowledgePointBlock
  active: boolean
  readOnly?: boolean
  activeSection?: string | null
  onReplay: () => void
  onPace: (direction: 'SLOWER' | 'FASTER') => void
  onChipClick: (question: string) => void
}

export default function KnowledgeCard({
  block,
  active,
  readOnly = false,
  activeSection = null,
  onReplay,
  onPace,
  onChipClick,
}: Props): ReactElement {
  return (
    <TextbookCard
      blockId={block.block_id}
      badge="知识梳理"
      badgeVariant="info"
      title={block.title}
      active={active}
      readOnly={readOnly}
      onReplay={onReplay}
      onPace={onPace}
    >
      <Section section="definition" activeSection={activeSection} cardActive={active}>
        <span className="font-semibold">概念定义：</span>
        <PlainMath text={block.content.definition} />
      </Section>

      {block.content.tips.length > 0 && (
        <div className="rounded-xl bg-muted/60 p-3.5 ring-1 ring-inset ring-border/50 personal:rounded-lg">
          <p className="mb-1.5 flex items-center gap-1.5 text-[13px] font-semibold">
            <Lightbulb className="h-3.5 w-3.5 text-highlight" />
            温馨提示
          </p>
          <ol className="list-decimal space-y-1 pl-5 text-[13px] leading-relaxed marker:text-muted-foreground">
            {block.content.tips.map((tip, index) => (
              <li key={index}>
                <Section section={`tip${index}`} activeSection={activeSection} cardActive={active}>
                  <PlainMath text={tip} />
                </Section>
              </li>
            ))}
          </ol>
        </div>
      )}

      {!readOnly && block.content.preset_questions.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          <span className="mr-0.5 text-xs text-muted-foreground">猜你想问</span>
          {block.content.preset_questions.map((question, index) => (
            <button
              key={index}
              type="button"
              onClick={() => onChipClick(question)}
              className="h-auto max-w-full whitespace-normal rounded-full border border-border/80 bg-card px-3 py-1 text-left text-xs leading-5 text-foreground/85 transition-colors hover:border-primary/35 hover:bg-primary/[0.05] hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 personal:rounded-md"
            >
              <PlainMath text={question} />
            </button>
          ))}
        </div>
      )}
    </TextbookCard>
  )
}
