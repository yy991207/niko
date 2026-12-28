import { randomUUID } from 'node:crypto'
import { asc, eq } from 'drizzle-orm'
import { getDb } from '../database'
import { appSettings, learningSessions, modelEntries, modelProviders } from '../database/schema'
import {
  decryptKey,
  encryptKey,
  getAgentSettings,
  getSessionModelIsolated,
  saveGlobalThinkingLevel,
} from './settings'
import type {
  ModelEntryDTO,
  ModelListDTO,
  ModelProviderDTO,
  SaveModelInput,
  SelectModelInput,
  SetSessionThinkingInput,
} from '@shared/schemas/settings.schema'
import {
  MODEL_THINKING_LEVEL_VALUES,
  ThinkingLevelSchema,
  type ThinkingLevelValue,
} from '@shared/schemas/settings.schema'
import { LessonError, type ChatConfig } from '../agent/client'

const SETTINGS_ROW_ID = 1
// 旧版配置迁移时的默认思考档位：全部可用
const DEFAULT_THINKING_LEVELS = [...MODEL_THINKING_LEVEL_VALUES]

type ProviderRow = typeof modelProviders.$inferSelect
type EntryRow = typeof modelEntries.$inferSelect

function maskKey(plain: string): string {
  if (!plain) return ''
  return `••••••••${plain.slice(-4)}`
}

// 解析模型配置里的思考档位 JSON 数组，非法内容按空数组处理
function parseThinkingLevels(raw: string): string[] {
  try {
    const value: unknown = JSON.parse(raw || '[]')
    if (!Array.isArray(value)) return []
    return normalizeThinkingLevels(
      value.filter((item): item is string => typeof item === 'string')
    )
  } catch {
    return []
  }
}

// 去空白、去重并按固定顺序排列思考档位
function normalizeThinkingLevels(values: string[]): string[] {
  const set = new Set(values)
  return MODEL_THINKING_LEVEL_VALUES.filter((level) => set.has(level))
}

function toEntryDTO(row: EntryRow): ModelEntryDTO {
  return {
    id: row.id,
    providerId: row.providerId,
    modelId: row.modelId,
    displayName: row.displayName || row.modelId,
    contextWindow: row.contextWindow,
    maxOutputTokens: row.maxOutputTokens,
    supportsReasoning: row.supportsReasoning !== 0,
    supportsVision: row.supportsVision !== 0,
    thinkingLevels: parseThinkingLevels(row.thinkingLevels),
    createdAt: row.createdAt,
  }
}

async function toProviderDTO(row: ProviderRow, models: ModelEntryDTO[]): Promise<ModelProviderDTO> {
  const plain = await decryptKey(row.encryptedApiKey)
  return {
    id: row.id,
    name: row.name,
    apiFormat: row.apiFormat as ModelProviderDTO['apiFormat'],
    baseUrl: row.baseUrl,
    hasApiKey: row.encryptedApiKey.length > 0,
    apiKeyMasked: maskKey(plain),
    createdAt: row.createdAt,
    models,
  }
}

interface CurrentSelection {
  entryId: string
  modelId: string
}

// 当前选择：entryId 为 model_entries.id，modelId 为模型 ID
function readCurrentSelection(): CurrentSelection {
  const row = getDb().select().from(appSettings).where(eq(appSettings.id, SETTINGS_ROW_ID)).get()
  return { entryId: row?.currentModelId ?? '', modelId: row?.currentModelName ?? '' }
}

function writeCurrentSelection(entryId: string, modelId: string): void {
  const existing = getDb().select().from(appSettings).where(eq(appSettings.id, SETTINGS_ROW_ID)).get()
  if (existing) {
    getDb()
      .update(appSettings)
      .set({ currentModelId: entryId, currentModelName: modelId })
      .where(eq(appSettings.id, SETTINGS_ROW_ID))
      .run()
    return
  }
  getDb()
    .insert(appSettings)
    .values({ id: SETTINGS_ROW_ID, currentModelId: entryId, currentModelName: modelId })
    .run()
}

