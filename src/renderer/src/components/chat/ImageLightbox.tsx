import { useEffect, useState, type ReactElement } from 'react'
import { ZoomIn, ZoomOut } from 'lucide-react'
import { Button } from '../ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../ui/dialog'
import { cn } from '@renderer/lib/utils'

interface Props {
  src: string
  title?: string
  open: boolean
  onOpenChange: (open: boolean) => void
}

const MIN_SCALE = 0.5
const MAX_SCALE = 4
const SCALE_STEP = 0.25

// 图片大图查看器：点击输入区缩略图或已发送图片附件后弹出，支持滚轮/按钮缩放、点击空白关闭
export default function ImageLightbox({ src, title, open, onOpenChange }: Props): ReactElement {
  const [scale, setScale] = useState(1)

  useEffect(() => {
    if (open) setScale(1)
  }, [open, src])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') return // 由 Dialog 自身处理 Esc 关闭
      if (event.key === '+' || event.key === '=') {
        event.preventDefault()
        setScale((prev) => Math.min(MAX_SCALE, prev + SCALE_STEP))
      } else if (event.key === '-') {
        event.preventDefault()
        setScale((prev) => Math.max(MIN_SCALE, prev - SCALE_STEP))
      } else if (event.key === '0') {
        event.preventDefault()
        setScale(1)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open])

  const handleWheel = (event: React.WheelEvent<HTMLDivElement>): void => {
    if (!event.ctrlKey && !event.metaKey) return
    event.preventDefault()
    setScale((prev) =>
      Math.min(MAX_SCALE, Math.max(MIN_SCALE, prev + (event.deltaY < 0 ? SCALE_STEP : -SCALE_STEP)))
    )
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={cn(
          'flex h-[calc(100vh-64px)] max-h-[900px] w-[calc(100vw-64px)] max-w-[1200px] flex-col gap-0 overflow-hidden p-0',
          '[&>button]:z-20'
        )}
      >
        <DialogTitle className="sr-only">{title || '查看图片'}</DialogTitle>
        <DialogDescription className="sr-only">
          可滚动鼠标滚轮或点击按钮缩放图片，按 Esc 关闭
        </DialogDescription>
        <div className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-border pl-4 pr-14">
          <span className="min-w-0 truncate text-[13px] font-medium text-foreground">
            {title || '查看图片'}
          </span>
          <div className="flex shrink-0 items-center gap-1">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="缩小"
              title="缩小"
              disabled={scale <= MIN_SCALE}
              onClick={() => setScale((prev) => Math.max(MIN_SCALE, prev - SCALE_STEP))}
            >
              <ZoomOut />
            </Button>
            <span className="min-w-[48px] text-center text-xs tabular-nums text-muted-foreground">
              {Math.round(scale * 100)}%
            </span>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="放大"
              title="放大"
              disabled={scale >= MAX_SCALE}
              onClick={() => setScale((prev) => Math.min(MAX_SCALE, prev + SCALE_STEP))}
            >
              <ZoomIn />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              aria-label="恢复原始大小"
              title="恢复原始大小"
              onClick={() => setScale(1)}
            >
              1:1
            </Button>
          </div>
        </div>
        <div
          className="flex min-h-0 flex-1 items-center justify-center overflow-auto bg-[#f7f7f7] p-6"
          onWheel={handleWheel}
          onClick={(event) => {
            if (event.target === event.currentTarget) onOpenChange(false)
          }}
        >
          <img
            src={src}
            alt={title || '查看图片'}
            draggable={false}
            className="max-h-full max-w-full select-none object-contain"
            style={{ zoom: scale }}
          />
        </div>
      </DialogContent>
    </Dialog>
  )
}
