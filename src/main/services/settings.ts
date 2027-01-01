import { safeStorage } from 'electron'
import { eq } from 'drizzle-orm'
import { getDb } from '../database'
import { appSettings, agentConfigs } from '../database/schema'
import { requireAccountId } from './auth'
import {
  BUILTIN_TOOLS,
  PLUGIN_DEFINITIONS,
  DEFAULT_TTS_VOICE,
  ThinkingLevelSchema,
  type AgentSettingsDTO,
  type AppSettingsDTO,
  type SaveAgentSettingsInput,
  type SaveSettingsInput,
  type ThinkingLevelValue,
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

function readRow() {
  return getDb().select().from(appSettings).where(eq(appSettings.id, SETTINGS_ROW_ID)).get()
}

export async function getSettingsDTO(): Promise<AppSettingsDTO> {
  const row = readRow()
  if (!row) {
    return { speechRate: 1.0, autoPlayAudio: true, ttsVoice: DEFAULT_TTS_VOICE }
  }
  return {
    speechRate: row.speechRate,
    autoPlayAudio: row.autoPlayAudio === 1,
    ttsVoice: row.ttsVoice,
  }
}

export async function saveSettings(input: SaveSettingsInput): Promise<void> {
  const patch = {
    speechRate: input.speechRate,
    autoPlayAudio: input.autoPlayAudio ? 1 : 0,
    ttsVoice: input.ttsVoice,
  }
  getDb()
    .insert(appSettings)
    .values({ id: SETTINGS_ROW_ID, ...patch })
    .onConflictDoUpdate({ target: appSettings.id, set: patch })
    .run()
}

// 设置页「工具」开关：返回当前启用的内置工具名；数据库为空串表示全部启用
export function getEnabledTools(): string[] {
  const raw = readRow()?.enabledTools ?? ''
  if (!raw) return BUILTIN_TOOLS.map((tool) => tool.name)
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return BUILTIN_TOOLS.map((tool) => tool.name)
    const names = new Set(BUILTIN_TOOLS.map((tool) => tool.name))
    // 旧工具名 workspace_create 已改名为 workspace_manage，先把老账户已保存的开关映射成新名再过滤（去重），
    // 否则旧名会被当作未知工具静默丢弃，用户的启用/禁用选择失效
    const migrated = parsed
      .filter((item): item is string => typeof item === 'string')
      .map((name) => (name === 'workspace_create' ? 'workspace_manage' : name))
    return [...new Set(migrated.filter((name) => names.has(name as never)))]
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

// 设置页「插件配置」开关：返回启用的插件 id；数据库为空串表示全部启用
export function getEnabledPlugins(): string[] {
  const all = PLUGIN_DEFINITIONS.map((plugin) => plugin.id)
  const raw = readRow()?.enabledPlugins ?? ''
  if (!raw) return [...all]
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return [...all]
    const known = new Set<string>(all)
    return parsed.filter((item): item is string => typeof item === 'string' && known.has(item))
  } catch {
    return [...all]
  }
}

export function saveEnabledPlugins(enabled: string[]): void {
  const known = new Set<string>(PLUGIN_DEFINITIONS.map((plugin) => plugin.id))
  const value = JSON.stringify(enabled.filter((id) => known.has(id)))
  const existing = readRow()
  if (existing) {
    getDb()
      .update(appSettings)
      .set({ enabledPlugins: value })
      .where(eq(appSettings.id, SETTINGS_ROW_ID))
      .run()
    return
  }
  getDb().insert(appSettings).values({ id: SETTINGS_ROW_ID, enabledPlugins: value }).run()
}

// 设置页「大模型」开关：每个会话是否各自保存模型与思考等级（true=按会话独立，false=全部会话共用全局）
export function getSessionModelIsolated(): boolean {
  return (readRow()?.sessionModelIsolated ?? 0) === 1
}

export function setSessionModelIsolated(on: boolean): void {
  const value = on ? 1 : 0
  const existing = readRow()
  if (existing) {
    getDb()
      .update(appSettings)
      .set({ sessionModelIsolated: value })
      .where(eq(appSettings.id, SETTINGS_ROW_ID))
      .run()
    return
  }
  getDb().insert(appSettings).values({ id: SETTINGS_ROW_ID, sessionModelIsolated: value }).run()
}

// 设置页「Agent」：AGENTS.md 按当前账户隔离存储，其余字段全局存 app_settings 单行
// （思考强度与上下文压缩开关在对话框弹层里切换）
export function getAgentSettings(): AgentSettingsDTO {
  const ownerId = requireAccountId()
  const agentRow = getDb()
    .select({ agentsMd: agentConfigs.agentsMd })
    .from(agentConfigs)
    .where(eq(agentConfigs.ownerId, ownerId))
    .get()
  const row = readRow()
  const level = ThinkingLevelSchema.safeParse(row?.thinkingLevel ?? 'medium')
  return {
    agentsMd: agentRow?.agentsMd ?? '',
    thinkingLevel: level.success ? level.data : 'medium',
    compactionEnabled: (row?.compactionEnabled ?? 1) === 1,
    retryEnabled: (row?.retryEnabled ?? 1) === 1,
    retryMaxRetries:
      row?.retryMaxRetries && row.retryMaxRetries >= 1 && row.retryMaxRetries <= 5
        ? row.retryMaxRetries
        : 2,
    compactionThreshold:
      row?.compactionThreshold && row.compactionThreshold >= 10 && row.compactionThreshold <= 95
        ? row.compactionThreshold
        : 80,
  }
}

export function saveAgentSettings(input: SaveAgentSettingsInput): void {
  const ownerId = requireAccountId()
  // AGENTS.md 写入当前账户自己的记录
  getDb()
    .insert(agentConfigs)
    .values({ ownerId, agentsMd: input.agentsMd })
    .onConflictDoUpdate({ target: agentConfigs.ownerId, set: { agentsMd: input.agentsMd } })
    .run()
  const patch = {
    thinkingLevel: input.thinkingLevel,
    compactionEnabled: input.compactionEnabled ? 1 : 0,
    retryEnabled: input.retryEnabled ? 1 : 0,
    retryMaxRetries: input.retryMaxRetries,
    compactionThreshold: input.compactionThreshold,
  }
  const existing = readRow()
  if (existing) {
    getDb().update(appSettings).set(patch).where(eq(appSettings.id, SETTINGS_ROW_ID)).run()
    return
  }
  getDb().insert(appSettings).values({ id: SETTINGS_ROW_ID, ...patch }).run()
}

// 全局思考等级：开关关闭时所有会话共用，开关打开时作为新会话与未设置会话的初始值
export function saveGlobalThinkingLevel(thinkingLevel: ThinkingLevelValue): void {
  const existing = readRow()
  if (existing) {
    getDb()
      .update(appSettings)
      .set({ thinkingLevel })
      .where(eq(appSettings.id, SETTINGS_ROW_ID))
      .run()
    return
  }
  getDb().insert(appSettings).values({ id: SETTINGS_ROW_ID, thinkingLevel }).run()
}
