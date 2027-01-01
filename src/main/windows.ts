import { BrowserWindow } from 'electron'
import { join } from 'path'

// 窗口创建与生命周期管理：主窗口与独立会话窗口共用同一套外观参数
// 独立会话窗口通过 URL 参数（window=session&session=<id>）让渲染层固定展示指定会话

// macOS 毛玻璃侧栏：窗口透明并交给系统 vibrancy 做壁纸模糊，渲染层只铺半透明底色
const isMac = process.platform === 'darwin'

// 独立会话窗口集合：按 sessionId 去重，同一会话同一时间只保留一个独立窗口
const sessionWindows = new Map<string, BrowserWindow>()
let mainWindow: BrowserWindow | null = null

// 主窗口与会话窗口共用的窗口外观：隐藏系统标题栏，右上角保留窗口控制悬浮按钮
function baseWindowOptions(
  overrides: Electron.BrowserWindowConstructorOptions
): Electron.BrowserWindowConstructorOptions {
  return {
    title: 'niko',
    titleBarStyle: 'hidden',
    // 46px 避免窗口控制区盖住页面 header 底部 1px 分隔线；macOS 下透明，否则会盖住毛玻璃
    titleBarOverlay: {
      color: isMac ? '#00000000' : '#ffffff',
      symbolColor: '#444444',
      height: 46,
    },
    // 仅 macOS：交给系统 vibrancy 模糊桌面壁纸。
    // 这里不能再设 transparent: true，透明窗口会丢掉系统毛玻璃材质（表现为侧栏变实色），
    // 只保留全透明底色即可；材质用 under-window 而不是 sidebar，深色下才不会压成一块死黑。
    ...(isMac
      ? {
          backgroundColor: '#00000000',
          vibrancy: 'under-window' as const,
          // 窗口失焦时仍保持毛玻璃，避免切换应用时闪成实色
          visualEffectState: 'active' as const,
        }
      : {}),
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
    ...overrides,
  }
}

// 按环境加载渲染页面：开发走 dev server，生产走打包后的 index.html；query 仅传入时附加
function loadRenderer(win: BrowserWindow, query?: Record<string, string>): void {
  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (devUrl) {
    const url = query ? `${devUrl}?${new URLSearchParams(query).toString()}` : devUrl
    win.loadURL(url)
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'), query ? { query } : undefined)
  }
}

// 创建主窗口；主窗口关闭时一并关闭所有独立会话窗口（避免遗留孤立窗口）
export function createMainWindow(): BrowserWindow {
  const win = new BrowserWindow(baseWindowOptions({ width: 1280, height: 860, minWidth: 360, minHeight: 600 }))
  mainWindow = win
  loadRenderer(win)
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null
    closeSessionWindows()
  })
  return win
}

// 把会话开成独立窗口：该会话已有独立窗口时恢复并聚焦原窗口，不再新建
export function createSessionWindow(sessionId: string): { success: boolean; existing: boolean } {
  const existing = sessionWindows.get(sessionId)
  if (existing && !existing.isDestroyed()) {
    if (existing.isMinimized()) existing.restore()
    existing.show()
    existing.focus()
    return { success: true, existing: true }
  }
  const win = new BrowserWindow(baseWindowOptions({ width: 1024, height: 760, minWidth: 360, minHeight: 560 }))
  sessionWindows.set(sessionId, win)
  loadRenderer(win, { window: 'session', session: sessionId })
  win.on('closed', () => {
    // 仅当映射仍指向本窗口时才清理，避免旧窗口关闭误删新窗口记录
    if (sessionWindows.get(sessionId) === win) sessionWindows.delete(sessionId)
  })
  return { success: true, existing: false }
}

// 聚焦指定会话的独立窗口：存在存活窗口则恢复并聚焦，返回 found 表示是否找到
export function focusSessionWindow(sessionId: string): { success: boolean; found: boolean } {
  const win = sessionWindows.get(sessionId)
  if (!win || win.isDestroyed()) {
    if (win) sessionWindows.delete(sessionId)
    return { success: true, found: false }
  }
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
  return { success: true, found: true }
}

// 关闭全部独立会话窗口（主窗口关闭或登出时调用）
export function closeSessionWindows(): void {
  // 先复制一份：关闭窗口会触发 closed 事件并删除映射元素
  for (const win of [...sessionWindows.values()]) {
    if (!win.isDestroyed()) win.close()
  }
  sessionWindows.clear()
}

// 聚焦主窗口（第二次启动应用时激活已有窗口）
export function focusMainWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.focus()
}
