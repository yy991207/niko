import type { ReactElement } from 'react'
import { CheckCircle2, Compass, Target } from 'lucide-react'
import type { CourseOutlineBlock } from '@shared/schemas/lesson.schema'
import PlainMath from './PlainMath'

interface Props {
  block: CourseOutlineBlock
}

// 课程导学卡片：白底细边框，展示课程标题、导语、学习目标与课程结构概览（左侧目录由 CourseOutlineNav 负责）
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
    <div
      id="block-outline"
      data-block-id="outline"
      className="scroll-mt-4 rounded-[14px] border border-[#ececec] bg-white p-5"
    >
      <p className="flex items-center gap-1.5 text-[11px] font-medium tracking-wide text-muted-foreground">
        <Compass className="h-3.5 w-3.5" />
        课程导学
      </p>
      <h2 className="mt-1.5 text-[16px] font-semibold leading-snug tracking-tight">
        {block.title}
      </h2>
      {block.content.intro && (
        <p className="mt-2 text-[13px] leading-6 text-foreground/85">
          <PlainMath text={block.content.intro} />
        </p>
      )}
      {groups.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {groups.map((group) => (
            <span
              key={group.label}
              className="inline-flex items-center rounded-md border border-border bg-[#fafafa] px-2 py-0.5 text-[11.5px] text-muted-foreground"
            >
              {group.label} · {group.count}
            </span>
          ))}
        </div>
      )}
      {objectives.length > 0 && (
        <div className="mt-3.5 rounded-[10px] border border-border bg-[#fafafa] p-3.5">
          <p className="flex items-center gap-1.5 text-[13px] font-medium">
            <Target className="h-3.5 w-3.5 text-muted-foreground" />
            课程目标
          </p>
          <ul className="mt-2 space-y-1.5">
            {objectives.map((objective, index) => (
              <li
                key={index}
                className="flex items-start gap-1.5 text-[13px] leading-6 text-foreground/85"
              >
                <CheckCircle2 className="mt-[5px] h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1">
                  <PlainMath text={objective} />
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
