import { contextBridge, ipcRenderer, webUtils } from 'electron'
import { IpcInvoke, type TutorBridgeApi } from '@shared/schemas/ipc'
import { AGENT_WS_DEFAULT_PORT } from '@shared/schemas/agent.schema'

// Agent 服务与页面之间的流式通信改走 WebSocket，这里只把服务地址交给渲染进程
const wsPort = Number(process.env.AI_TUTOR_WS_PORT) || AGENT_WS_DEFAULT_PORT

const api: TutorBridgeApi = {
  agentWsUrl: `ws://127.0.0.1:${wsPort}`,

  // 0. 登录与账户管理
  getAuthState: () => ipcRenderer.invoke(IpcInvoke.authCurrent),
  login: (input) => ipcRenderer.invoke(IpcInvoke.authLogin, input),
  logout: () => ipcRenderer.invoke(IpcInvoke.authLogout),
  listAccounts: () => ipcRenderer.invoke(IpcInvoke.accountsList),
  createAccount: (input) => ipcRenderer.invoke(IpcInvoke.accountsCreate, input),
  deleteAccount: (id) => ipcRenderer.invoke(IpcInvoke.accountsDelete, { id }),

  // 0.1 应用外观：主进程原生外观跟随肤色（深色时系统毛玻璃材质才是深色）
  setNativeTheme: (source) => ipcRenderer.invoke(IpcInvoke.nativeThemeSet, { source }),

  // 1. 配置管理
  getSettings: () => ipcRenderer.invoke(IpcInvoke.settingsGet),
  saveSettings: (input) => ipcRenderer.invoke(IpcInvoke.settingsSave, input),
  testConnection: (input) => ipcRenderer.invoke(IpcInvoke.settingsTest, input),
  testTts: (input) => ipcRenderer.invoke(IpcInvoke.speechTest, input),
  speak: (text, blockId, section) =>
    ipcRenderer.invoke(IpcInvoke.speechSpeak, { text, blockId, section: section ?? null }),

  // 1.1 MCP 配置
  listMcpServers: () => ipcRenderer.invoke(IpcInvoke.mcpList),
  saveMcpServer: (input) => ipcRenderer.invoke(IpcInvoke.mcpSave, input),
  deleteMcpServer: (id) => ipcRenderer.invoke(IpcInvoke.mcpDelete, id),
  testMcpServer: (input) => ipcRenderer.invoke(IpcInvoke.mcpTest, input),
  importMcpServers: (input) => ipcRenderer.invoke(IpcInvoke.mcpImport, input),

  // 1.2 模型配置（多条模型，对话框选择当前模型）
  // 传 sessionId 时按该会话解析当前生效的模型与思考等级
  listModels: (sessionId) => ipcRenderer.invoke(IpcInvoke.modelsList, sessionId ?? null),
  saveModel: (input) => ipcRenderer.invoke(IpcInvoke.modelSave, input),
  deleteModel: (id) => ipcRenderer.invoke(IpcInvoke.modelDelete, id),
  selectModel: (input) => ipcRenderer.invoke(IpcInvoke.modelSelect, input),
  setSessionThinkingLevel: (input) => ipcRenderer.invoke(IpcInvoke.sessionThinkingSet, input),
  setSessionModelIsolated: (input) => ipcRenderer.invoke(IpcInvoke.sessionModelIsolatedSet, input),
  fetchModelList: (input) => ipcRenderer.invoke(IpcInvoke.modelsFetchAvailable, input),

  // 1.2.1 Agent 设置（AGENTS.md、压缩阈值、失败重试）
  getAgentSettings: () => ipcRenderer.invoke(IpcInvoke.agentSettingsGet),
  saveAgentSettings: (input) => ipcRenderer.invoke(IpcInvoke.agentSettingsSave, input),

  // 1.3 工具开关
  getTools: () => ipcRenderer.invoke(IpcInvoke.toolsGet),
  saveTools: (input) => ipcRenderer.invoke(IpcInvoke.toolsSave, input),
  getPlugins: () => ipcRenderer.invoke(IpcInvoke.pluginsGet),
  savePlugins: (input) => ipcRenderer.invoke(IpcInvoke.pluginsSave, input),

  // 1.4 Skill 配置
  listSkills: () => ipcRenderer.invoke(IpcInvoke.skillsList),
  getSkillFiles: (input) => ipcRenderer.invoke(IpcInvoke.skillsFiles, input),
  saveSkillFile: (input) => ipcRenderer.invoke(IpcInvoke.skillsSaveFile, input),
  importSkillZip: (input) => ipcRenderer.invoke(IpcInvoke.skillsImport, input),
  setSkillEnabled: (input) => ipcRenderer.invoke(IpcInvoke.skillsSetEnabled, input),
  deleteSkill: (id) => ipcRenderer.invoke(IpcInvoke.skillsDelete, id),

  // 2. 本地学情与产物
  listSessions: () => ipcRenderer.invoke(IpcInvoke.sessionsList),
  getSession: (id) => ipcRenderer.invoke(IpcInvoke.sessionGet, id),
  deleteSession: (id) => ipcRenderer.invoke(IpcInvoke.sessionDelete, id),
  deleteSessions: (ids) => ipcRenderer.invoke(IpcInvoke.sessionsDeleteMany, { ids }),
  renameSession: (id, title) => ipcRenderer.invoke(IpcInvoke.sessionRename, { id, title }),
  setSessionWorkspace: (id, workspaceId) =>
    ipcRenderer.invoke(IpcInvoke.sessionSetWorkspace, { id, workspace_id: workspaceId }),
  listWorkspaces: () => ipcRenderer.invoke(IpcInvoke.workspacesList),
  pickWorkspaceFolder: () => ipcRenderer.invoke(IpcInvoke.workspacePickFolder),
  createWorkspace: (input) => ipcRenderer.invoke(IpcInvoke.workspaceCreate, input),
  deleteWorkspace: (id) => ipcRenderer.invoke(IpcInvoke.workspacesDelete, { id }),
  listSessionMessages: (sessionId) => ipcRenderer.invoke(IpcInvoke.sessionMessages, sessionId),
  getSessionUsage: (sessionId) => ipcRenderer.invoke(IpcInvoke.sessionUsage, sessionId),
  exportSession: (sessionId) => ipcRenderer.invoke(IpcInvoke.sessionExport, sessionId),
  listArtifacts: () => ipcRenderer.invoke(IpcInvoke.artifactsList),
  getArtifact: (id) => ipcRenderer.invoke(IpcInvoke.artifactGet, id),
  readArtifactByPath: (path) => ipcRenderer.invoke(IpcInvoke.artifactReadByPath, { path }),
  renameArtifact: (id, title) => ipcRenderer.invoke(IpcInvoke.artifactRename, { id, title }),
  deleteArtifact: (id) => ipcRenderer.invoke(IpcInvoke.artifactDelete, id),
  deleteArtifacts: (ids) => ipcRenderer.invoke(IpcInvoke.artifactsDeleteMany, { ids }),
  listArtifactFolders: () => ipcRenderer.invoke(IpcInvoke.artifactFoldersList),
  createArtifactFolder: (name, parentId = '') =>
    ipcRenderer.invoke(IpcInvoke.artifactFolderCreate, { name, parent_id: parentId }),
  renameArtifactFolder: (id, name) => ipcRenderer.invoke(IpcInvoke.artifactFolderRename, { id, name }),
  deleteArtifactFolder: (id) => ipcRenderer.invoke(IpcInvoke.artifactFolderDelete, id),
  moveArtifactToFolder: (id, folderId) =>
    ipcRenderer.invoke(IpcInvoke.artifactMoveToFolder, { id, folder_id: folderId }),
  getChatImage: (imageId) => ipcRenderer.invoke(IpcInvoke.chatImageGet, imageId),
  // 附件路径直传：把渲染进程的 File 还原为本机绝对路径
  getFilePathForFile: (file) => webUtils.getPathForFile(file),
  openLocalFile: (path) => ipcRenderer.invoke(IpcInvoke.localFileOpen, path),
  getLocalFileOpenWays: (path) => ipcRenderer.invoke(IpcInvoke.localFileOpenWays, path),
  openLocalFileWith: (path, appPath) =>
    ipcRenderer.invoke(IpcInvoke.localFileOpenWith, { path, appPath }),
  revealLocalFile: (path) => ipcRenderer.invoke(IpcInvoke.localFileReveal, path),
  // 把会话开成独立窗口（同一会话已开独立窗口时恢复聚焦原窗口，不新建）
  openSessionWindow: (sessionId) => ipcRenderer.invoke(IpcInvoke.sessionWindowOpen, sessionId),
  // 聚焦指定会话的独立窗口（found 为 true 表示该会话正在独立窗口打开）
  focusSessionWindow: (sessionId) => ipcRenderer.invoke(IpcInvoke.sessionWindowFocus, sessionId),
  branchSession: (sessionId, messageId) =>
    ipcRenderer.invoke(IpcInvoke.sessionBranch, { sessionId, messageId }),
  setSessionPinned: (id, pinned) =>
    ipcRenderer.invoke(IpcInvoke.sessionSetPinned, { id, pinned }),
  setArtifactPinned: (id, pinned) =>
    ipcRenderer.invoke(IpcInvoke.artifactSetPinned, { id, pinned }),
  markSessionRead: (id) => ipcRenderer.invoke(IpcInvoke.sessionMarkRead, id),
}

contextBridge.exposeInMainWorld('tutorApi', api)

// 将渲染进程未捕获的错误转发到主进程日志
window.addEventListener('error', (event) => {
  ipcRenderer.send('log:client-error', {
    message: event.message,
    source: event.filename ? `${event.filename}:${event.lineno}` : '',
  })
})
window.addEventListener('unhandledrejection', (event) => {
  ipcRenderer.send('log:client-error', { message: String(event.reason) })
})
