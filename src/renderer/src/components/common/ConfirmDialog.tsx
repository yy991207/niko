import type { ReactElement } from 'react'
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogTitle,
} from '../liquid-glass/glass-dialog'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: string
  confirmText?: string
  cancelText?: string
  destructive?: boolean
  onConfirm: () => void | Promise<void>
}

// 应用内确认弹窗：使用 Liquid Glass 的 Apple 风格警告面板
// 删除是本轮用户主动选择的动作，按组件规范确认键使用主操作样式（solid）
export default function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmText = '确定',
  cancelText = '取消',
  onConfirm,
}: Props): ReactElement {
  return (
    <GlassDialog alert open={open} onOpenChange={onOpenChange}>
      <GlassDialogContent className="overflow-hidden">
        <GlassDialogTitle>{title}</GlassDialogTitle>
        {description && <GlassDialogDescription>{description}</GlassDialogDescription>}
        <GlassDialogFooter>
          <GlassDialogClose>{cancelText}</GlassDialogClose>
          <GlassDialogClose
            variant="solid"
            className="!bg-primary text-primary-foreground hover:!brightness-95"
            onClick={() => {
              void onConfirm()
            }}
          >
            {confirmText}
          </GlassDialogClose>
        </GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
  )
}
