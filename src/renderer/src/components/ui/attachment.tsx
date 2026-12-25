import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@renderer/lib/utils'
import { ScrollArea } from './scroll-area'
import { Button } from './button'

// AI Elements Attachment：输入区内展示待发送附件的标签块
const attachmentVariants = cva(
  'group/attachment relative flex w-fit max-w-full min-w-0 shrink-0 flex-wrap items-center rounded-2xl border bg-card text-card-foreground transition-colors data-[state=error]:border-destructive/30 data-[state=idle]:border-dashed',
  {
    variants: {
      size: {
        default: 'gap-2 px-2.5 py-2 text-sm',
        sm: 'gap-2 px-2 py-1.5 text-xs',
        xs: 'gap-1.5 rounded-xl px-1.5 py-1 text-xs',
      },
    },
    defaultVariants: {
      size: 'default',
    },
  }
)

function Attachment({
  className,
  state = 'done',
  size = 'default',
  ...props
}: React.ComponentProps<'div'> &
  VariantProps<typeof attachmentVariants> & {
    state?: 'idle' | 'uploading' | 'processing' | 'error' | 'done'
  }): React.ReactElement {
  return (
    <div
      data-slot="attachment"
      data-state={state}
      data-size={size}
      className={cn(attachmentVariants({ size }), className)}
      {...props}
    />
  )
}

const attachmentMediaVariants = cva(
  'relative flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-md bg-muted text-foreground data-[state=error]:bg-destructive/10 data-[state=error]:text-destructive [&_svg]:pointer-events-none [&_svg]:size-4',
  {
    variants: {
      variant: {
        icon: '',
        image: '',
      },
    },
    defaultVariants: { variant: 'icon' },
  }
)

function AttachmentMedia({
  className,
  variant = 'icon',
  ...props
}: React.ComponentProps<'div'> & VariantProps<typeof attachmentMediaVariants>): React.ReactElement {
  return (
    <div
      data-slot="attachment-media"
      data-variant={variant}
      className={cn(attachmentMediaVariants({ variant }), className)}
      {...props}
    />
  )
}

function AttachmentContent({ className, ...props }: React.ComponentProps<'div'>): React.ReactElement {
  return (
    <div
      data-slot="attachment-content"
      className={cn('max-w-full min-w-0 flex-1 leading-tight', className)}
      {...props}
    />
  )
}

function AttachmentTitle({ className, ...props }: React.ComponentProps<'span'>): React.ReactElement {
  return (
    <span
      data-slot="attachment-title"
      className={cn('block max-w-full min-w-0 truncate font-medium', className)}
      {...props}
    />
  )
}

function AttachmentDescription({
  className,
  ...props
}: React.ComponentProps<'span'>): React.ReactElement {
  return (
    <span
      data-slot="attachment-description"
      className={cn('mt-0.5 block min-w-0 max-w-full truncate text-xs text-muted-foreground', className)}
      {...props}
    />
  )
}

function AttachmentActions({ className, ...props }: React.ComponentProps<'div'>): React.ReactElement {
  return (
    <div
      data-slot="attachment-actions"
      className={cn('relative z-20 flex shrink-0 items-center gap-1', className)}
      {...props}
    />
  )
}

function AttachmentAction({
  className,
  variant,
  ...props
}: React.ComponentProps<typeof Button>): React.ReactElement {
  return (
    <Button
      data-slot="attachment-action"
      variant={variant ?? 'ghost'}
      size="icon-sm"
      className={cn('h-6 w-6 rounded-md p-0 [&_svg]:size-3.5', className)}
      {...props}
    />
  )
}

function AttachmentGroup({ className, dir: _dir, ...props }: React.ComponentProps<'div'>): React.ReactElement {
  return (
    <ScrollArea
      data-slot="attachment-group"
      horizontal
      className={cn('min-w-0', className)}
      viewportClassName="flex snap-x gap-2 py-1"
      {...props}
    />
  )
}

export {
  Attachment,
  AttachmentGroup,
  AttachmentMedia,
  AttachmentContent,
  AttachmentTitle,
  AttachmentDescription,
  AttachmentActions,
  AttachmentAction,
}
