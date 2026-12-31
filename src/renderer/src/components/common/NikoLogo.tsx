import type { ReactElement } from 'react'
import { cn } from '@renderer/lib/utils'
interface Props {
  className?: string
}

// niko 品牌 logo：四角星点 + 小写字标，颜色跟随主题前景色，仅用于新对话页输入框右上角
export default function NikoLogo({ className }: Props): ReactElement {
  return (
    <div
      className={cn('flex select-none items-center gap-1.5', className)}
      role="img"
      aria-label="niko"
    >
      {/* 四角星点徽标 */}
      <svg
        viewBox="0 0 24 24"
        className="h-5 w-5 shrink-0"
        fill="currentColor"
        aria-hidden="true"
      >
        <path d="M12 1.5c.5 5.6 4.9 10 10.5 10.5-5.6.5-10 4.9-10.5 10.5C11.5 16.9 7.1 12.5 1.5 12 7.1 11.5 11.5 7.1 12 1.5Z" />
      </svg>
      <span className="text-[22px] font-semibold leading-none tracking-[-0.03em]">
        niko
      </span>
    </div>
  )
}
