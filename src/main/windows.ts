import { BrowserWindow } from 'electron'
import { join } from 'path'

// 窗口创建与生命周期管理：主窗口与独立会话窗口共用同一套外观参数
// 独立会话窗口通过 URL 参数（window=session&session=<id>）让渲染层固定展示指定会话

// macOS 毛玻璃侧栏：窗口透明并交给系统 vibrancy 做壁纸模糊，渲染层只铺半透明底色
const isMac = process.platform === 'darwin'

// 会话 id -> 独立会话窗口：同一会话只保留一个窗口，重复打开时聚焦已有窗口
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
  const win = new BrowserWindow(baseWindowOptions({ width: 1280, height: 860, minWidth: 1024, minHeight: 720 }))
  mainWindow = win
  loadRenderer(win)
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null
    closeSessionWindows()
  })
  return win
}

// 把会话开成独立窗口：同一会话已开窗口时聚焦已有窗口，不重复创建
export function createSessionWindow(sessionId: string): { success: boolean } {
  const existing = sessionWindows.get(sessionId)
  if (existing && !existing.isDestroyed()) {
    if (existing.isMinimized()) existing.restore()
    existing.show()
    existing.focus()
    return { success: true }
  }
  const win = new BrowserWindow(baseWindowOptions({ width: 1024, height: 760, minWidth: 720, minHeight: 560 }))
  sessionWindows.set(sessionId, win)
  loadRenderer(win, { window: 'session', session: sessionId })
  win.on('closed', () => {
    if (sessionWindows.get(sessionId) === win) sessionWindows.delete(sessionId)
  })
  return { success: true }
}

// 关闭全部独立会话窗口（主窗口关闭或登出时调用）
export function closeSessionWindows(): void {
  for (const win of sessionWindows.values()) {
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
