import { useEffect, useState, type ReactElement, type RefObject } from 'react'

interface Props {
  containerRef: RefObject<HTMLElement | null>
  onAsk: (text: string) => void
}

interface PopoverState {
  text: string
  x: number
  y: number
}

// 划词追问气泡：在课程内容区选中文字后浮出“没看懂这步”按钮
export default function SelectionPopover({ containerRef, onAsk }: Props): ReactElement | null {
  const [popover, setPopover] = useState<PopoverState | null>(null)

  useEffect(() => {
    const handleMouseUp = (): void => {
      const container = containerRef.current
      if (!container) return
      window.setTimeout(() => {
        const selection = window.getSelection()
        if (!selection || selection.rangeCount === 0) {
          setPopover(null)
          return
        }
        const text = selection.toString().trim()
        if (!text) {
          setPopover(null)
          return
        }
        const range = selection.getRangeAt(0)
        const anchorNode = selection.anchorNode
        if (!anchorNode || !container.contains(anchorNode)) {
          setPopover(null)
          return
        }
        const rect = range.getBoundingClientRect()
        if (rect.width === 0 && rect.height === 0) {
          setPopover(null)
          return
        }
        setPopover({
          text,
          x: rect.left + rect.width / 2,
          y: rect.top,
        })
      }, 0)
    }

    const handleMouseDown = (event: MouseEvent): void => {
      const target = event.target as HTMLElement | null
      if (target && target.closest('[data-selection-popover]')) return
      setPopover(null)
    }

    document.addEventListener('mouseup', handleMouseUp)
    document.addEventListener('mousedown', handleMouseDown)
    return () => {
      document.removeEventListener('mouseup', handleMouseUp)
      document.removeEventListener('mousedown', handleMouseDown)
    }
  }, [containerRef])

  if (!popover) return null

  return (
    <button
      type="button"
      data-selection-popover
      style={{ position: 'fixed', left: popover.x, top: popover.y }}
      className="z-50 -translate-x-1/2 -translate-y-full rounded-lg border border-border bg-white px-3 py-1.5 text-[12px] text-foreground shadow-[0_4px_16px_rgba(0,0,0,0.1)] hover:bg-[#f7f7f7]"
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => {
        const text = popover.text
        setPopover(null)
        window.getSelection()?.removeAllRanges()
        onAsk(text)
      }}
    >
      没看懂这步
    </button>
  )
}
