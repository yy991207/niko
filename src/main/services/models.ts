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

const SETTINGS_ROW_ID = 1

function maskKey(plain: string): string {
  if (!plain) return ''
  return `••••••••${plain.slice(-4)}`
}

async function toDTO(row: typeof models.$inferSelect): Promise<ModelDTO> {
  const plain = await decryptKey(row.encryptedApiKey)
  return {
    id: row.id,
    name: row.name,
    baseUrl: row.baseUrl,
    modelName: row.modelName,
    contextWindow: row.contextWindow,
    hasApiKey: row.encryptedApiKey.length > 0,
    apiKeyMasked: maskKey(plain),
    createdAt: row.createdAt,
  }
}

function readCurrentModelId(): string {
  return (
    getDb().select().from(appSettings).where(eq(appSettings.id, SETTINGS_ROW_ID)).get()?.currentModelId ?? ''
  )
}

function writeCurrentModelId(modelId: string): void {
  const existing = getDb().select().from(appSettings).where(eq(appSettings.id, SETTINGS_ROW_ID)).get()
  if (existing) {
    getDb().update(appSettings).set({ currentModelId: modelId }).where(eq(appSettings.id, SETTINGS_ROW_ID)).run()
    return
  }
  getDb().insert(appSettings).values({ id: SETTINGS_ROW_ID, currentModelId: modelId }).run()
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
            modelName: legacy.model_name,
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
  if (all.length > 0 && !readCurrentModelId()) {
    writeCurrentModelId(all[0].id)
  }
}

export async function listModels(): Promise<ModelListDTO> {
  const rows = getDb().select().from(models).orderBy(asc(models.createdAt)).all()
  const list = await Promise.all(rows.map((row) => toDTO(row)))
  const current = readCurrentModelId()
  const currentModelId = list.some((item) => item.id === current) ? current : (list[0]?.id ?? '')
  return { models: list, currentModelId }
}

export async function saveModel(input: SaveModelInput): Promise<ModelDTO> {
  const db = getDb()
  const apiKey = input.apiKey?.trim() ?? ''
  if (input.id) {
    const row = db.select().from(models).where(eq(models.id, input.id)).get()
    if (!row) throw new Error('模型配置不存在')
    const encryptedApiKey = apiKey ? await encryptKey(apiKey) : row.encryptedApiKey
    db.update(models)
      .set({
        name: input.name,
        baseUrl: input.baseUrl,
        modelName: input.modelName,
        contextWindow: input.contextWindow,
        encryptedApiKey,
      })
      .where(eq(models.id, input.id))
      .run()
    return toDTO({ ...row, name: input.name, baseUrl: input.baseUrl, modelName: input.modelName, contextWindow: input.contextWindow, encryptedApiKey })
  }
  if (!apiKey) throw new Error('请填写 API Key')
  const row = {
    id: randomUUID(),
    name: input.name,
    baseUrl: input.baseUrl,
    encryptedApiKey: await encryptKey(apiKey),
    modelName: input.modelName,
    contextWindow: input.contextWindow,
    createdAt: Date.now(),
  }
  db.insert(models).values(row).run()
  if (!readCurrentModelId()) writeCurrentModelId(row.id)
  return toDTO(row)
}

export function deleteModel(id: string): void {
  const db = getDb()
  db.delete(models).where(eq(models.id, id)).run()
  if (readCurrentModelId() === id) {
    const next = db.select().from(models).orderBy(asc(models.createdAt)).get()
    writeCurrentModelId(next?.id ?? '')
  }
  // 该模型被删后，指向它的会话回落到全局当前模型
  db.update(learningSessions).set({ modelId: '' }).where(eq(learningSessions.modelId, id)).run()
}

// 对话框切换模型：记住到会话（可选）并更新全局当前模型
export function selectModel(input: SelectModelInput): void {
  const row = getDb().select().from(models).where(eq(models.id, input.modelId)).get()
  if (!row) throw new Error('模型不存在')
  writeCurrentModelId(row.id)
  if (input.sessionId) {
    getDb().update(learningSessions).set({ modelId: row.id }).where(eq(learningSessions.id, input.sessionId)).run()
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

async function resolveById(modelId: string): Promise<ResolvedModelConfig> {
  const row = getDb().select().from(models).where(eq(models.id, modelId)).get()
  if (!row) throw new Error('MODEL_NOT_CONFIGURED')
  const apiKey = await decryptKey(row.encryptedApiKey)
  if (!row.baseUrl || !row.modelName || !apiKey) throw new Error('MODEL_NOT_CONFIGURED')
  return {
    id: row.id,
    name: row.name,
    baseUrl: row.baseUrl,
    apiKey,
    model: row.modelName,
    contextWindow: row.contextWindow >= 4096 ? row.contextWindow : 128000,
  }
}

// 取全局当前模型（未选过则取第一条）
export async function getCurrentModelConfig(): Promise<ResolvedModelConfig> {
  const current = readCurrentModelId()
  if (current) {
    try {
      return await resolveById(current)
    } catch {
      // 当前模型已删除或配置不全，回落到第一条
    }
  }
  const first = getDb().select().from(models).orderBy(asc(models.createdAt)).get()
  if (!first) throw new Error('MODEL_NOT_CONFIGURED')
  return resolveById(first.id)
}

// 取某个会话使用的模型：会话选了就用会话的，否则用全局当前模型
export async function getSessionModelConfig(sessionId: string): Promise<ResolvedModelConfig> {
  const session = getDb().select().from(learningSessions).where(eq(learningSessions.id, sessionId)).get()
  const modelId = session?.modelId ?? ''
  if (modelId) {
    try {
      return await resolveById(modelId)
    } catch {
      // 会话选的模型已不可用，回落全局当前模型
    }
  }
  return getCurrentModelConfig()
}
