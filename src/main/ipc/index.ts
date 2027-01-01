import { BrowserWindow, dialog, ipcMain, nativeTheme, shell, type IpcMainInvokeEvent } from 'electron'
import { IpcInvoke, IpcSchemas, type AuthState } from '@shared/schemas/ipc'
import {
  getAgentSettings,
  getEnabledPlugins,
  getEnabledTools,
  getSettingsDTO,
  saveAgentSettings,
  saveEnabledPlugins,
  saveEnabledTools,
  saveSettings,
  setSessionModelIsolated,
} from '../services/settings'
import {
  deleteModel,
  listModels,
  saveModel,
  selectModel,
  setSessionThinkingLevel,
} from '../services/models'
import { BUILTIN_TOOLS, PLUGIN_DEFINITIONS } from '@shared/schemas/settings.schema'
import { fetchAvailableModels, testConnection } from '../services/llm'
import { synthesizeSpeech, testTts } from '../services/speech'
import {
  assertSessionOwned,
  createBranchSession,
  deleteArtifact,
  deleteArtifacts,
  deleteSession,
  deleteSessions,
  getArtifact,
  getArtifactByPath,
  getChatImage,
  getSession,
  listArtifacts,
  listSessionMessages,
  listSessions,
  renameArtifact,
  listArtifactFolders,
  createArtifactFolder,
  renameArtifactFolder,
  deleteArtifactFolder,
  moveArtifactToFolder,
  renameChatSession,
  setSessionPinned,
  setArtifactPinned,
  markSessionRead,
} from '../services/library'
import {
  createWorkspace,
  deleteWorkspace,
  listWorkspaces,
  setSessionWorkspace,
} from '../services/workspaces'
import {
  createAccount,
  deleteAccount,
  getCurrentAccount,
  getWsToken,
  listAccounts,
  login,
  logout,
  requireAccountId,
} from '../services/auth'
import { disconnectAllClients } from '../agent/wsServer'
import { getSessionTokenUsage } from '../services/sessionUsage'
import { exportSessionRecord } from '../services/sessionExport'
import {
  deleteMcpServer,
  importMcpServers,
  listMcpServers,
  saveMcpServer,
  testMcpServer,
} from '../services/mcp'
import {
  deleteSkill,
  getSkillFiles,
  importSkillZip,
  listSkills,
  saveSkillFile,
  setSkillEnabled,
} from '../services/skills'
import { logger } from '../logger'
import { listOpenWays, openFileWithApp } from '../services/localOpenWays'
import { createSessionWindow, focusSessionWindow } from '../windows'
import { isChatSessionBusy, saveBranchPiContext } from '../agent/chatSession'
import { existsSync } from 'node:fs'

function authState(): AuthState {
  return { account: getCurrentAccount(), ws_token: getWsToken() }
}

