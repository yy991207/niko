// 全应用统一的滚动条显隐控制：默认隐藏滚动条滑块，任意容器发生滚动时给它打上 data-scrolling，
// 停止滚动约 0.9 秒后移除。样式在 index.css 里按 [data-scrolling='true'] 显示滑块，全应用只此一套。
const HIDE_DELAY = 900

const timers = new WeakMap<Element, number>()

export function installAutoHideScrollbar(): () => void {
  const onScroll = (event: Event): void => {
    const target = event.target
    if (!(target instanceof HTMLElement)) return
    if (target.getAttribute('data-scrolling') !== 'true') {
      target.setAttribute('data-scrolling', 'true')
    }
    const prev = timers.get(target)
    if (prev) window.clearTimeout(prev)
    timers.set(
      target,
      window.setTimeout(() => {
        target.removeAttribute('data-scrolling')
        timers.delete(target)
      }, HIDE_DELAY)
    )
  }
  // scroll 事件不冒泡，用捕获阶段统一监听所有滚动容器
  document.addEventListener('scroll', onScroll, true)
  return () => document.removeEventListener('scroll', onScroll, true)
}
