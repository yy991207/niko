import { randomUUID } from 'node:crypto'
import { asc, eq } from 'drizzle-orm'
import { getDb } from '../database'
import { appSettings, learningSessions, models } from '../database/schema'
import { decryptKey, encryptKey } from './settings'
import type {
  ModelDTO,
  ModelListDTO,
  SaveModelInput,
  SelectModelInput,
} from '@shared/schemas/settings.schema'
import { LessonError, type ChatConfig } from '../agent/client'

const SETTINGS_ROW_ID = 1

function maskKey(plain: string): string {
  if (!plain) return ''
  return `••••••••${plain.slice(-4)}`
}

// 解析配置里的模型名 JSON 数组，非法内容按空数组处理
function parseModelNames(raw: string): string[] {
  try {
    const value: unknown = JSON.parse(raw || '[]')
    if (!Array.isArray(value)) return []
    return value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
  } catch {
    return []
  }
}

// 去空白并去重，保持用户输入顺序
function normalizeModelNames(names: string[]): string[] {
  const result: string[] = []
  for (const name of names) {
    const trimmed = name.trim()
    if (trimmed && !result.includes(trimmed)) result.push(trimmed)
  }
  return result
}

async function toDTO(row: typeof models.$inferSelect): Promise<ModelDTO> {
  const plain = await decryptKey(row.encryptedApiKey)
  return {
    id: row.id,
    name: row.name,
    baseUrl: row.baseUrl,
    modelNames: parseModelNames(row.modelNames),
    contextWindow: row.contextWindow,
    hasApiKey: row.encryptedApiKey.length > 0,
    apiKeyMasked: maskKey(plain),
    createdAt: row.createdAt,
  }
}

interface CurrentSelection {
  id: string
  name: string
}

function readCurrentSelection(): CurrentSelection {
  const row = getDb().select().from(appSettings).where(eq(appSettings.id, SETTINGS_ROW_ID)).get()
  return { id: row?.currentModelId ?? '', name: row?.currentModelName ?? '' }
}

function writeCurrentSelection(modelId: string, modelName: string): void {
  const existing = getDb().select().from(appSettings).where(eq(appSettings.id, SETTINGS_ROW_ID)).get()
  if (existing) {
    getDb()
      .update(appSettings)
      .set({ currentModelId: modelId, currentModelName: modelName })
      .where(eq(appSettings.id, SETTINGS_ROW_ID))
      .run()
    return
  }
  getDb()
    .insert(appSettings)
    .values({ id: SETTINGS_ROW_ID, currentModelId: modelId, currentModelName: modelName })
    .run()
}

// 校验「配置 id + 模型名」是否有效，无效时回落到第一条配置的第一个模型
function pickValidSelection(rows: (typeof models.$inferSelect)[]): CurrentSelection {
  const current = readCurrentSelection()
  const matched = rows.find((row) => row.id === current.id)
  const names = matched ? parseModelNames(matched.modelNames) : []
  if (matched && names.includes(current.name)) {
    return { id: matched.id, name: current.name }
  }
  const first = rows[0]
  const firstName = first ? parseModelNames(first.modelNames)[0] : ''
  if (!first || !firstName) return { id: '', name: '' }
  const next = { id: first.id, name: firstName }
  writeCurrentSelection(next.id, next.name)
  return next
}

