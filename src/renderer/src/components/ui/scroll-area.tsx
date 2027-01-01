import * as React from 'react'
import { cn } from '@renderer/lib/utils'

// 全应用唯一的滚动容器组件：普通 div + 原生滚动，滚动条样式与显隐统一由 index.css 的全局规则
// 和 lib/scrollbar.ts 控制（默认隐藏，滚动时才显示），不再单独维护自定义滚动条
const ScrollArea = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement> & {
    viewportRef?: React.Ref<HTMLDivElement>
    viewportClassName?: string
    horizontal?: boolean
  }
>(({ className, children, viewportRef, viewportClassName, horizontal, ...props }, ref) => (
  <div ref={ref} className={cn('relative overflow-hidden', className)} {...props}>
    <div
      ref={viewportRef}
      data-slot="scroll-area-viewport"
      // max-h-[inherit]：外层只写了 max-height 时，滚动视口也必须被同样限高才会形成滚动容器
      className={cn(
        'h-full max-h-[inherit] w-full rounded-[inherit]',
        horizontal ? 'overflow-auto' : 'overflow-y-auto overflow-x-hidden',
        viewportClassName
      )}
    >
      {children}
    </div>
  </div>
))
ScrollArea.displayName = 'ScrollArea'

export { ScrollArea }