// 全部模型配置（按接口、模型创建时间升序）
function listEntriesOrdered(): EntryRow[] {
  const providers = getDb().select().from(modelProviders).orderBy(asc(modelProviders.createdAt)).all()
  const entries = getDb().select().from(modelEntries).orderBy(asc(modelEntries.createdAt)).all()
  const order = new Map(providers.map((row, index) => [row.id, index]))
  return [...entries].sort((a, b) => {
    const pa = order.get(a.providerId) ?? Number.MAX_SAFE_INTEGER
    const pb = order.get(b.providerId) ?? Number.MAX_SAFE_INTEGER
    return pa === pb ? a.createdAt - b.createdAt : pa - pb
  })
}

// 校验当前选择是否有效，无效时回落到第一个模型配置
function pickValidSelection(entries = listEntriesOrdered()): CurrentSelection {
  const current = readCurrentSelection()
  const matched = entries.find((row) => row.id === current.entryId)
  if (matched) return { entryId: matched.id, modelId: matched.modelId }
  const first = entries[0]
  if (!first) {
    if (current.entryId || current.modelId) writeCurrentSelection('', '')
    return { entryId: '', modelId: '' }
  }
  const next = { entryId: first.id, modelId: first.modelId }
  writeCurrentSelection(next.entryId, next.modelId)
  return next
}

// 全局思考等级（设置页「Agent」或开关关闭时的对话框选择写入）
function readGlobalThinkingLevel(): ThinkingLevelValue {
  return getAgentSettings().thinkingLevel
}

// 按会话解析思考等级：开关关闭一律用全局值；开关打开时用会话保存的档位，未设置（空串）回落全局
export function resolveSessionThinkingLevel(sessionId?: string | null): ThinkingLevelValue {
  const globalLevel = readGlobalThinkingLevel()
  if (!sessionId || !getSessionModelIsolated()) return globalLevel
  const row = getDb()
    .select({ thinkingLevel: learningSessions.thinkingLevel })
    .from(learningSessions)
    .where(eq(learningSessions.id, sessionId))
    .get()
  const parsed = ThinkingLevelSchema.safeParse(row?.thinkingLevel ?? '')
  return parsed.success ? parsed.data : globalLevel
}

// 启动时迁移旧版数据：models 表（一条接口挂多个模型名）拆成 model_providers + model_entries；
// 更早的 app_settings 单条模型列也走同一套迁移
export function ensureDefaultModels(): void {
  const db = getDb()
  const providerCount = db.select().from(modelProviders).all().length
  if (providerCount === 0) {
    migrateLegacyModels()
  }
  const entries = listEntriesOrdered()
  if (entries.length > 0) {
    pickValidSelection(entries)
  }
}

