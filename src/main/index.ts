import { app, BrowserWindow } from 'electron'
import { initDatabase, closeDatabase } from './database'
import { ensureDefaultAccount } from './services/auth'
import { registerIpcHandlers } from './ipc'
import { initLogger, logger } from './logger'
import { startAgentWsServer, stopAgentWsServer } from './agent/wsServer'
import { ensureDefaultModels } from './services/models'
import { ensureBuiltinSkills } from './services/builtinSkills'
import { migrateLegacyMcpOwners } from './services/mcp'
import { disposeAllChatSessions } from './agent/chatSession'
import { createMainWindow, focusMainWindow } from './windows'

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
    focusMainWindow()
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
    createMainWindow()

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createMainWindow()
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
