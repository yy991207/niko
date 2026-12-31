import { useCallback, useEffect, useRef, useState } from 'react'

interface HoverHandlers {
  onPointerEnter: () => void
  onPointerLeave: () => void
}

interface HoverMenu {
  open: boolean
  setOpen: (next: boolean) => void
  /** 触发器：指针进入立即展开，离开延时收起，给指针移入浮层留出时间 */
  triggerHandlers: HoverHandlers
  /** 浮层：指针进入取消收起计时，离开后再延时收起 */
  contentHandlers: HoverHandlers
}

/**
 * 悬停即展开、移开稍后收起的受控浮层状态。
 * 用于把点击型下拉/气泡改成「鼠标滑过自动打开子菜单」，同时保留点击与键盘操作。
 */
export function useHoverMenu(closeDelay = 180): HoverMenu {
  const [open, setOpen] = useState(false)
  const timerRef = useRef<number | null>(null)

  const clearTimer = useCallback((): void => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }, [])

  const hoverIn = useCallback((): void => {
    clearTimer()
    setOpen(true)
  }, [clearTimer])

  const hoverOut = useCallback((): void => {
    clearTimer()
    timerRef.current = window.setTimeout(() => setOpen(false), closeDelay)
  }, [clearTimer, closeDelay])

  useEffect(() => clearTimer, [clearTimer])

  return {
    open,
    setOpen,
    triggerHandlers: { onPointerEnter: hoverIn, onPointerLeave: hoverOut },
    contentHandlers: { onPointerEnter: hoverIn, onPointerLeave: hoverOut },
  }
}
