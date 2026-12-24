import type { ReactElement } from 'react'
import { cn } from '@renderer/lib/utils'

interface Props {
  className?: string
}

// 默认会话页吉祥物：扁平机器人头像（纯色块，不使用渐变），仅作装饰
export default function Mascot({ className }: Props): ReactElement {
  return (
    <svg
      viewBox="0 0 104 80"
      aria-hidden="true"
      className={cn('h-14 w-auto shrink-0', className)}
      fill="none"
    >
      {/* 猫耳 */}
      <path d="M26 24 L24 6 L40 15 Z" fill="#ededed" stroke="#d6d6d6" strokeWidth="2" strokeLinejoin="round" />
      <path d="M78 24 L80 6 L64 15 Z" fill="#ededed" stroke="#d6d6d6" strokeWidth="2" strokeLinejoin="round" />
      {/* 两侧耳机 */}
      <rect x="4" y="34" width="12" height="20" rx="6" fill="#c9c9c9" />
      <rect x="88" y="34" width="12" height="20" rx="6" fill="#c9c9c9" />
      {/* 头部外壳 */}
      <rect x="14" y="16" width="76" height="50" rx="20" fill="#f0f0f0" stroke="#d6d6d6" strokeWidth="2" />
      {/* 面屏 */}
      <rect x="26" y="26" width="52" height="30" rx="13" fill="#1f1f1f" />
      {/* 双眼 */}
      <rect x="37" y="35" width="8" height="12" rx="4" fill="#3ee0c8" />
      <rect x="59" y="35" width="8" height="12" rx="4" fill="#3ee0c8" />
      <circle cx="40" cy="38.5" r="1.4" fill="#ffffff" />
      <circle cx="62" cy="38.5" r="1.4" fill="#ffffff" />
      {/* 下巴底座 */}
      <rect x="36" y="68" width="32" height="9" rx="4.5" fill="#e2e2e2" />
    </svg>
  )
}
