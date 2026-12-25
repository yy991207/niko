import { dialog, ipcMain, type IpcMainInvokeEvent } from 'electron'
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
} from '../services/settings'
import { deleteModel, listModels, saveModel, selectModel } from '../services/models'
import { BUILTIN_TOOLS, PLUGIN_DEFINITIONS } from '@shared/schemas/settings.schema'
import { testConnection } from '../services/llm'
import { synthesizeSpeech, testTts } from '../services/speech'
import {
  answerMistake,
  attachArtifactToSession,
  createSessionFromArtifact,
  deleteArtifact,
  deleteArtifacts,
  deleteSession,
  deleteSessions,
  getArtifact,
  getArtifactByPath,
  getMistakeQuiz,
  getSession,
  listArtifacts,
  listMistakes,
  listSessionMessages,
  listSessions,
  renameArtifact,
  saveSessionQuizUi,
} from '../services/library'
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
import { getArtifactCourseAudio } from '../services/courseAudio'
import { deleteSkill, importSkillZip, listSkills, saveSkill } from '../services/skills'
import {
  deleteMcpServer,
  importMcpServers,
  listMcpServers,
  saveMcpServer,
  testMcpServer,
} from '../services/mcp'
import { logger } from '../logger'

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

  // 手动合成一段语音并返回给渲染层自行决定是否播放（检查点提示、重试语音等，避免过期音频打断播放）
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

  // Skill 配置（保存后下一次模型调用自动加载）
  handle(IpcInvoke.skillsList, () => listSkills())
  handle(IpcInvoke.skillSave, (_event, raw) => saveSkill(IpcSchemas.skillSave.parse(raw)))
  handle(IpcInvoke.skillDelete, (_event, id) => {
    deleteSkill(String(id))
    return { success: true }
  })
  // 导入技能压缩包：未指定路径时由主进程弹出文件选择框，解压到 Pi Agent 技能目录
  handle(IpcInvoke.skillImport, async (_event, raw) => {
    const input = IpcSchemas.skillImport.parse(raw ?? {})
    let filePath = input.filePath
    if (!filePath) {
      const picked = await dialog.showOpenDialog({
        properties: ['openFile'],
        filters: [{ name: 'Skill 压缩包', extensions: ['zip'] }],
      })
      if (picked.canceled || picked.filePaths.length === 0) return { canceled: true, skill: null }
      filePath = picked.filePaths[0]
    }
    const skill = await importSkillZip(filePath)
    return { canceled: false, skill }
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
  handle(IpcInvoke.modelsList, () => listModels())
  handle(IpcInvoke.modelSave, (_event, raw) => saveModel(IpcSchemas.modelSave.parse(raw)))
  handle(IpcInvoke.modelDelete, (_event, id) => {
    deleteModel(String(id))
    return { success: true }
  })
  handle(IpcInvoke.modelSelect, (_event, raw) => {
    selectModel(IpcSchemas.modelSelect.parse(raw))
    return { success: true }
  })

  // Agent 设置：AGENTS.md 上下文文件、压缩阈值、失败重试
  handle(IpcInvoke.agentSettingsGet, () => getAgentSettings())
  handle(IpcInvoke.agentSettingsSave, (_event, raw) => {
    saveAgentSettings(IpcSchemas.agentSettingsSave.parse(raw))
    return { success: true }
  })

  // 工具开关：内置工具逐项启用状态
  handle(IpcInvoke.toolsGet, () => {
    const enabled = new Set(getEnabledTools())
    return BUILTIN_TOOLS.map((tool) => ({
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

  // 课程生成、交互问答、流式推送均走 Agent WebSocket 服务（见 main/agent/wsServer.ts），不再使用 IPC

  // 本地学情与错题本（均按当前登录账户隔离）
  handle(IpcInvoke.sessionsList, () => listSessions())
  handle(IpcInvoke.sessionGet, (_event, id) => getSession(String(id)))
  // 从产物创建一条绑定该产物 id 的新会话（去学习入口）
  handle(IpcInvoke.sessionCreateFromArtifact, (_event, id) =>
    createSessionFromArtifact(String(id))
  )
  handle(IpcInvoke.sessionDelete, (_event, id) => {
    deleteSession(String(id))
    return { success: true }
  })
  handle(IpcInvoke.sessionsDeleteMany, (_event, raw) => {
    const input = IpcSchemas.batchDelete.parse(raw)
    deleteSessions(input.ids)
    return { success: true }
  })
  handle(IpcInvoke.sessionMessages, (_event, id) => listSessionMessages(String(id)))
  handle(IpcInvoke.sessionSaveQuizUi, (_event, raw) => {
    const input = IpcSchemas.sessionSaveQuizUi.parse(raw)
    saveSessionQuizUi(input)
    return { success: true }
  })
  handle(IpcInvoke.artifactsList, () => listArtifacts())
  handle(IpcInvoke.artifactGet, (_event, id) => getArtifact(String(id)))
  // 按库内虚拟路径读取产物内容
  handle(IpcInvoke.artifactReadByPath, (_event, raw) => {
    const input = IpcSchemas.artifactPath.parse(raw)
    return getArtifactByPath(input.path)
  })
  handle(IpcInvoke.artifactAudio, (_event, id) => getArtifactCourseAudio(String(id)))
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
  // 把已有产物添加到当前对话；新会话（sessionId 为空）由主进程创建会话后再关联
  handle(IpcInvoke.artifactAttachToSession, (_event, raw) => {
    const input = IpcSchemas.artifactAttach.parse(raw)
    const result = attachArtifactToSession(input.sessionId ?? null, input.artifactId)
    return { success: true, sessionId: result.sessionId }
  })
  handle(IpcInvoke.mistakesList, () => listMistakes())
  handle(IpcInvoke.mistakesGetQuiz, (_event, id) => getMistakeQuiz(String(id)))
  handle(IpcInvoke.mistakesAnswer, (_event, raw) => {
    const input = IpcSchemas.mistakesAnswer.parse(raw)
    return answerMistake(input.id, input.selectedKey)
  })
}
