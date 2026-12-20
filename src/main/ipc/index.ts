import { ipcMain } from 'electron'
import { IpcInvoke, IpcSchemas } from '@shared/schemas/ipc'
import { getSettingsDTO, saveSettings } from '../services/settings'
import { testConnection } from '../services/llm'
import { testTts } from '../services/speech'
import { startLesson } from '../services/lesson'
import { handleInteraction } from '../services/teaching'
import {
  answerMistake,
  deleteSession,
  getArtifact,
  getMistakeQuiz,
  getSession,
  listArtifacts,
  listMistakes,
  listSessionMessages,
  listSessions,
} from '../services/library'

export function registerIpcHandlers(): void {
  // 读取设置
  ipcMain.handle(IpcInvoke.settingsGet, () => getSettingsDTO())

  // 保存设置（输入经 Zod 校验）
  ipcMain.handle(IpcInvoke.settingsSave, async (_event, raw) => {
    const input = IpcSchemas.settingsSave.parse(raw)
    await saveSettings(input)
    return { success: true }
  })

  // 测试大模型连通性
  ipcMain.handle(IpcInvoke.settingsTest, async (_event, raw) => {
    const input = IpcSchemas.settingsTest.parse(raw)
    return testConnection(input)
  })

  // 测试语音合成
  ipcMain.handle(IpcInvoke.speechTest, async (_event, raw) => {
    const input = IpcSchemas.speechTest.parse(raw)
    return testTts(input.voice, input.rate)
  })

  // 开始学习：立即返回 sessionId，卡片与音频通过事件流式推送
  ipcMain.handle(IpcInvoke.lessonStart, async (event, raw) => {
    const input = IpcSchemas.lessonStart.parse(raw)
    return startLesson(input.chapter, event.sender)
  })

  // 处理页面交互事件（答题、提示、划词、提问等）
  ipcMain.handle(IpcInvoke.lessonInteraction, async (event, raw) => {
    const input = IpcSchemas.lessonInteraction.parse(raw)
    return handleInteraction(input, event.sender)
  })

  // 本地学情与错题本
  ipcMain.handle(IpcInvoke.sessionsList, () => listSessions())
  ipcMain.handle(IpcInvoke.sessionGet, (_event, id: string) => getSession(id))
  ipcMain.handle(IpcInvoke.sessionDelete, (_event, id: string) => {
    deleteSession(id)
    return { success: true }
  })
  ipcMain.handle(IpcInvoke.sessionMessages, (_event, id: string) => listSessionMessages(id))
  ipcMain.handle(IpcInvoke.artifactsList, () => listArtifacts())
  ipcMain.handle(IpcInvoke.artifactGet, (_event, id: string) => getArtifact(id))
  ipcMain.handle(IpcInvoke.mistakesList, () => listMistakes())
  ipcMain.handle(IpcInvoke.mistakesGetQuiz, (_event, id: string) => getMistakeQuiz(id))
  ipcMain.handle(IpcInvoke.mistakesAnswer, (_event, raw) => {
    const input = IpcSchemas.mistakesAnswer.parse(raw)
    return answerMistake(input.id, input.selectedKey)
  })
}
