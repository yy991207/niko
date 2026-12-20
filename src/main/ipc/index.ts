import { ipcMain } from 'electron'
import { IpcInvoke, IpcSchemas } from '@shared/schemas/ipc'
import { getSettingsDTO, saveSettings } from '../services/settings'
import { testConnection } from '../services/llm'
import { testTts } from '../services/speech'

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
}
