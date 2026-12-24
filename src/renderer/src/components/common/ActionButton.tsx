import type { ReactElement, ReactNode } from 'react'
import { Button } from '../ui/button'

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

// 通用操作按钮：映射到 shadcn Button，图标按位置放在文字前后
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
  const buttonSize =
    size === 'icon' ? 'icon' : size === 'iconSm' ? 'icon-sm' : size === 'sm' ? 'sm' : 'default'
  const iconOnly = size === 'icon' || size === 'iconSm' || (!children && Boolean(icon))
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
      {iconOnly ? undefined : children}
      {icon && iconPosition === 'end' && icon}
    </Button>
  )
}
