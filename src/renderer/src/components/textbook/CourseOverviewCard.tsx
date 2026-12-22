import type { ReactElement } from 'react'
import { CheckCircle2, Compass, Target } from 'lucide-react'
import type { CourseOutlineBlock } from '@shared/schemas/lesson.schema'
import PlainMath from './PlainMath'
import SurfaceCard from '../common/SurfaceCard'

interface Props {
  block: CourseOutlineBlock
}

// 课程导学卡片：展示课程标题、导语、学习目标与课程结构概览（左侧目录由 CourseOutlineNav 负责）
export default function CourseOverviewCard({ block }: Props): ReactElement {
  const objectives = block.content.objectives
  const items = block.content.items
  const groups = [
    { key: 'KNOWLEDGE_POINT', label: '知识梳理' },
    { key: 'EXAMPLE_PROBLEM', label: '典例精讲' },
    { key: 'PITFALL_ANALYSIS', label: '易错剖析' },
    { key: 'INTERACTIVE_QUIZ', label: '同步小测' },
  ]
    .map((group) => ({
      label: group.label,
      count: items.filter((item) => item.kind === group.key).length,
    }))
    .filter((group) => group.count > 0)

  return (
    <SurfaceCard
      id="block-outline"
      data-block-id="outline"
      className="scroll-mt-4 border-primary/25 bg-primary/[0.045] p-5 personal:p-4"
    >
      <p className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-primary">
        <Compass className="h-3.5 w-3.5" />
        课程导学
      </p>
      <h2 className="mt-1.5 text-[17px] font-semibold leading-snug tracking-tight personal:text-base">
        {block.title}
      </h2>
      {block.content.intro && (
        <p className="mt-2 text-[13.5px] leading-relaxed text-foreground/85">
          <PlainMath text={block.content.intro} />
        </p>
      )}
      {groups.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {groups.map((group) => (
            <span
              key={group.label}
              className="inline-flex items-center rounded-full bg-card/80 px-2 py-0.5 text-[11.5px] text-foreground/75 ring-1 ring-inset ring-border/60"
            >
              {group.label} · {group.count}
            </span>
          ))}
        </div>
      )}
      {objectives.length > 0 && (
        <div className="mt-3.5 rounded-xl border border-border/60 bg-card/70 p-3.5 personal:rounded-lg">
          <p className="flex items-center gap-1.5 text-[13px] font-semibold">
            <Target className="h-3.5 w-3.5 text-primary" />
            学习目标
          </p>
          <ul className="mt-2 space-y-1.5">
            {objectives.map((objective, index) => (
              <li
                key={index}
                className="flex items-start gap-1.5 text-[13px] leading-relaxed text-foreground/85"
              >
                <CheckCircle2 className="mt-[3px] h-3.5 w-3.5 shrink-0 text-primary/70" />
                <span className="min-w-0 flex-1">
                  <PlainMath text={objective} />
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </SurfaceCard>
  )
}