import { ipcMain, type IpcMainInvokeEvent } from 'electron'
import { IpcInvoke, IpcSchemas } from '@shared/schemas/ipc'
import { getSettingsDTO, saveSettings } from '../services/settings'
import { testConnection } from '../services/llm'
import { synthesizeSpeech, testTts } from '../services/speech'
import { IpcEvent } from '@shared/schemas/ipc'
import { startLesson } from '../services/lesson'
import { handleInteraction } from '../services/teaching'
import {
  answerMistake,
  deleteArtifact,
  deleteSession,
  getArtifact,
  getMistakeQuiz,
  getSession,
  listArtifacts,
  listMistakes,
  listSessionMessages,
  listSessions,
  renameArtifact,
} from '../services/library'
import { logger } from '../logger'

// 统一包装 IPC 处理器：出错时记录详细日志再抛给渲染进程
function handle(
  channel: string,
  handler: (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown
): void {
  ipcMain.handle(channel, async (event, ...args) => {
    try {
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

  // 手动重试语音：重新合成并推送音频
  handle(IpcInvoke.speechSpeak, async (event, raw) => {
    const input = IpcSchemas.speechSpeak.parse(raw)
    const settings = await getSettingsDTO()
    const audio = await synthesizeSpeech(
      input.text,
      settings.ttsVoice,
      settings.speechRate,
      input.blockId,
      input.section ?? null
    )
    if (!event.sender.isDestroyed()) {
      event.sender.send(IpcEvent.lessonAudioReady, audio)
    }
  })

  // 开始学习：立即返回 sessionId，卡片与音频通过事件流式推送
  handle(IpcInvoke.lessonStart, async (event, raw) => {
    const input = IpcSchemas.lessonStart.parse(raw)
    return startLesson(input.chapter, event.sender)
  })

  // 处理页面交互事件（答题、提示、划词、提问等）
  handle(IpcInvoke.lessonInteraction, async (event, raw) => {
    const input = IpcSchemas.lessonInteraction.parse(raw)
    return handleInteraction(input, event.sender)
  })

  // 本地学情与错题本
  handle(IpcInvoke.sessionsList, () => listSessions())
  handle(IpcInvoke.sessionGet, (_event, id) => getSession(String(id)))
  handle(IpcInvoke.sessionDelete, (_event, id) => {
    deleteSession(String(id))
    return { success: true }
  })
  handle(IpcInvoke.sessionMessages, (_event, id) => listSessionMessages(String(id)))
  handle(IpcInvoke.artifactsList, () => listArtifacts())
  handle(IpcInvoke.artifactGet, (_event, id) => getArtifact(String(id)))
  handle(IpcInvoke.artifactRename, (_event, raw) => {
    const input = IpcSchemas.artifactRename.parse(raw)
    renameArtifact(input.id, input.title)
    return { success: true }
  })
  handle(IpcInvoke.artifactDelete, (_event, id) => {
    deleteArtifact(String(id))
    return { success: true }
  })
  handle(IpcInvoke.mistakesList, () => listMistakes())
  handle(IpcInvoke.mistakesGetQuiz, (_event, id) => getMistakeQuiz(String(id)))
  handle(IpcInvoke.mistakesAnswer, (_event, raw) => {
    const input = IpcSchemas.mistakesAnswer.parse(raw)
    return answerMistake(input.id, input.selectedKey)
  })
}
