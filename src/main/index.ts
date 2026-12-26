import { app, BrowserWindow } from 'electron'
import { join } from 'path'
import { initDatabase, closeDatabase } from './database'
import { ensureDefaultAccount } from './services/auth'
import { registerIpcHandlers } from './ipc'
import { initLogger, logger } from './logger'
import { startAgentWsServer, stopAgentWsServer } from './agent/wsServer'
import { ensureDefaultModels } from './services/models'
import { disposeAllChatSessions } from './agent/chatSession'

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 1024,
    minHeight: 720,
    title: 'AI 同步教辅伴学',
    // 隐藏系统标题栏，页面直接铺满窗口；右上角保留最小化/最大化/关闭悬浮按钮
    titleBarStyle: 'hidden',
    // 46px 避免窗口控制区盖住页面 header 底部 1px 分隔线
    titleBarOverlay: { color: '#ffffff', symbolColor: '#444444', height: 46 },
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  })

  // TEMP-DEBUG: 把渲染进程控制台输出转发到主进程日志，便于排查实时思考过程不刷新
  win.webContents.on('console-message', (...args: unknown[]) => {
    const first = args[0] as { message?: string; level?: string } | undefined
    const message = typeof first?.message === 'string' ? first.message : String(args[2] ?? '')
    logger.info('RENDERER', message)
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
    // 首次启动创建默认账号 root / 123456，并把历史数据回填给 root
    ensureDefaultAccount()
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
