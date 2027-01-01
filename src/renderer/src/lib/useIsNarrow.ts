import { useEffect, useState } from 'react'

// 窄窗 H5 断点：窗口宽度小于 768px 时切换单列布局与抽屉侧栏
export const NARROW_MEDIA_QUERY = '(max-width: 767px)'

function readNarrow(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia(NARROW_MEDIA_QUERY).matches
}

// 共享窄屏检测：跟随媒体查询变化实时更新，初始值在首帧即为真实值
export function useIsNarrow(): boolean {
  const [isNarrow, setIsNarrow] = useState<boolean>(readNarrow)

  useEffect(() => {
    const mediaQuery = window.matchMedia(NARROW_MEDIA_QUERY)
    const onChange = (event: MediaQueryListEvent): void => setIsNarrow(event.matches)
    setIsNarrow(mediaQuery.matches)
    mediaQuery.addEventListener('change', onChange)
    return () => mediaQuery.removeEventListener('change', onChange)
  }, [])

  return isNarrow
}