// 启动时把旧版单条大模型配置（app_settings.base_url / encrypted_api_key / model_name）迁移成 models 表的一条记录
export function ensureDefaultModels(): void {
  const db = getDb()
  const existing = db.select().from(models).all()
  if (existing.length === 0) {
    try {
      // 旧列已不在 schema 里，用原生 SQL 读；新库没有这些列时直接跳过
      const legacy = db.all<{ base_url: string; encrypted_api_key: string; model_name: string; context_window: number }>(
        'select base_url, encrypted_api_key, model_name, context_window from app_settings where id = 1'
      )[0]
      if (legacy && legacy.base_url && legacy.model_name && legacy.encrypted_api_key) {
        db.insert(models)
          .values({
            id: randomUUID(),
            name: legacy.model_name,
            baseUrl: legacy.base_url,
            encryptedApiKey: legacy.encrypted_api_key,
            modelNames: JSON.stringify([legacy.model_name]),
            contextWindow: legacy.context_window && legacy.context_window >= 4096 ? legacy.context_window : 128000,
            createdAt: Date.now(),
          })
          .run()
      }
    } catch {
      // 新库没有旧列，忽略
    }
  }
  const all = db.select().from(models).orderBy(asc(models.createdAt)).all()
  if (all.length > 0) {
    // 旧版只存了 current_model_id，补上该配置下的第一个模型名，避免重置到第一条配置
    const current = readCurrentSelection()
    if (current.id && !current.name) {
      const matched = all.find((row) => row.id === current.id)
      const firstName = matched ? parseModelNames(matched.modelNames)[0] : ''
      if (firstName) writeCurrentSelection(current.id, firstName)
    }
    pickValidSelection(all)
  }
}

export async function listModels(): Promise<ModelListDTO> {
  const rows = getDb().select().from(models).orderBy(asc(models.createdAt)).all()
  const list = await Promise.all(rows.map((row) => toDTO(row)))
  const current = pickValidSelection(rows)
  return { models: list, currentModelId: current.id, currentModelName: current.name }
}

export async function saveModel(input: SaveModelInput): Promise<ModelDTO> {
  const db = getDb()
  const apiKey = input.apiKey?.trim() ?? ''
  const modelNames = normalizeModelNames(input.modelNames)
  if (modelNames.length === 0) throw new Error('至少填写一个模型名称')
  const modelNamesJson = JSON.stringify(modelNames)
  if (input.id) {
    const row = db.select().from(models).where(eq(models.id, input.id)).get()
    if (!row) throw new Error('模型配置不存在')
    const encryptedApiKey = apiKey ? await encryptKey(apiKey) : row.encryptedApiKey
    db.update(models)
      .set({
        name: input.name,
        baseUrl: input.baseUrl,
        modelNames: modelNamesJson,
        contextWindow: input.contextWindow,
        encryptedApiKey,
      })
      .where(eq(models.id, input.id))
      .run()
    // 当前选中的模型名被删掉时，改选该配置下的第一个模型
    const current = readCurrentSelection()
    if (current.id === input.id && !modelNames.includes(current.name)) {
      writeCurrentSelection(input.id, modelNames[0])
    }
    return toDTO({
      ...row,
      name: input.name,
      baseUrl: input.baseUrl,
      modelNames: modelNamesJson,
      contextWindow: input.contextWindow,
      encryptedApiKey,
    })
  }
  if (!apiKey) throw new Error('请填写 API Key')
  const row = {
    id: randomUUID(),
    name: input.name,
    baseUrl: input.baseUrl,
    encryptedApiKey: await encryptKey(apiKey),
    modelNames: modelNamesJson,
    contextWindow: input.contextWindow,
    createdAt: Date.now(),
  }
  db.insert(models).values(row).run()
  const current = readCurrentSelection()
  if (!current.id) writeCurrentSelection(row.id, modelNames[0])
  return toDTO(row)
}

export function deleteModel(id: string): void {
  const db = getDb()
  db.delete(models).where(eq(models.id, id)).run()
  if (readCurrentSelection().id === id) {
    const next = db.select().from(models).orderBy(asc(models.createdAt)).get()
    const nextName = next ? (parseModelNames(next.modelNames)[0] ?? '') : ''
    writeCurrentSelection(next?.id ?? '', nextName)
  }
  // 该配置被删后，指向它的会话回落到全局当前模型
  db.update(learningSessions)
    .set({ modelId: '', modelName: '' })
    .where(eq(learningSessions.modelId, id))
    .run()
}

