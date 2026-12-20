import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { IpcEvent, IpcInvoke, type TutorBridgeApi } from '@shared/schemas/ipc'

function subscribe<T>(channel: string, callback: (payload: T) => void): () => void {
  const listener = (_event: IpcRendererEvent, payload: T) => callback(payload)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

const api: TutorBridgeApi = {
  // 1. 配置管理
  getSettings: () => ipcRenderer.invoke(IpcInvoke.settingsGet),
  saveSettings: (input) => ipcRenderer.invoke(IpcInvoke.settingsSave, input),
  testConnection: (input) => ipcRenderer.invoke(IpcInvoke.settingsTest, input),
  testTts: (input) => ipcRenderer.invoke(IpcInvoke.speechTest, input),
  speak: (text, blockId, section) =>
    ipcRenderer.invoke(IpcInvoke.speechSpeak, { text, blockId, section: section ?? null }),

  // 2. 教学指令
  startLesson: (chapter) => ipcRenderer.invoke(IpcInvoke.lessonStart, { chapter }),
  sendInteraction: (event) => ipcRenderer.invoke(IpcInvoke.lessonInteraction, event),

  // 3. 流式下行事件监听
  onBlockReady: (callback) => subscribe(IpcEvent.lessonBlockReady, callback),
  onAudioReady: (callback) => subscribe(IpcEvent.lessonAudioReady, callback),
  onStreamEnd: (callback) => subscribe(IpcEvent.lessonStreamEnd, callback),
  onLessonError: (callback) => subscribe(IpcEvent.lessonError, callback),
  onInteractionStage: (callback) => subscribe(IpcEvent.interactionStage, callback),

  // 4. 本地学情与错题本
  listSessions: () => ipcRenderer.invoke(IpcInvoke.sessionsList),
  getSession: (id) => ipcRenderer.invoke(IpcInvoke.sessionGet, id),
  deleteSession: (id) => ipcRenderer.invoke(IpcInvoke.sessionDelete, id),
  listSessionMessages: (sessionId) => ipcRenderer.invoke(IpcInvoke.sessionMessages, sessionId),
  listArtifacts: () => ipcRenderer.invoke(IpcInvoke.artifactsList),
  getArtifact: (id) => ipcRenderer.invoke(IpcInvoke.artifactGet, id),
  renameArtifact: (id, title) => ipcRenderer.invoke(IpcInvoke.artifactRename, { id, title }),
  deleteArtifact: (id) => ipcRenderer.invoke(IpcInvoke.artifactDelete, id),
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
