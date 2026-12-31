import * as React from 'react'
import * as SwitchPrimitives from '@radix-ui/react-switch'
import { cn } from '@renderer/lib/utils'

// 开关：开启态为参考图中的绿色，关闭态浅灰
const Switch = React.forwardRef<
  React.ElementRef<typeof SwitchPrimitives.Root>,
  React.ComponentPropsWithoutRef<typeof SwitchPrimitives.Root>
>(({ className, onPointerDown, onKeyDown, ...props }, ref) => {
  // 设置页开关的初始值多为异步载入：只有用户主动操作过才启用过渡动画，
  // 避免进入页面时开关从默认关闭态切到已保存的开启态时播放一次“打开”动画
  const [interactive, setInteractive] = React.useState(false)
  return (
    <SwitchPrimitives.Root
      className={cn(
        'peer inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border border-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black/10 disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:bg-[#22c55e] data-[state=unchecked]:bg-input',
        interactive ? 'transition-colors' : 'transition-none',
        className
      )}
      {...props}
      onPointerDown={(event) => {
        setInteractive(true)
        onPointerDown?.(event)
      }}
      onKeyDown={(event) => {
        setInteractive(true)
        onKeyDown?.(event)
      }}
      ref={ref}
    >
      <SwitchPrimitives.Thumb
        className={cn(
          'pointer-events-none block h-4 w-4 rounded-full bg-card shadow-sm ring-0 data-[state=checked]:translate-x-4 data-[state=unchecked]:translate-x-0.5',
          interactive ? 'transition-transform' : 'transition-none'
        )}
      />
    </SwitchPrimitives.Root>
  )
})
Switch.displayName = SwitchPrimitives.Root.displayName

export { Switch }