function migrateLegacyModels(): void {
  const db = getDb()
  // 旧版 models 表数据（新库没有该表时跳过）
  let legacyRows: {
    id: string
    name: string
    base_url: string
    encrypted_api_key: string
    model_names: string
    context_window: number
    created_at: number
  }[] = []
  try {
    legacyRows = db.all('select id, name, base_url, encrypted_api_key, model_names, context_window, created_at from models order by created_at asc')
  } catch {
    legacyRows = []
  }
  if (legacyRows.length === 0) {
    // 更早版本：单条配置存在 app_settings 的旧列里
    try {
      const legacy = db.all<{ base_url: string; encrypted_api_key: string; model_name: string; context_window: number }>(
        'select base_url, encrypted_api_key, model_name, context_window from app_settings where id = 1'
      )[0]
      if (legacy && legacy.base_url && legacy.model_name && legacy.encrypted_api_key) {
        legacyRows = [
          {
            id: randomUUID(),
            name: legacy.model_name,
            base_url: legacy.base_url,
            encrypted_api_key: legacy.encrypted_api_key,
            model_names: JSON.stringify([legacy.model_name]),
            context_window: legacy.context_window || 1000000,
            created_at: Date.now(),
          },
        ]
      }
    } catch {
      // 新库没有旧列，忽略
    }
  }
  if (legacyRows.length === 0) return

  const oldSelection = readCurrentSelection()
  let selectedNewEntry: { entryId: string; modelId: string } | null = null
  for (const row of legacyRows) {
    const contextWindow = row.context_window >= 4096 ? row.context_window : 1000000
    db.insert(modelProviders)
      .values({
        id: row.id,
        name: row.name || '默认接口',
        apiFormat: 'openai-completions',
        baseUrl: row.base_url,
        encryptedApiKey: row.encrypted_api_key,
        createdAt: row.created_at,
      })
      .run()
    let names: string[] = []
    try {
      const parsed: unknown = JSON.parse(row.model_names || '[]')
      if (Array.isArray(parsed)) {
        names = parsed.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      }
    } catch {
      names = []
    }
    for (let index = 0; index < names.length; index++) {
      const modelId = names[index]
      const entryId = randomUUID()
      db.insert(modelEntries)
        .values({
          id: entryId,
          providerId: row.id,
          modelId,
          displayName: modelId,
          contextWindow,
          // 沿用旧版按窗口四分之一计算、上限 16384 的输出上限
          maxOutputTokens: Math.min(16384, Math.max(512, Math.floor(contextWindow / 4))),
          supportsReasoning: 1,
          supportsVision: 1,
          thinkingLevels: JSON.stringify(DEFAULT_THINKING_LEVELS),
          createdAt: row.created_at + index,
        })
        .run()
      if (
        !selectedNewEntry &&
        oldSelection.entryId === row.id &&
        (!oldSelection.modelId || oldSelection.modelId === modelId)
      ) {
        selectedNewEntry = { entryId, modelId }
      }
    }
  }
  if (selectedNewEntry) {
    writeCurrentSelection(selectedNewEntry.entryId, selectedNewEntry.modelId)
  } else {
    pickValidSelection()
  }
  migrateSessionSelections()
  // 清掉旧数据来源，避免用户删除全部新配置后重启又被旧表旧列重新迁回
  try {
    db.run('drop table if exists models')
  } catch {
    // 旧表不存在时忽略
  }
  const appSettingsColumns = db.all<{ name: string }>('pragma table_info(app_settings)').map((col) => col.name)
  if (appSettingsColumns.includes('base_url')) {
    db.run(
      "update app_settings set base_url = '', encrypted_api_key = '', model_name = '', context_window = 0 where id = 1"
    )
  }
}

// 会话里保存的旧版 model_id（接口配置 id）映射为新版 model_entries.id，找不到则清空回落全局当前模型
function migrateSessionSelections(): void {
  const db = getDb()
  const sessions = db.select().from(learningSessions).all()
  for (const session of sessions) {
    if (!session.modelId) continue
    const matched = db
      .select()
      .from(modelEntries)
      .where(eq(modelEntries.providerId, session.modelId))
      .all()
      .find((entry) => entry.modelId === session.modelName)
    if (matched) {
      db.update(learningSessions)
        .set({ modelId: matched.id, modelName: matched.modelId })
        .where(eq(learningSessions.id, session.id))
        .run()
    } else {
      db.update(learningSessions)
        .set({ modelId: '', modelName: '' })
        .where(eq(learningSessions.id, session.id))
        .run()
    }
  }
}

