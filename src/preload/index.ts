import { contextBridge, ipcRenderer } from 'electron'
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

  // 1. 配置管理
  getSettings: () => ipcRenderer.invoke(IpcInvoke.settingsGet),
  saveSettings: (input) => ipcRenderer.invoke(IpcInvoke.settingsSave, input),
  testConnection: (input) => ipcRenderer.invoke(IpcInvoke.settingsTest, input),
  testTts: (input) => ipcRenderer.invoke(IpcInvoke.speechTest, input),
  speak: (text, blockId, section) =>
    ipcRenderer.invoke(IpcInvoke.speechSpeak, { text, blockId, section: section ?? null }),

  // 1.1 Skill 与 MCP 配置
  listSkills: () => ipcRenderer.invoke(IpcInvoke.skillsList),
  saveSkill: (input) => ipcRenderer.invoke(IpcInvoke.skillSave, input),
  deleteSkill: (id) => ipcRenderer.invoke(IpcInvoke.skillDelete, id),
  importSkillZip: (input) => ipcRenderer.invoke(IpcInvoke.skillImport, input ?? {}),
  listMcpServers: () => ipcRenderer.invoke(IpcInvoke.mcpList),
  saveMcpServer: (input) => ipcRenderer.invoke(IpcInvoke.mcpSave, input),
  deleteMcpServer: (id) => ipcRenderer.invoke(IpcInvoke.mcpDelete, id),
  testMcpServer: (input) => ipcRenderer.invoke(IpcInvoke.mcpTest, input),
  importMcpServers: (input) => ipcRenderer.invoke(IpcInvoke.mcpImport, input),

  // 1.2 模型配置（多条模型，对话框选择当前模型）
  listModels: () => ipcRenderer.invoke(IpcInvoke.modelsList),
  saveModel: (input) => ipcRenderer.invoke(IpcInvoke.modelSave, input),
  deleteModel: (id) => ipcRenderer.invoke(IpcInvoke.modelDelete, id),
  selectModel: (input) => ipcRenderer.invoke(IpcInvoke.modelSelect, input),

  // 1.2.1 Agent 设置（AGENTS.md、压缩阈值、失败重试）
  getAgentSettings: () => ipcRenderer.invoke(IpcInvoke.agentSettingsGet),
  saveAgentSettings: (input) => ipcRenderer.invoke(IpcInvoke.agentSettingsSave, input),

  // 1.3 工具开关
  getTools: () => ipcRenderer.invoke(IpcInvoke.toolsGet),
  saveTools: (input) => ipcRenderer.invoke(IpcInvoke.toolsSave, input),
  getPlugins: () => ipcRenderer.invoke(IpcInvoke.pluginsGet),
  savePlugins: (input) => ipcRenderer.invoke(IpcInvoke.pluginsSave, input),

  // 2. 本地学情与错题本
  listSessions: () => ipcRenderer.invoke(IpcInvoke.sessionsList),
  getSession: (id) => ipcRenderer.invoke(IpcInvoke.sessionGet, id),
  createSessionFromArtifact: (artifactId) =>
    ipcRenderer.invoke(IpcInvoke.sessionCreateFromArtifact, artifactId),
  attachArtifactToSession: (artifactId, sessionId) =>
    ipcRenderer.invoke(IpcInvoke.artifactAttachToSession, { artifactId, sessionId }),
  deleteSession: (id) => ipcRenderer.invoke(IpcInvoke.sessionDelete, id),
  deleteSessions: (ids) => ipcRenderer.invoke(IpcInvoke.sessionsDeleteMany, { ids }),
  listSessionMessages: (sessionId) => ipcRenderer.invoke(IpcInvoke.sessionMessages, sessionId),
  saveSessionQuizUi: (input) => ipcRenderer.invoke(IpcInvoke.sessionSaveQuizUi, input),
  listArtifacts: () => ipcRenderer.invoke(IpcInvoke.artifactsList),
  getArtifact: (id) => ipcRenderer.invoke(IpcInvoke.artifactGet, id),
  readArtifactByPath: (path) => ipcRenderer.invoke(IpcInvoke.artifactReadByPath, { path }),
  getArtifactAudio: (id) => ipcRenderer.invoke(IpcInvoke.artifactAudio, id),
  renameArtifact: (id, title) => ipcRenderer.invoke(IpcInvoke.artifactRename, { id, title }),
  deleteArtifact: (id) => ipcRenderer.invoke(IpcInvoke.artifactDelete, id),
  deleteArtifacts: (ids) => ipcRenderer.invoke(IpcInvoke.artifactsDeleteMany, { ids }),
  listMistakes: () => ipcRenderer.invoke(IpcInvoke.mistakesList),
  getMistakeQuiz: (id) => ipcRenderer.invoke(IpcInvoke.mistakesGetQuiz, id),
  answerMistake: (id, selectedKey) =>
    ipcRenderer.invoke(IpcInvoke.mistakesAnswer, { id, selectedKey }),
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
