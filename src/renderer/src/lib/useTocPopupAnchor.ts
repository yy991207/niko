import { useLayoutEffect, useRef, useState } from 'react'

// 悬浮目录弹窗定位：鼠标进入/移动到某个刻度时记录最近刻度的位置与对应条目，
// 展开后的面板以该位置为中心并限制在滚动容器可视范围内，同时把列表滚动到对应条目附近
export function useTocPopupAnchor(expanded: boolean, itemCount: number): {
  navRef: React.RefObject<HTMLElement | null>
  popupRef: React.RefObject<HTMLDivElement | null>
  top: number | null
  capturePointer: (clientY: number) => void
} {
  const navRef = useRef<HTMLElement | null>(null)
  const popupRef = useRef<HTMLDivElement | null>(null)
  // 展开前的指针纵向位置（相对定位父容器顶部）
  const anchorYRef = useRef<number | null>(null)
  // 展开前距离指针最近的刻度条目 id，用于把列表滚动到对应条目附近
  const anchorIdRef = useRef<string | null>(null)
  const [top, setTop] = useState<number | null>(null)

  const capturePointer = (clientY: number): void => {
    // 展开后列表自身跟随鼠标会晃动，只记录展开前的悬停位置
    if (expanded) return
    const nav = navRef.current
    if (!nav) return
    const parent = nav.offsetParent as HTMLElement | null
    if (parent) {
      anchorYRef.current = clientY - parent.getBoundingClientRect().top
    }
    // 光标可能落在两根刻度之间：取纵向距离最近的刻度作为大概锚点
    const ticks = Array.from(nav.querySelectorAll<HTMLElement>('[data-toc-id]'))
    let nearestId: string | null = null
    let nearestDist = Infinity
    for (const tick of ticks) {
      const rect = tick.getBoundingClientRect()
      const dist = Math.abs(rect.top + rect.height / 2 - clientY)
      if (dist < nearestDist) {
        nearestDist = dist
        nearestId = tick.dataset.tocId ?? null
      }
    }
    if (nearestId) anchorIdRef.current = nearestId
  }

  useLayoutEffect(() => {
    if (!expanded) {
      setTop(null)
      return
    }
    const parent = navRef.current?.offsetParent as HTMLElement | null
    const popup = popupRef.current
    if (!parent || !popup) return
    const parentHeight = parent.clientHeight
    const popupHeight = popup.offsetHeight
    const margin = 12
    const anchor = anchorYRef.current ?? parentHeight / 2
    const maxTop = Math.max(margin, parentHeight - popupHeight - margin)
    const nextTop = Math.min(Math.max(margin, anchor - popupHeight / 2), maxTop)
    setTop(nextTop)
    // 把滚动列表滚到刚才选中的条目附近，让滚动条位置与选中刻度大致对应
    const anchorId = anchorIdRef.current
    if (!anchorId) return
    const viewport = popup.querySelector<HTMLElement>(
      '[data-slot="scroll-area-viewport"]',
    )
    if (!viewport) return
    const target = Array.from(
      viewport.querySelectorAll<HTMLElement>('[data-toc-id]'),
    ).find((el) => el.dataset.tocId === anchorId)
    if (!target) return
    const viewportRect = viewport.getBoundingClientRect()
    const targetRect = target.getBoundingClientRect()
    const targetCenter =
      targetRect.top - viewportRect.top + viewport.scrollTop + targetRect.height / 2
    const nextScroll = Math.max(
      0,
      Math.min(
        viewport.scrollHeight - viewport.clientHeight,
        targetCenter - viewport.clientHeight / 2,
      ),
    )
    viewport.scrollTop = nextScroll
  }, [expanded, itemCount])

  return { navRef, popupRef, top, capturePointer }
}
