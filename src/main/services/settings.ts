import { safeStorage } from 'electron'
import { eq } from 'drizzle-orm'
import { getDb } from '../database'
import { appSettings } from '../database/schema'
import {
  BUILTIN_TOOLS,
  DEFAULT_TTS_VOICE,
  ThinkingLevelSchema,
  type AgentSettingsDTO,
  type AppSettingsDTO,
  type SaveAgentSettingsInput,
  type SaveSettingsInput,
} from '@shared/schemas/settings.schema'

const SETTINGS_ROW_ID = 1

export async function encryptKey(plain: string): Promise<string> {
  if (!(await safeStorage.isAsyncEncryptionAvailable())) {
    throw new Error('系统加密存储不可用，无法保存 API Key')
  }
  const buffer = await safeStorage.encryptStringAsync(plain)
  return buffer.toString('base64')
}

export async function decryptKey(encrypted: string): Promise<string> {
  if (!encrypted) return ''
  if (!(await safeStorage.isAsyncEncryptionAvailable())) return ''
  try {
    const encryptedBuffer = Buffer.from(encrypted, 'base64')
    let decrypted = await safeStorage.decryptStringAsync(encryptedBuffer)
    // 系统密钥轮换时需再解一次才能拿到明文
    if (decrypted.shouldReEncrypt) {
      decrypted = await safeStorage.decryptStringAsync(encryptedBuffer)
    }
    return decrypted.result
  } catch {
    return ''
  }
}

function maskKey(plain: string): string {
  if (!plain) return ''
  return `••••••••${plain.slice(-4)}`
}

function readRow() {
  return getDb().select().from(appSettings).where(eq(appSettings.id, SETTINGS_ROW_ID)).get()
}

export async function getSettingsDTO(): Promise<AppSettingsDTO> {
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
  const plainKey = await decryptKey(row.encryptedApiKey)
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

export async function saveSettings(input: SaveSettingsInput): Promise<void> {
  const existing = readRow()
  const newKey = input.apiKey?.trim()
  const encryptedApiKey = newKey ? await encryptKey(newKey) : (existing?.encryptedApiKey ?? '')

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

// 设置页「提示词」：全局系统提示词（留空表示只用内置内容），每次模型调用时实时读取
export function getSystemPrompt(): string {
  return readRow()?.systemPrompt ?? ''
}

export function saveSystemPrompt(systemPrompt: string): void {
  const existing = readRow()
  if (existing) {
    getDb()
      .update(appSettings)
      .set({ systemPrompt })
      .where(eq(appSettings.id, SETTINGS_ROW_ID))
      .run()
    return
  }
  getDb().insert(appSettings).values({ id: SETTINGS_ROW_ID, systemPrompt }).run()
}

// 设置页「工具」开关：返回当前启用的内置工具名；数据库为空串表示全部启用
export function getEnabledTools(): string[] {
  const raw = readRow()?.enabledTools ?? ''
  if (!raw) return BUILTIN_TOOLS.map((tool) => tool.name)
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return BUILTIN_TOOLS.map((tool) => tool.name)
    const names = new Set(BUILTIN_TOOLS.map((tool) => tool.name))
    return parsed.filter((item): item is string => typeof item === 'string' && names.has(item as never))
  } catch {
    return BUILTIN_TOOLS.map((tool) => tool.name)
  }
}

export function saveEnabledTools(enabled: string[]): void {
  const names = new Set(BUILTIN_TOOLS.map((tool) => tool.name))
  const value = JSON.stringify(enabled.filter((name) => names.has(name as never)))
  const existing = readRow()
  if (existing) {
    getDb().update(appSettings).set({ enabledTools: value }).where(eq(appSettings.id, SETTINGS_ROW_ID)).run()
    return
  }
  getDb().insert(appSettings).values({ id: SETTINGS_ROW_ID, enabledTools: value }).run()
}

// 主进程内部使用：取当前保存的明文密钥（仅用于调用大模型，绝不回传渲染进程）
export async function getPlainApiKey(): Promise<string> {
  const row = readRow()
  if (!row) return ''
  return decryptKey(row.encryptedApiKey)
}

// 设置页「Agent」：AGENTS.md 内容、思考强度、上下文压缩与失败重试开关
export function getAgentSettings(): AgentSettingsDTO {
  const row = readRow()
  const level = ThinkingLevelSchema.safeParse(row?.thinkingLevel ?? 'medium')
  return {
    agentsMd: row?.agentsMd ?? '',
    thinkingLevel: level.success ? level.data : 'medium',
    compactionEnabled: (row?.compactionEnabled ?? 1) === 1,
    retryEnabled: (row?.retryEnabled ?? 1) === 1,
    contextWindow: row?.contextWindow && row.contextWindow >= 4096 ? row.contextWindow : 128000,
    compactionThreshold:
      row?.compactionThreshold && row.compactionThreshold >= 10 && row.compactionThreshold <= 95
        ? row.compactionThreshold
        : 80,
  }
}

export function saveAgentSettings(input: SaveAgentSettingsInput): void {
  const patch = {
    agentsMd: input.agentsMd,
    thinkingLevel: input.thinkingLevel,
    compactionEnabled: input.compactionEnabled ? 1 : 0,
    retryEnabled: input.retryEnabled ? 1 : 0,
    contextWindow: input.contextWindow,
    compactionThreshold: input.compactionThreshold,
  }
  const existing = readRow()
  if (existing) {
    getDb().update(appSettings).set(patch).where(eq(appSettings.id, SETTINGS_ROW_ID)).run()
    return
  }
  getDb().insert(appSettings).values({ id: SETTINGS_ROW_ID, ...patch }).run()
}
