import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@renderer/lib/utils'

// 徽标：小号圆角标签，默认绿色浅底用于状态点缀，secondary 为中性灰
const badgeVariants = cva(
  'inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-2 py-0.5 text-[11px] font-medium leading-4',
  {
    variants: {
      variant: {
        default: 'border-transparent bg-[#e8f7ee] text-[#15803d]',
        secondary: 'border-transparent bg-[#f2f2f2] text-[#666666]',
        destructive: 'border-transparent bg-red-50 text-red-600',
        success: 'border-transparent bg-[#e8f7ee] text-[#15803d]',
        warning: 'border-transparent bg-amber-50 text-amber-700',
        info: 'border-transparent bg-[#f2f2f2] text-[#555555]',
        outline: 'border-border bg-transparent text-muted-foreground',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  }
)

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps): React.ReactElement {
  return <div className={cn(badgeVariants({ variant }), className)} {...props} />
}

export { Badge, badgeVariants }
