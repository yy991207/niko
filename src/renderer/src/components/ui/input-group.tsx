import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@renderer/lib/utils'
import { Button, type ButtonProps } from './button'
import { Input } from './input'
import { Textarea } from './textarea'

// AI Elements InputGroup：shadcn 原生输入组（Prompt Input 的输入区底座，灰底大圆角 + 聚焦描边）
function InputGroup({ className, ...props }: React.ComponentProps<'div'>): React.ReactElement {
  return (
    <div
      data-slot="input-group"
      role="group"
      className={cn(
        'group/input-group relative flex w-full min-w-0 flex-col rounded-2xl border border-input bg-transparent shadow-none transition-colors duration-200',
        className
      )}
      {...props}
    />
  )
}

const inputGroupAddonVariants = cva(
  'flex h-auto min-w-0 cursor-text select-none items-center gap-2 py-1.5 text-sm font-medium text-muted-foreground [&_svg]:pointer-events-none [&_svg:not([class*=size-])]:size-4',
  {
    variants: {
      align: {
        'inline-start': 'order-first pl-2',
        'inline-end': 'order-last pr-2',
        'block-start': 'order-first w-full flex-wrap justify-start px-2.5 pt-2',
        'block-end': 'order-last w-full justify-start px-2.5 pb-2',
      },
    },
    defaultVariants: {
      align: 'inline-start',
    },
  }
)

function InputGroupAddon({
  className,
  align = 'inline-start',
  ...props
}: React.ComponentProps<'div'> & VariantProps<typeof inputGroupAddonVariants>): React.ReactElement {
  return (
    <div
      role="group"
      data-slot="input-group-addon"
      data-align={align}
      className={cn(inputGroupAddonVariants({ align }), className)}
      onClick={(event) => {
        // 只处理输入组内部真实 DOM 的点击：Portal 里的输入框/按钮事件会沿 React 树冒泡到这里，不能被误当成点击空白处聚焦主输入框
        if (!event.currentTarget.contains(event.target as Node)) return
        if ((event.target as HTMLElement).closest('button')) return
        ;(
          event.currentTarget.parentElement?.querySelector('input, textarea') as HTMLElement | null
        )?.focus?.()
      }}
      {...props}
    />
  )
}

// 输入组内按钮：沿用文档尺寸（xs / sm / icon-xs / icon-sm），基础圆角 2xl
const inputGroupButtonVariants = cva('flex items-center gap-2 rounded-2xl text-sm shadow-none', {
  variants: {
    size: {
      xs: 'h-6 gap-1 rounded-xl px-1.5 [&_svg:not([class*=size-])]:size-3.5',
      sm: '',
      'icon-xs': 'h-6 w-6 rounded-xl p-0',
      'icon-sm': 'h-8 w-8 p-0',
    },
  },
  defaultVariants: {
    size: 'xs',
  },
})

function InputGroupButton({
  className,
  type = 'button',
  variant = 'ghost',
  size = 'xs',
  ...props
}: Omit<ButtonProps, 'size' | 'type'> &
  VariantProps<typeof inputGroupButtonVariants> & {
    type?: 'button' | 'submit' | 'reset'
  }): React.ReactElement {
  const sizeMap: Record<string, ButtonProps['size']> = {
    xs: 'xs',
    sm: 'sm',
    'icon-xs': 'xs',
    'icon-sm': 'icon-sm',
  }
  return (
    <Button
      type={type}
      variant={variant}
      size={sizeMap[size ?? 'xs']}
      className={cn(inputGroupButtonVariants({ size }), className)}
      {...props}
    />
  )
}

function InputGroupText({ className, ...props }: React.ComponentProps<'span'>): React.ReactElement {
  return (
    <span
      className={cn('flex items-center gap-2 text-sm text-muted-foreground', className)}
      {...props}
    />
  )
}

function InputGroupInput({
  className,
  ...props
}: React.ComponentProps<'input'>): React.ReactElement {
  return (
    <Input
      data-slot="input-group-control"
      className={cn(
        'flex-1 rounded-none border-0 bg-transparent shadow-none focus-visible:border-0 focus-visible:ring-0',
        className
      )}
      {...props}
    />
  )
}

const InputGroupTextarea = React.forwardRef<
  HTMLTextAreaElement,
  React.ComponentPropsWithoutRef<'textarea'>
>(({ className, ...props }, ref) => (
  <Textarea
    ref={ref}
    data-slot="input-group-control"
    className={cn(
      'flex-1 resize-none rounded-none border-0 bg-transparent py-2 shadow-none focus-visible:border-0 focus-visible:ring-0',
      className
    )}
    {...props}
  />
))
InputGroupTextarea.displayName = 'InputGroupTextarea'

export {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupText,
  InputGroupInput,
  InputGroupTextarea,
}
