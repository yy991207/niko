import type { ReactElement, ReactNode } from 'react'
import { cn } from '../../lib/utils'

interface SectionProps {
  title: ReactNode
  /** 分组标题下的说明文字 */
  description?: ReactNode
  /** 分组标题右侧的操作区（如导入按钮） */
  action?: ReactNode
  children: ReactNode
  className?: string
}

// 设置页内容分组：分组小标题 + 细分隔线，对应参考图的分组排版
export function SettingsSection({ title, description, action, children, className }: SectionProps): ReactElement {
  return (
    <section className={cn('mb-9 last:mb-0', className)}>
      <div className="flex items-start justify-between gap-3 pb-3">
        <div className="min-w-0">
          <h3 className="text-[13px] font-medium text-foreground">{title}</h3>
          {description ? (
            <p className="mt-1 text-[12px] leading-5 text-muted-foreground">{description}</p>
          ) : null}
        </div>
        {action}
      </div>
      <div className="divide-y divide-border/70 border-t border-border/70">{children}</div>
    </section>
  )
}

interface RowProps {
  title: ReactNode
  description?: ReactNode
  /** 行右侧控件（开关、下拉、按钮组等） */
  control?: ReactNode
  /** 标题下方的内容（文本域、文件编辑区等） */
  children?: ReactNode
  className?: string
}

// 单条设置项：上行左侧标题 + 说明、右侧控件，下方可放整行内容；行间由父级 divide-y 画分隔线
export function SettingsRow({ title, description, control, children, className }: RowProps): ReactElement {
  return (
    <div className={cn('py-4', className)}>
      <div className="flex items-start justify-between gap-6">
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-medium leading-5 text-foreground">{title}</div>
          {description ? (
            <div className="mt-0.5 text-[12px] leading-5 text-muted-foreground">{description}</div>
          ) : null}
        </div>
        {control ? (
          <div className="flex shrink-0 items-center gap-2 self-center">{control}</div>
        ) : null}
      </div>
      {children}
    </div>
  )
}

interface FeedbackProps {
  msg: { ok: boolean; text: string } | null
}

// 行内反馈提示：保存失败 / 操作结果统一用同一种小字样式
export function SettingsFeedback({ msg }: FeedbackProps): ReactElement | null {
  if (!msg) return null
  return (
    <p className={cn('text-[12px]', msg.ok ? 'text-success' : 'text-destructive')}>{msg.text}</p>
  )
}

// 操作结果圆点：成功绿色、失败红色，具体说明放在悬停 title 与无障碍标签里
export function StatusDot({ ok, titleText }: { ok: boolean; titleText: string }): ReactElement {
  return (
    <span
      role="status"
      aria-label={titleText}
      title={titleText}
      className={cn(
        'inline-block h-2 w-2 shrink-0 rounded-full',
        ok ? 'bg-success' : 'bg-destructive'
      )}
    />
  )
}

// 操作成功的轻量反馈：绿色圆点（由调用方 3 秒后自动清除），失败仍用文字说明原因
export function SuccessDot(): ReactElement {
  return (
    <span
      role="status"
      aria-label="操作成功"
      className="inline-block h-2 w-2 shrink-0 rounded-full bg-success"
    />
  )
}