// 读取模型列表：sessionId 为空时返回全局值；开关打开时 currentEntryId / currentModelId / thinkingLevel
// 均按该会话保存值解析（解析不到回落全局），保证对话框菜单展示的就是该会话实际生效值
export async function listModels(sessionId?: string | null): Promise<ModelListDTO> {
  const providerRows = getDb().select().from(modelProviders).orderBy(asc(modelProviders.createdAt)).all()
  const entryRows = listEntriesOrdered()
  const providers = await Promise.all(
    providerRows.map((row) =>
      toProviderDTO(
        row,
        entryRows.filter((entry) => entry.providerId === row.id).map(toEntryDTO)
      )
    )
  )
  const sessionModelIsolated = getSessionModelIsolated()
  const current = pickValidSelection(entryRows)
  let currentEntryId = current.entryId
  let currentModelId = current.modelId
  if (sessionModelIsolated && sessionId) {
    const session = getDb()
      .select({ modelId: learningSessions.modelId })
      .from(learningSessions)
      .where(eq(learningSessions.id, sessionId))
      .get()
    if (session?.modelId) {
      try {
        // 与 getSessionModelConfig 同一判定：会话模型可用才展示它，否则回落全局当前值
        const resolved = await resolveByEntryId(session.modelId)
        currentEntryId = resolved.id
        currentModelId = resolved.model
      } catch {
        // 会话选的模型已不可用，回落全局当前值
      }
    }
  }
  return {
    providers,
    currentEntryId,
    currentModelId,
    sessionModelIsolated,
    thinkingLevel: resolveSessionThinkingLevel(sessionId),
  }
}

export async function saveModel(input: SaveModelInput): Promise<ModelProviderDTO> {
  const db = getDb()
  const apiKey = input.apiKey?.trim() ?? ''
  const models = input.models
  if (models.length === 0) throw new Error('至少添加一个模型')
  const seen = new Set<string>()
  for (const item of models) {
    if (seen.has(item.modelId)) throw new Error(`模型 ID 不能重复：${item.modelId}`)
    seen.add(item.modelId)
  }

  const now = Date.now()
  let providerId = input.id ?? ''
  if (input.id) {
    const row = db.select().from(modelProviders).where(eq(modelProviders.id, input.id)).get()
    if (!row) throw new Error('模型接口配置不存在')
    const encryptedApiKey = apiKey ? await encryptKey(apiKey) : row.encryptedApiKey
    db.update(modelProviders)
      .set({
        name: input.name,
        apiFormat: input.apiFormat,
        baseUrl: input.baseUrl,
        encryptedApiKey,
      })
      .where(eq(modelProviders.id, input.id))
      .run()
  } else {
    if (!apiKey) throw new Error('请填写 API Key')
    providerId = randomUUID()
    db.insert(modelProviders)
      .values({
        id: providerId,
        name: input.name,
        apiFormat: input.apiFormat,
        baseUrl: input.baseUrl,
        encryptedApiKey: await encryptKey(apiKey),
        createdAt: now,
      })
      .run()
  }

  const existing = db.select().from(modelEntries).where(eq(modelEntries.providerId, providerId)).all()
  const keepIds = new Set(models.filter((item) => item.id).map((item) => item.id as string))
  // 删除本次保存中被移除的模型配置，并清空指向它们的会话选择
  const removed = existing.filter((row) => !keepIds.has(row.id))
  for (const row of removed) {
    db.delete(modelEntries).where(eq(modelEntries.id, row.id)).run()
    db.update(learningSessions)
      .set({ modelId: '', modelName: '' })
      .where(eq(learningSessions.modelId, row.id))
      .run()
  }
  models.forEach((item, index) => {
    const values = {
      modelId: item.modelId,
      displayName: item.displayName || item.modelId,
      contextWindow: item.contextWindow,
      maxOutputTokens: item.maxOutputTokens,
      supportsReasoning: item.supportsReasoning ? 1 : 0,
      supportsVision: item.supportsVision ? 1 : 0,
      thinkingLevels: JSON.stringify(
        item.supportsReasoning ? normalizeThinkingLevels(item.thinkingLevels) : []
      ),
    }
    const existingRow = item.id ? existing.find((row) => row.id === item.id) : undefined
    if (existingRow) {
      db.update(modelEntries)
        .set(values)
        .where(eq(modelEntries.id, existingRow.id))
        .run()
    } else {
      db.insert(modelEntries)
        .values({
          id: randomUUID(),
          providerId,
          ...values,
          createdAt: now + index,
        })
        .run()
    }
  })

  // 当前选中模型被删除时回落到第一条可用模型
  pickValidSelection()
  const providerRow = db.select().from(modelProviders).where(eq(modelProviders.id, providerId)).get()
  if (!providerRow) throw new Error('保存后读取模型接口配置失败')
  const entries = db
    .select()
    .from(modelEntries)
    .where(eq(modelEntries.providerId, providerId))
    .orderBy(asc(modelEntries.createdAt))
    .all()
  return toProviderDTO(providerRow, entries.map(toEntryDTO))
}

