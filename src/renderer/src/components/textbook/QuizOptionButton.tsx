import type { ReactElement } from 'react'
import ActionButton from '../common/ActionButton'
import PlainMath from './PlainMath'
import { cn } from '@renderer/lib/utils'

type OptionKey = 'A' | 'B' | 'C' | 'D'

interface Props {
  optionKey: OptionKey
  text: string
  selected: boolean
  correct: boolean
  answered: boolean
  disabled?: boolean
  onSelect: (key: OptionKey) => void
}

// 答题选项按钮：答题页与错题重练共用，作答后按对错高亮
export default function QuizOptionButton({
  optionKey,
  text,
  selected,
  correct,
  answered,
  disabled = false,
  onSelect,
}: Props): ReactElement {
  const showCorrect = answered && correct
  const showWrong = answered && selected && !correct
  return (
    <ActionButton
      variant="outline"
      size="sm"
      disabled={disabled}
      onClick={() => onSelect(optionKey)}
      className={cn(
        '!h-auto w-full !justify-start gap-2 !whitespace-normal px-3.5 py-2.5 text-left text-sm',
        !answered && '!border-primary/40 hover:!bg-primary/[0.04]',
        showCorrect && '!border-success/50 !bg-success/[0.08]',
        showWrong && '!border-destructive/50 !bg-destructive/[0.06]',
        answered && !showCorrect && !showWrong && 'opacity-60'
      )}
    >
      <span className="font-semibold">{optionKey}.</span>
      <PlainMath text={text} className="flex-1" />
    </ActionButton>
  )
}
