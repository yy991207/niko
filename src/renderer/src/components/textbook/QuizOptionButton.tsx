import type { ReactElement } from 'react'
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

// 答题选项按钮：答题页与错题重练共用，作答后按对错以浅绿/浅红底细边框高亮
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
    <button
      type="button"
      disabled={disabled}
      onClick={() => onSelect(optionKey)}
      className={cn(
        'flex w-full items-start gap-2 rounded-[12px] border border-border bg-white px-4 py-3 text-left text-[13px] leading-6 transition-colors',
        !answered &&
          'hover:border-[#d4d4d4] hover:bg-[#f7f7f7] disabled:pointer-events-none disabled:opacity-60',
        showCorrect && 'border-green-300 bg-green-50 text-green-800',
        showWrong && 'border-red-300 bg-red-50 text-red-700',
        answered && !showCorrect && !showWrong && 'opacity-60'
      )}
    >
      <span className="font-semibold">{optionKey}.</span>
      <PlainMath text={text} className="flex-1" />
    </button>
  )
}