// 删除整条接口配置（含其下全部模型）
export function deleteModel(id: string): void {
  const db = getDb()
  const entries = db.select().from(modelEntries).where(eq(modelEntries.providerId, id)).all()
  for (const entry of entries) {
    db.update(learningSessions)
      .set({ modelId: '', modelName: '' })
      .where(eq(learningSessions.modelId, entry.id))
      .run()
  }
  db.delete(modelEntries).where(eq(modelEntries.providerId, id)).run()
  db.delete(modelProviders).where(eq(modelProviders.id, id)).run()
  pickValidSelection()
}

// 对话框切换模型：开关关闭时只写全局当前模型；开关打开时传了会话只写该会话，
// 没传会话（默认页新会话还未创建）写全局当前模型作为新会话初始值
export function selectModel(input: SelectModelInput): void {
  const entry = getDb().select().from(modelEntries).where(eq(modelEntries.id, input.entryId)).get()
  if (!entry) throw new Error('模型不存在')
  if (getSessionModelIsolated() && input.sessionId) {
    getDb()
      .update(learningSessions)
      .set({ modelId: entry.id, modelName: entry.modelId })
      .where(eq(learningSessions.id, input.sessionId))
      .run()
    return
  }
  writeCurrentSelection(entry.id, entry.modelId)
}

// 对话框切换思考等级：开关打开且传了会话只写该会话；其余情况（开关关闭、或新会话还未创建）写全局
export function setSessionThinkingLevel(input: SetSessionThinkingInput): void {
  if (getSessionModelIsolated() && input.sessionId) {
    getDb()
      .update(learningSessions)
      .set({ thinkingLevel: input.thinkingLevel })
      .where(eq(learningSessions.id, input.sessionId))
      .run()
    return
  }
  saveGlobalThinkingLevel(input.thinkingLevel)
}

// 开关打开时新会话的初始选择：把全局当前模型与全局思考等级复制进会话；
// 开关关闭时返回空值，新会话留空跟随全局
export interface NewSessionModelDefaults {
  // 新会话要保存的模型配置 id（model_entries.id）与模型名
  entryId: string
  modelName: string
  // 新会话要保存的思考等级，空串表示留空跟随全局
  thinkingLevel: string
}

export function getNewSessionModelDefaults(): NewSessionModelDefaults {
  if (!getSessionModelIsolated()) return { entryId: '', modelName: '', thinkingLevel: '' }
  const current = pickValidSelection()
  return {
    entryId: current.entryId,
    modelName: current.modelId,
    thinkingLevel: readGlobalThinkingLevel(),
  }
}

export interface ResolvedModelConfig {
  id: string
  providerId: string
  name: string
  baseUrl: string
  apiKey: string
  apiFormat: string
  model: string
  contextWindow: number
  maxOutputTokens: number
  supportsReasoning: boolean
  supportsVision: boolean
  thinkingLevels: string[]
}

