import * as React from 'react'
import { ChevronRight } from 'lucide-react'
import { cn } from '@renderer/lib/utils'
import { ScrollArea } from './scroll-area'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from './collapsible'

// AI Elements Trace 基础件：步骤/思考/进度的统一展示行与可折叠详情
function Trace({ className, ...props }: React.ComponentProps<'div'>): React.ReactElement {
  return (
    <div
      data-slot="trace"
      className={cn('flex w-full min-w-0 flex-col gap-1', className)}
      {...props}
    />
  )
}

function TraceLine({
  className,
  status,
  ...props
}: React.ComponentProps<'span'> & {
  status?: 'running' | 'error' | 'pending'
}): React.ReactElement {
  return (
    <span
      data-slot="trace-line"
      data-status={status}
      className={cn(
        'flex w-fit max-w-full min-w-0 items-center gap-2 text-sm text-muted-foreground transition-colors data-[status=error]:text-destructive data-[status=pending]:opacity-60 data-[status=running]:[&_[data-slot=trace-title]]:animate-pulse',
        className
      )}
      {...props}
    />
  )
}

function TraceIcon({ className, ...props }: React.ComponentProps<'span'>): React.ReactElement {
  return (
    <span
      data-slot="trace-icon"
      aria-hidden="true"
      className={cn(
        'flex h-4 w-4 shrink-0 items-center justify-center [&_svg]:pointer-events-none [&_svg]:size-4',
        className
      )}
      {...props}
    />
  )
}

function TraceTitle({ className, ...props }: React.ComponentProps<'span'>): React.ReactElement {
  return <span data-slot="trace-title" className={cn('min-w-0 truncate', className)} {...props} />
}

function TraceDescription({
  className,
  ...props
}: React.ComponentProps<'span'>): React.ReactElement {
  return (
    <span
      data-slot="trace-description"
      className={cn('shrink-0 text-xs tabular-nums text-muted-foreground/70', className)}
      {...props}
    />
  )
}

function TraceCollapsible({
  className,
  ...props
}: React.ComponentProps<typeof Collapsible>): React.ReactElement {
  return (
    <Collapsible
      data-slot="trace-collapsible"
      className={cn('flex w-full min-w-0 flex-col', className)}
      {...props}
    />
  )
}

function TraceCollapsibleTrigger({
  className,
  children,
  ...props
}: React.ComponentProps<typeof CollapsibleTrigger>): React.ReactElement {
  return (
    <CollapsibleTrigger
      data-slot="trace-collapsible-trigger"
      className={cn(
        'group/trace-collapsible-trigger flex w-fit max-w-full min-w-0 cursor-pointer items-center gap-1 rounded-lg text-left text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/30 data-[state=open]:text-foreground',
        className
      )}
      {...props}
    >
      {children}
      <TraceIcon className="transition-transform group-data-[state=open]/trace-collapsible-trigger:rotate-90">
        <ChevronRight />
      </TraceIcon>
    </CollapsibleTrigger>
  )
}

function TraceCollapsibleContent({
  className,
  children,
  scrollable = true,
  viewportRef,
  ...props
}: React.ComponentProps<typeof CollapsibleContent> & {
  // 只有最外层思考过程需要限高滚动；内部子级折叠项直接铺开，避免嵌套滚动容器把滚轮卡在内部
  scrollable?: boolean
  // 滚动视口引用，供外层在流式输出时自动滚到底部
  viewportRef?: React.Ref<HTMLDivElement>
}): React.ReactElement {
  if (!scrollable) {
    return (
      <CollapsibleContent
        data-slot="trace-collapsible-content"
        className="min-w-0 overflow-hidden"
        {...props}
      >
        <div
          className={cn(
            'mb-1 ml-[3px] mt-2 min-w-0 border-l border-border py-0.5 pl-4 pr-4 text-xs leading-relaxed text-muted-foreground',
            className
          )}
        >
          {children}
        </div>
      </CollapsibleContent>
    )
  }
  return (
    <CollapsibleContent
      data-slot="trace-collapsible-content"
      className="min-w-0 overflow-hidden"
      {...props}
    >
      <ScrollArea
        data-slot="trace-collapsible-content-inner"
        className={cn('mb-1 ml-[3px] mt-2 max-h-[360px] min-w-0 border-l border-border', className)}
        viewportClassName="overscroll-contain break-words py-0.5 pl-4 pr-4 text-xs leading-relaxed text-muted-foreground"
        viewportRef={viewportRef}
      >
        {children}
      </ScrollArea>
    </CollapsibleContent>
  )
}

export {
  Trace,
  TraceLine,
  TraceIcon,
  TraceTitle,
  TraceDescription,
  TraceCollapsible,
  TraceCollapsibleTrigger,
  TraceCollapsibleContent,
}
