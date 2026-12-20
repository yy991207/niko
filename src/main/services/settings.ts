import { safeStorage } from 'electron'
import { eq } from 'drizzle-orm'
import { getDb } from '../database'
import { appSettings } from '../database/schema'
import {
  DEFAULT_TTS_VOICE,
  type AppSettingsDTO,
  type SaveSettingsInput,
} from '@shared/schemas/settings.schema'

const SETTINGS_ROW_ID = 1

function encryptKey(plain: string): string {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('系统加密存储不可用，无法保存 API Key')
  }
  return safeStorage.encryptString(plain).toString('base64')
}

function decryptKey(encrypted: string): string {
  if (!encrypted || !safeStorage.isEncryptionAvailable()) {
    return ''
  }
  try {
    return safeStorage.decryptString(Buffer.from(encrypted, 'base64'))
  } catch {
    return ''
  }
}

function maskKey(plain: string): string {
  if (!plain) return ''
  const tail = plain.slice(-4)
  return `••••••••${tail}`
}

function readRow() {
  return getDb().select().from(appSettings).where(eq(appSettings.id, SETTINGS_ROW_ID)).get()
}

export function getSettingsDTO(): AppSettingsDTO {
  const row = readRow()
  if (!row) {
    return {
      baseUrl: '',
      modelName: '',
      speechRate: 1.0,
      autoPlayAudio: true,
      ttsVoice: DEFAULT_TTS_VOICE,
      hasApiKey: false,
      apiKeyMasked: '',
    }
  }
  const plainKey = decryptKey(row.encryptedApiKey)
  return {
    baseUrl: row.baseUrl,
    modelName: row.modelName,
    speechRate: row.speechRate,
    autoPlayAudio: row.autoPlayAudio === 1,
    ttsVoice: row.ttsVoice,
    hasApiKey: row.encryptedApiKey.length > 0,
    apiKeyMasked: maskKey(plainKey),
  }
}

export function saveSettings(input: SaveSettingsInput): void {
  const existing = readRow()
  const newKey = input.apiKey?.trim()
  const encryptedApiKey = newKey ? encryptKey(newKey) : (existing?.encryptedApiKey ?? '')

  getDb()
    .insert(appSettings)
    .values({
      id: SETTINGS_ROW_ID,
      baseUrl: input.baseUrl,
      encryptedApiKey,
      modelName: input.modelName,
      speechRate: input.speechRate,
      autoPlayAudio: input.autoPlayAudio ? 1 : 0,
      ttsVoice: input.ttsVoice,
    })
    .onConflictDoUpdate({
      target: appSettings.id,
      set: {
        baseUrl: input.baseUrl,
        encryptedApiKey,
        modelName: input.modelName,
        speechRate: input.speechRate,
        autoPlayAudio: input.autoPlayAudio ? 1 : 0,
        ttsVoice: input.ttsVoice,
      },
    })
    .run()
}

// 主进程内部使用：取当前保存的明文密钥（仅用于调用大模型，绝不回传渲染进程）
export function getPlainApiKey(): string {
  const row = readRow()
  if (!row) return ''
  return decryptKey(row.encryptedApiKey)
}
