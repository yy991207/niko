import type { ReactElement, ReactNode } from 'react'
import { useEduMode } from '../../stores/useEduMode'
import { SKIN_ACCENT_CLASS } from '../../lib/skins'
import { Button } from '../ui/button'
import { GlassButton } from '../liquid-glass/glass-button'
import { cn } from '@renderer/lib/utils'

type ActionVariant = 'default' | 'outline' | 'ghost' | 'soft' | 'secondary' | 'destructive'
type ActionSize = 'sm' | 'md' | 'icon' | 'iconSm'

interface Props {
  variant?: ActionVariant
  size?: ActionSize
  icon?: ReactNode
  iconPosition?: 'start' | 'end'
  className?: string
  children?: ReactNode
  type?: 'button' | 'submit'
  disabled?: boolean
  title?: string
  tabIndex?: number
  'aria-label'?: string
  onClick?: () => void | Promise<void>
}

// 通用操作按钮：Apple 风格下统一使用 Liquid Glass 的 GlassButton，其余皮肤维持项目原有按钮样式
export default function ActionButton({
  variant = 'default',
  size = 'md',
  icon,
  iconPosition = 'start',
  className,
  children,
  type = 'button',
  disabled,
  title,
  tabIndex,
  'aria-label': ariaLabel,
  onClick,
}: Props): ReactElement {
  const eduMode = useEduMode((s) => s.mode)

  if (eduMode === 'apple') {
    const glassSize = size === 'sm' || size === 'icon' || size === 'iconSm' ? 'sm' : 'md'
    const iconOnly = size === 'icon' || size === 'iconSm' || (!children && Boolean(icon))
    const colorClass =
      variant === 'default'
        ? SKIN_ACCENT_CLASS.apple
        : variant === 'destructive'
          ? 'bg-[#1d1d1f] text-white'
          : variant === 'ghost'
            ? 'text-muted-foreground'
            : 'text-foreground'
    return (
      <GlassButton
        size={glassSize}
        material={variant === 'default' || variant === 'destructive' ? 'tinted' : 'clear'}
        icon={icon}
        iconPosition={iconPosition}
        type={type}
        disabled={disabled}
        title={title}
        tabIndex={tabIndex}
        aria-label={ariaLabel}
        onClick={onClick}
        className={cn(
          colorClass,
          iconOnly && '!w-8 !px-0',
          size === 'iconSm' && '!h-8',
          className
        )}
      >
        {iconOnly ? undefined : children}
      </GlassButton>
    )
  }

  const buttonSize =
    size === 'icon' ? 'icon' : size === 'iconSm' ? 'icon-sm' : size === 'sm' ? 'sm' : 'default'
  return (
    <Button
      variant={variant}
      size={buttonSize}
      className={className}
      type={type}
      disabled={disabled}
      title={title}
      tabIndex={tabIndex}
      aria-label={ariaLabel}
      onClick={onClick}
    >
      {icon && iconPosition === 'start' && icon}
      {children}
      {icon && iconPosition === 'end' && icon}
    </Button>
  )
}
