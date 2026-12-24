import * as React from 'react'
import { cn } from '@renderer/lib/utils'

/**
 * 多行文本域：与 Input 同一套白底细边框风格，10px 圆角，无投影。
 */
const Textarea = React.forwardRef<HTMLTextAreaElement, React.ComponentProps<'textarea'>>(
  ({ className, ...props }, ref) => {
    return (
      <textarea
        className={cn(
          'flex min-h-[60px] w-full rounded-[10px] border border-input bg-white px-3 py-2 text-[13px] leading-6 text-foreground transition-colors placeholder:text-muted-foreground focus-visible:border-[#bfbfbf] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black/5 disabled:cursor-not-allowed disabled:opacity-50',
          className
        )}
        ref={ref}
        {...props}
      />
    )
  }
)
Textarea.displayName = 'Textarea'

export { Textarea }