// 对话框切换模型：记住到会话（可选）并更新全局当前模型
export function selectModel(input: SelectModelInput): void {
  const row = getDb().select().from(models).where(eq(models.id, input.modelId)).get()
  if (!row || !parseModelNames(row.modelNames).includes(input.modelName)) {
    throw new Error('模型不存在')
  }
  writeCurrentSelection(row.id, input.modelName)
  if (input.sessionId) {
    getDb()
      .update(learningSessions)
      .set({ modelId: row.id, modelName: input.modelName })
      .where(eq(learningSessions.id, input.sessionId))
      .run()
  }
}

export interface ResolvedModelConfig {
  id: string
  name: string
  baseUrl: string
  apiKey: string
  model: string
  contextWindow: number
}

// 按「配置 id + 模型名」解析出实际调用参数
async function resolveById(modelId: string, modelName: string): Promise<ResolvedModelConfig> {
  const row = getDb().select().from(models).where(eq(models.id, modelId)).get()
  if (!row) throw new Error('MODEL_NOT_CONFIGURED')
  const names = parseModelNames(row.modelNames)
  const target = modelName && names.includes(modelName) ? modelName : names[0]
  const apiKey = await decryptKey(row.encryptedApiKey)
  if (!row.baseUrl || !target || !apiKey) throw new Error('MODEL_NOT_CONFIGURED')
  return {
    id: row.id,
    name: row.name,
    baseUrl: row.baseUrl,
    apiKey,
    model: target,
    contextWindow: row.contextWindow >= 4096 ? row.contextWindow : 128000,
  }
}

// 取全局当前模型（未选过则取第一条配置的第一个模型）
export async function getCurrentModelConfig(): Promise<ResolvedModelConfig> {
  const rows = getDb().select().from(models).orderBy(asc(models.createdAt)).all()
  const current = pickValidSelection(rows)
  if (current.id && current.name) {
    try {
      return await resolveById(current.id, current.name)
    } catch {
      // 当前模型已删除或配置不全，回落到第一条
    }
  }
  const first = rows[0]
  if (!first) throw new Error('MODEL_NOT_CONFIGURED')
  const firstName = parseModelNames(first.modelNames)[0] ?? ''
  return resolveById(first.id, firstName)
}

// 取某个会话使用的模型：会话选了就用会话的，否则用全局当前模型
export async function getSessionModelConfig(sessionId: string): Promise<ResolvedModelConfig> {
  const session = getDb().select().from(learningSessions).where(eq(learningSessions.id, sessionId)).get()
  const modelId = session?.modelId ?? ''
  const modelName = session?.modelName ?? ''
  if (modelId && modelName) {
    try {
      return await resolveById(modelId, modelName)
    } catch {
      // 会话选的模型已不可用，回落全局当前模型
    }
  }
  return getCurrentModelConfig()
}

// 主对话调用配置：取全局当前模型
export async function loadChatConfig(): Promise<ChatConfig> {
  try {
    const model = await getCurrentModelConfig()
    return {
      baseUrl: model.baseUrl,
      apiKey: model.apiKey,
      model: model.model,
      contextWindow: model.contextWindow,
    }
  } catch {
    throw new LessonError('NOT_CONFIGURED', '请先在设置中配置模型（接口地址、API Key 与模型名称）')
  }
}

// 普通对话按会话选中的模型取配置（会话没选则用全局当前模型）
export async function loadChatConfigForSession(sessionId: string): Promise<ChatConfig> {
  try {
    const model = await getSessionModelConfig(sessionId)
    return {
      baseUrl: model.baseUrl,
      apiKey: model.apiKey,
      model: model.model,
      contextWindow: model.contextWindow,
    }
  } catch {
    throw new LessonError('NOT_CONFIGURED', '请先在设置中配置模型（接口地址、API Key 与模型名称）')
  }
}