// 统一包装 IPC 处理器：默认要求已登录（publicRoute 为 true 的通道除外），出错时记录日志再抛给渲染进程
function handle(
  channel: string,
  handler: (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown,
  options: { publicRoute?: boolean } = {}
): void {
  ipcMain.handle(channel, async (event, ...args) => {
    try {
      if (!options.publicRoute) {
        requireAccountId()
      }
      return await handler(event, ...args)
    } catch (err) {
      logger.error('IPC', `${channel} 执行失败`, err)
      throw err
    }
  })
}

export function registerIpcHandlers(): void {
  // 渲染进程错误日志转发
  ipcMain.on('log:client-error', (_event, payload: { message?: string; source?: string }) => {
    logger.error('Renderer', payload?.message ?? '未知错误', payload?.source)
  })

  // ========== 应用外观 ==========
  // 渲染层切换肤色时同步原生外观：macOS vibrancy 材质深浅跟随应用外观，
  // 不设的话系统浅色外观会让深色主题侧栏透出一层白色，文字看不清
  handle(
    IpcInvoke.nativeThemeSet,
    (_event, payload: unknown) => {
      const source = (payload as { source?: unknown } | undefined)?.source
      nativeTheme.themeSource = source === 'dark' ? 'dark' : 'light'
      return { success: true }
    },
    { publicRoute: true }
  )

  // ========== 登录与账户管理 ==========
  // 读取当前登录状态（应用启动/刷新后判断是否需要登录）
  handle(IpcInvoke.authCurrent, () => authState(), { publicRoute: true })

  handle(
    IpcInvoke.authLogin,
    (_event, raw) => {
      const input = IpcSchemas.authLogin.parse(raw)
      login(input.username, input.password)
      return authState()
    },
    { publicRoute: true }
  )

  handle(
    IpcInvoke.authLogout,
    () => {
      logout()
      // 令牌已作废，断开旧页面连接
      disconnectAllClients()
      return { success: true }
    },
    { publicRoute: true }
  )

  handle(IpcInvoke.accountsList, () => listAccounts())
  handle(IpcInvoke.accountsCreate, (_event, raw) => {
    const input = IpcSchemas.accountsCreate.parse(raw)
    createAccount(input.username, input.password)
    return { success: true }
  })
  handle(IpcInvoke.accountsDelete, (_event, raw) => {
    const input = IpcSchemas.accountsDelete.parse(raw)
    deleteAccount(input.id)
    return { success: true }
  })

  // 读取设置
  handle(IpcInvoke.settingsGet, () => getSettingsDTO())

  // 保存设置（输入经 Zod 校验）
  handle(IpcInvoke.settingsSave, async (_event, raw) => {
    const input = IpcSchemas.settingsSave.parse(raw)
    await saveSettings(input)
    return { success: true }
  })

  // 测试大模型连通性
  handle(IpcInvoke.settingsTest, async (_event, raw) => {
    const input = IpcSchemas.settingsTest.parse(raw)
    return testConnection(input)
  })

  // 测试语音合成
  handle(IpcInvoke.speechTest, async (_event, raw) => {
    const input = IpcSchemas.speechTest.parse(raw)
    return testTts(input.voice, input.rate)
  })

  // 手动合成一段语音并返回给渲染层自行决定是否播放（播完即止的临时语音）
  handle(IpcInvoke.speechSpeak, async (_event, raw) => {
    const input = IpcSchemas.speechSpeak.parse(raw)
    const settings = await getSettingsDTO()
    const audio = await synthesizeSpeech(
      input.text,
      settings.ttsVoice,
      settings.speechRate,
      input.blockId,
      input.section ?? null,
      'temp'
    )
    return audio
  })

  // MCP 配置（stdio 服务器由主进程拉起子进程，连接在模型调用会话内建立与回收）
  handle(IpcInvoke.mcpList, () => listMcpServers())
  handle(IpcInvoke.mcpSave, (_event, raw) => saveMcpServer(IpcSchemas.mcpSave.parse(raw)))
  handle(IpcInvoke.mcpDelete, (_event, id) => {
    deleteMcpServer(String(id))
    return { success: true }
  })
  handle(IpcInvoke.mcpTest, (_event, raw) => testMcpServer(IpcSchemas.mcpTest.parse(raw)))
  handle(IpcInvoke.mcpImport, (_event, raw) => {
    const input = IpcSchemas.mcpImport.parse(raw)
    return importMcpServers(input.json)
  })

  // 模型配置：多条模型，对话框里选择当前使用的模型
  handle(IpcInvoke.modelsList, (_event, raw) => listModels(IpcSchemas.modelsList.parse(raw)))
  handle(IpcInvoke.modelSave, (_event, raw) => saveModel(IpcSchemas.modelSave.parse(raw)))
  handle(IpcInvoke.modelDelete, (_event, id) => {
    deleteModel(String(id))
    return { success: true }
  })
  handle(IpcInvoke.modelSelect, (_event, raw) => {
    selectModel(IpcSchemas.modelSelect.parse(raw))
    return { success: true }
  })
  // 对话框切换思考等级（按开关写会话或写全局）
  handle(IpcInvoke.sessionThinkingSet, (_event, raw) => {
    setSessionThinkingLevel(IpcSchemas.sessionThinkingSet.parse(raw))
    return { success: true }
  })
  // 设置页「大模型」开关：是否每个会话独立选择模型与思考等级
  handle(IpcInvoke.sessionModelIsolatedSet, (_event, raw) => {
    setSessionModelIsolated(IpcSchemas.sessionModelIsolatedSet.parse(raw).on)
    return { success: true }
  })
  handle(IpcInvoke.modelsFetchAvailable, (_event, raw) =>
    fetchAvailableModels(IpcSchemas.modelFetchList.parse(raw))
  )

  // Agent 设置：AGENTS.md 上下文文件、压缩阈值、失败重试
  handle(IpcInvoke.agentSettingsGet, () => getAgentSettings())
  handle(IpcInvoke.agentSettingsSave, (_event, raw) => {
    saveAgentSettings(IpcSchemas.agentSettingsSave.parse(raw))
    return { success: true }
  })

  // 工具开关：内置工具逐项启用状态（powershell 仅 Windows 可用，其他平台不展示）
  handle(IpcInvoke.toolsGet, () => {
    const enabled = new Set(getEnabledTools())
    return BUILTIN_TOOLS.filter(
      (tool) => tool.name !== 'powershell' || process.platform === 'win32'
    ).map((tool) => ({
      name: tool.name,
      label: tool.label,
      enabled: enabled.has(tool.name),
    }))
  })
  handle(IpcInvoke.toolsSave, (_event, raw) => {
    const input = IpcSchemas.toolsSave.parse(raw)
    saveEnabledTools(input.enabled)
    return { success: true }
  })

  // 插件配置：随应用安装的 Pi 扩展包逐项开关
  handle(IpcInvoke.pluginsGet, () => {
    const enabled = new Set(getEnabledPlugins())
    return PLUGIN_DEFINITIONS.map((plugin) => ({
      id: plugin.id,
      label: plugin.label,
      description: plugin.description,
      enabled: enabled.has(plugin.id),
    }))
  })
  handle(IpcInvoke.pluginsSave, (_event, raw) => {
    const input = IpcSchemas.pluginsSave.parse(raw)
    saveEnabledPlugins(input.enabled)
    return { success: true }
  })

  // Skill 配置（zip 压缩包导入，内容存数据库，切换开关后下一次模型调用生效）
  handle(IpcInvoke.skillsList, () => listSkills())
  handle(IpcInvoke.skillsFiles, (_event, raw) => {
    const input = IpcSchemas.skillsFiles.parse(raw)
    return getSkillFiles(input.id)
  })
  handle(IpcInvoke.skillsSaveFile, (_event, raw) => {
    const input = IpcSchemas.skillsSaveFile.parse(raw)
    saveSkillFile(input.id, input.path, input.content)
    return { success: true }
  })
  handle(IpcInvoke.skillsImport, (_event, raw) => {
    const input = IpcSchemas.skillsImport.parse(raw)
    return importSkillZip(input.base64, input.fileName)
  })
  handle(IpcInvoke.skillsSetEnabled, (_event, raw) => {
    const input = IpcSchemas.skillsSetEnabled.parse(raw)
    setSkillEnabled(input.id, input.enabled)
    return { success: true }
  })
  handle(IpcInvoke.skillsDelete, (_event, id) => {
    deleteSkill(IpcSchemas.skillsDelete.parse(String(id)))
    return { success: true }
  })

  // 对话与流式推送走 Agent WebSocket 服务（见 main/agent/wsServer.ts），不再使用 IPC

  // 本地会话与产物（均按当前登录账户隔离）
  handle(IpcInvoke.sessionsList, () => listSessions())
  handle(IpcInvoke.sessionGet, (_event, id) => getSession(String(id)))
  handle(IpcInvoke.sessionDelete, (_event, id) => {
    deleteSession(String(id))
    return { success: true }
  })
  handle(IpcInvoke.sessionsDeleteMany, (_event, raw) => {
    const input = IpcSchemas.batchDelete.parse(raw)
    deleteSessions(input.ids)
    return { success: true }
  })
  handle(IpcInvoke.sessionRename, (_event, raw) => {
    const input = IpcSchemas.sessionRename.parse(raw)
    renameChatSession(input.id, input.title)
    return { success: true }
  })
  handle(IpcInvoke.sessionSetWorkspace, (_event, raw) => {
    const input = IpcSchemas.sessionSetWorkspace.parse(raw)
    setSessionWorkspace(input.id, input.workspace_id)
    return { success: true }
  })
  handle(IpcInvoke.workspacesList, () => listWorkspaces())
  // 打开系统文件夹选择框，用户取消时返回空串
  handle(IpcInvoke.workspacePickFolder, async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    const options = { title: '选择项目文件夹', properties: ['openDirectory' as const] }
    const result = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options)
    return result.canceled ? '' : (result.filePaths[0] ?? '')
  })
  handle(IpcInvoke.workspaceCreate, (_event, raw) => {
    const input = IpcSchemas.workspaceCreate.parse(raw)
    return createWorkspace(input.name, input.path)
  })
  handle(IpcInvoke.workspacesDelete, (_event, raw) => {
    const input = IpcSchemas.workspaceDelete.parse(raw)
    deleteWorkspace(input.id)
    return { success: true }
  })
  handle(IpcInvoke.sessionMessages, (_event, id) => listSessionMessages(String(id)))
  handle(IpcInvoke.sessionUsage, (_event, id) => {
    assertSessionOwned(String(id))
    return getSessionTokenUsage(String(id))
  })
  handle(IpcInvoke.sessionExport, (_event, id) => exportSessionRecord(String(id)))
  handle(IpcInvoke.artifactsList, () => listArtifacts())
  handle(IpcInvoke.artifactGet, (_event, id) => getArtifact(String(id)))
  // 按库内虚拟路径读取产物内容
  handle(IpcInvoke.artifactReadByPath, (_event, raw) => {
    const input = IpcSchemas.artifactPath.parse(raw)
    return getArtifactByPath(input.path)
  })
  handle(IpcInvoke.artifactRename, (_event, raw) => {
    const input = IpcSchemas.artifactRename.parse(raw)
    renameArtifact(input.id, input.title)
    return { success: true }
  })
  handle(IpcInvoke.artifactDelete, (_event, id) => {
    deleteArtifact(String(id))
    return { success: true }
  })
  handle(IpcInvoke.artifactsDeleteMany, (_event, raw) => {
    const input = IpcSchemas.batchDelete.parse(raw)
    deleteArtifacts(input.ids)
    return { success: true }
  })
  // 资料库自定义文件夹：列表、新建、重命名、删除（解绑产物不删产物）、移动产物归类
  handle(IpcInvoke.artifactFoldersList, () => listArtifactFolders())
  handle(IpcInvoke.artifactFolderCreate, (_event, raw) => {
    const input = IpcSchemas.artifactFolderCreate.parse(raw)
    return createArtifactFolder(input.name, input.parent_id ?? '')
  })
  handle(IpcInvoke.artifactFolderRename, (_event, raw) => {
    const input = IpcSchemas.artifactFolderRename.parse(raw)
    renameArtifactFolder(input.id, input.name)
    return { success: true }
  })
  handle(IpcInvoke.artifactFolderDelete, (_event, id) => {
    deleteArtifactFolder(String(id))
    return { success: true }
  })
  handle(IpcInvoke.artifactMoveToFolder, (_event, raw) => {
    const input = IpcSchemas.artifactMoveToFolder.parse(raw)
    moveArtifactToFolder(input.id, input.folder_id)
    return { success: true }
  })
  // 用户消息图片：读取原图供已发送图片点击查看大图
  handle(IpcInvoke.chatImageGet, (_event, id) => getChatImage(String(id)))
  // 用系统默认程序打开本机文件；openPath 返回空串表示成功，否则返回错误原因
  handle(IpcInvoke.localFileOpen, async (_event, raw) => {
    const path = String(raw ?? '')
    const error = await shell.openPath(path)
    return { success: !error, error: error || undefined }
  })
  // 列出可打开该本机文件的应用（仅 macOS 返回应用列表，其它平台返回空列表）
  handle(IpcInvoke.localFileOpenWays, async (_event, raw) => {
    const path = String(raw ?? '')
    try {
      const apps = await listOpenWays(path)
      return { success: true, apps }
    } catch (err) {
      return { success: false, apps: [], error: err instanceof Error ? err.message : '查询打开方式失败' }
    }
  })
  // 用指定应用（.app 路径）打开本机文件
  handle(IpcInvoke.localFileOpenWith, async (_event, raw) => {
    const payload = (raw ?? {}) as { path?: unknown; appPath?: unknown }
    return openFileWithApp(String(payload.path ?? ''), String(payload.appPath ?? ''))
  })
  // 在系统文件管理器中定位该文件（macOS 为访达中显示）
  handle(IpcInvoke.localFileReveal, (_event, raw) => {
    const path = String(raw ?? '')
    if (!path || !existsSync(path)) return { success: false, error: '文件不存在' }
    shell.showItemInFolder(path)
    return { success: true }
  })
  // 把会话开成独立窗口：先校验会话归属当前账户；同一会话已有独立窗口时恢复聚焦原窗口，不新建
  handle(IpcInvoke.sessionWindowOpen, (_event, raw) => {
    const sessionId = String(raw ?? '')
    if (!sessionId) throw new Error('缺少会话 ID')
    assertSessionOwned(sessionId)
    return createSessionWindow(sessionId)
  })
  // 聚焦指定会话的独立窗口：校验会话归属后返回是否找到存活窗口
  handle(IpcInvoke.sessionWindowFocus, (_event, raw) => {
    const sessionId = String(raw ?? '')
    if (!sessionId) throw new Error('缺少会话 ID')
    assertSessionOwned(sessionId)
    return focusSessionWindow(sessionId)
  })
  // 会话分支：以某条消息为界复制历史创建新会话，并把源会话 Pi 上下文截断后写给新会话
  handle(IpcInvoke.sessionBranch, (_event, raw) => {
    const input = IpcSchemas.sessionBranch.parse(raw)
    if (isChatSessionBusy(input.sessionId)) {
      throw new Error('当前会话正在生成，请等待结束后再分支')
    }
    const result = createBranchSession(input.sessionId, input.messageId)
    if (result.targetUser) {
      saveBranchPiContext(input.sessionId, result.sessionId, result.targetUser)
    }
    return { sessionId: result.sessionId }
  })
  // 会话置顶/取消置顶
  handle(IpcInvoke.sessionSetPinned, (_event, raw) => {
    const input = IpcSchemas.sessionSetPinned.parse(raw)
    assertSessionOwned(input.id)
    setSessionPinned(input.id, input.pinned)
    return { success: true }
  })
  // 产物置顶/取消置顶（置顶归属在库内按账户过滤）
  handle(IpcInvoke.artifactSetPinned, (_event, raw) => {
    const input = IpcSchemas.artifactSetPinned.parse(raw)
    setArtifactPinned(input.id, input.pinned)
    return { success: true }
  })
  // 会话标记已读：清未读时间戳（侧栏未读小点消失）
  handle(IpcInvoke.sessionMarkRead, (_event, raw) => {
    const id = IpcSchemas.sessionMarkRead.parse(raw)
    assertSessionOwned(id)
    markSessionRead(id)
    return { success: true }
  })
}
