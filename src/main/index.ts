import { app, BrowserWindow } from 'electron'
import { join } from 'path'
import { initDatabase, closeDatabase } from './database'
import { ensureDefaultAccount } from './services/auth'
import { registerIpcHandlers } from './ipc'
import { initLogger, logger } from './logger'
import { startAgentWsServer, stopAgentWsServer } from './agent/wsServer'
import { ensureDefaultModels } from './services/models'
import { ensureBuiltinSkills } from './services/builtinSkills'
import { migrateLegacyMcpOwners } from './services/mcp'
import { disposeAllChatSessions } from './agent/chatSession'

// macOS 毛玻璃侧栏：窗口透明并交给系统 vibrancy 做壁纸模糊，渲染层侧栏只铺半透明底色
const isMac = process.platform === 'darwin'

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 1024,
    minHeight: 720,
    title: 'niko',
    // 隐藏系统标题栏，页面直接铺满窗口；右上角保留最小化/最大化/关闭悬浮按钮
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
  })

  if (process.env['ELECTRON_RENDERER_URL']) {
    win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

process.on('uncaughtException', (err) => {
  logger.error('Process', '未捕获异常', err)
})
process.on('unhandledRejection', (reason) => {
  logger.error('Process', '未处理的 Promise 拒绝', reason)
})

// 单实例锁：多个实例同时运行会争抢同一用户数据目录（缓存拒绝访问）和 Agent WS 端口（EADDRINUSE）
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    const win = BrowserWindow.getAllWindows()[0]
    if (win) {
      if (win.isMinimized()) win.restore()
      win.focus()
    }
  })

  // 开发模式开放远程调试端口，便于自动化验证界面
  if (!app.isPackaged) {
    app.commandLine.appendSwitch('remote-debugging-port', '9222')
  }

  app.whenReady().then(() => {
    initLogger()
    initDatabase()
    // 旧版单条大模型配置迁移为 models 表记录，并确保有当前模型
    ensureDefaultModels()
    // 首次启动创建默认账号 niko / 123456，并把历史数据回填给 niko
    ensureDefaultAccount()
    // 为所有账户补齐系统内置技能（skill-installer / mcp-installer）
    ensureBuiltinSkills()
    // 旧版未归属账户的 MCP 配置归给最早创建的账户
    migrateLegacyMcpOwners()
    registerIpcHandlers()
    // Agent 服务与页面通过本地 WebSocket 通信（模型调用、流式输出、打断）
    startAgentWsServer()
    createWindow()

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createWindow()
      }
    })
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit()
    }
  })

  app.on('before-quit', () => {
    stopAgentWsServer()
    disposeAllChatSessions()
    closeDatabase()
  })
}
