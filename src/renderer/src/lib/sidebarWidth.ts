// 左侧边栏宽度：主窗口与会话窗口、设置页共用同一持久化值与默认宽度，保证前后打开与页面切换时宽度一致
export const SIDEBAR_MIN_WIDTH = 200
export const SIDEBAR_MAX_WIDTH = 420
export const SIDEBAR_DEFAULT_WIDTH = 232
const SIDEBAR_WIDTH_KEY = 'app.sidebarWidth'

export function readSidebarWidth(): number {
  try {
    const saved = Number(localStorage.getItem(SIDEBAR_WIDTH_KEY))
    if (
      Number.isFinite(saved) &&
      saved >= SIDEBAR_MIN_WIDTH &&
      saved <= SIDEBAR_MAX_WIDTH
    ) {
      return saved
    }
  } catch {
    // 读取失败按默认宽度处理
  }
  return SIDEBAR_DEFAULT_WIDTH
}

export function saveSidebarWidth(width: number): void {
  try {
    localStorage.setItem(SIDEBAR_WIDTH_KEY, String(width))
  } catch {
    // 忽略持久化失败
  }
}