// 按模型配置 id 解析出实际调用参数
async function resolveByEntryId(entryId: string): Promise<ResolvedModelConfig> {
  const entry = getDb().select().from(modelEntries).where(eq(modelEntries.id, entryId)).get()
  if (!entry) throw new Error('MODEL_NOT_CONFIGURED')
  const provider = getDb().select().from(modelProviders).where(eq(modelProviders.id, entry.providerId)).get()
  if (!provider) throw new Error('MODEL_NOT_CONFIGURED')
  const apiKey = await decryptKey(provider.encryptedApiKey)
  if (!provider.baseUrl || !entry.modelId || !apiKey) throw new Error('MODEL_NOT_CONFIGURED')
  return {
    id: entry.id,
    providerId: provider.id,
    name: entry.displayName || entry.modelId,
    baseUrl: provider.baseUrl,
    apiKey,
    apiFormat: provider.apiFormat,
    model: entry.modelId,
    contextWindow: entry.contextWindow >= 4096 ? entry.contextWindow : 1000000,
    maxOutputTokens: entry.maxOutputTokens > 0 ? entry.maxOutputTokens : 100000,
    supportsReasoning: entry.supportsReasoning !== 0,
    supportsVision: entry.supportsVision !== 0,
    thinkingLevels: parseThinkingLevels(entry.thinkingLevels),
  }
}

// 取全局当前模型（未选过则取第一条模型配置）
export async function getCurrentModelConfig(): Promise<ResolvedModelConfig> {
  const entries = listEntriesOrdered()
  const current = pickValidSelection(entries)
  if (current.entryId) {
    try {
      return await resolveByEntryId(current.entryId)
    } catch {
      // 当前模型配置不完整或已删除，回落到第一条
    }
  }
  const first = entries[0]
  if (!first) throw new Error('MODEL_NOT_CONFIGURED')
  return resolveByEntryId(first.id)
}

// 取某个会话使用的模型：开关打开且会话选了可用模型才用会话的，否则用全局当前模型
export async function getSessionModelConfig(sessionId: string): Promise<ResolvedModelConfig> {
  if (getSessionModelIsolated()) {
    const session = getDb().select().from(learningSessions).where(eq(learningSessions.id, sessionId)).get()
    const entryId = session?.modelId ?? ''
    if (entryId) {
      try {
        return await resolveByEntryId(entryId)
      } catch {
        // 会话选的模型已不可用，回落全局当前模型
      }
    }
  }
  return getCurrentModelConfig()
}

// 组装主对话/学习流程共用的 ChatConfig（thinkingLevel 为本次调用要使用的思考等级）
function toChatConfig(model: ResolvedModelConfig, thinkingLevel: ThinkingLevelValue): ChatConfig {
  return {
    baseUrl: model.baseUrl,
    apiKey: model.apiKey,
    apiFormat: model.apiFormat,
    model: model.model,
    displayName: model.name,
    contextWindow: model.contextWindow,
    maxOutputTokens: model.maxOutputTokens,
    supportsReasoning: model.supportsReasoning,
    supportsVision: model.supportsVision,
    thinkingLevels: model.thinkingLevels,
    thinkingLevel,
  }
}

// 主对话调用配置：取全局当前模型与全局思考等级
export async function loadChatConfig(): Promise<ChatConfig> {
  try {
    return toChatConfig(await getCurrentModelConfig(), readGlobalThinkingLevel())
  } catch {
    throw new LessonError('NOT_CONFIGURED', '请先在设置中配置模型（接口地址、API Key 与模型名称）')
  }
}

// 普通对话按会话取配置：模型与思考等级都按该会话解析（开关关闭时均为全局值）
export async function loadChatConfigForSession(sessionId: string): Promise<ChatConfig> {
  try {
    return toChatConfig(
      await getSessionModelConfig(sessionId),
      resolveSessionThinkingLevel(sessionId)
    )
  } catch {
    throw new LessonError('NOT_CONFIGURED', '请先在设置中配置模型（接口地址、API Key 与模型名称）')
  }
}

// 读取已保存接口配置的明文密钥（编辑表单留空或测试/获取模型列表时复用）
export async function getProviderApiKey(providerId: string): Promise<string> {
  if (!providerId) return ''
  const row = getDb().select().from(modelProviders).where(eq(modelProviders.id, providerId)).get()
  if (!row) return ''
  return decryptKey(row.encryptedApiKey)
}
