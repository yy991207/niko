import {
  MODEL_THINKING_LEVEL_VALUES,
  type FetchModelListInput,
  type FetchModelListResult,
  type TestConnectionInput,
} from '@shared/schemas/settings.schema'
import { resolveProviderBaseUrl, completeText, LessonError, type ChatConfig } from '../agent/client'
import { getProviderApiKey } from './models'

// 测试连通性同样走 Pi Agent：发一句最短问候，能正常返回即说明地址、Key、模型可用
export async function testConnection(
  input: TestConnectionInput
): Promise<{ ok: boolean; message: string }> {
  let apiKey = input.apiKey?.trim() ?? ''
  if (!apiKey && input.providerId) {
    // 编辑已有接口时密钥留空：用该接口已保存的密钥测试
    try {
      apiKey = await getProviderApiKey(input.providerId)
    } catch {
      apiKey = ''
    }
  }
  if (!apiKey) {
    return { ok: false, message: '请先填写 API Key' }
  }
  const thinkingLevels = MODEL_THINKING_LEVEL_VALUES.filter((level) => input.thinkingLevels.includes(level))
  const config: ChatConfig = {
    baseUrl: input.baseUrl,
    apiKey,
    apiFormat: input.apiFormat,
    model: input.modelName,
    contextWindow: input.contextWindow,
    maxOutputTokens: input.maxOutputTokens,
    supportsReasoning: input.supportsReasoning,
    supportsVision: false,
    thinkingLevels: input.supportsReasoning ? thinkingLevels : [],
  }
  try {
    await completeText(config, [{ role: 'user', content: '你好' }], { timeoutMs: 15000 })
    return { ok: true, message: '连接成功，模型接口可用' }
  } catch (err) {
    // LessonError 已带上按错误码映射好的中文提示，直接透传避免重复维护文案
    if (err instanceof LessonError) {
      return { ok: false, message: err.message }
    }
    return { ok: false, message: '网络请求失败，请检查接口地址与网络连接' }
  }
}

// 从接口的 /models 拉取可用模型 ID 列表（仅支持 OpenAI 兼容与 Anthropic 风格接口）
export async function fetchAvailableModels(
  input: FetchModelListInput
): Promise<FetchModelListResult> {
  let apiKey = input.apiKey?.trim() ?? ''
  if (!apiKey && input.providerId) {
    try {
      apiKey = await getProviderApiKey(input.providerId)
    } catch {
      apiKey = ''
    }
  }
  if (!apiKey) throw new Error('请先填写 API Key')
  if (
    input.apiFormat !== 'openai-completions' &&
    input.apiFormat !== 'openai-responses' &&
    input.apiFormat !== 'anthropic-messages'
  ) {
    throw new Error('该接口格式暂不支持自动获取模型列表，请手动添加模型')
  }
  let baseUrl = resolveProviderBaseUrl(input.baseUrl, input.apiFormat)
  const headers: Record<string, string> = { Authorization: `Bearer ${apiKey}` }
  if (input.apiFormat === 'anthropic-messages') {
    // Anthropic 的模型列表接口带版本前缀，并使用 x-api-key 与 anthropic-version 头
    if (!/\/v\d+[a-z]*$/i.test(baseUrl)) baseUrl = `${baseUrl}/v1`
    headers['x-api-key'] = apiKey
    headers['anthropic-version'] = '2023-06-01'
    delete headers.Authorization
  }
  let response: Response
  try {
    response = await fetch(`${baseUrl}/models`, {
      headers,
      signal: AbortSignal.timeout(15000),
    })
  } catch {
    throw new Error('获取模型列表失败，请检查接口地址与网络连接')
  }
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new Error('API Key 无效或没有访问权限')
    }
    if (response.status === 404) {
      throw new Error('接口不支持自动获取模型列表，请手动添加模型')
    }
    throw new Error(`获取模型列表失败（HTTP ${response.status}）`)
  }
  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    throw new Error('接口返回的模型列表格式无法解析')
  }
  const rawList =
    payload && typeof payload === 'object'
      ? (payload as { data?: unknown; models?: unknown }).data ??
        (payload as { data?: unknown; models?: unknown }).models
      : undefined
  if (!Array.isArray(rawList)) throw new Error('接口返回的模型列表格式无法解析')
  const ids = new Set<string>()
  for (const item of rawList) {
    const id =
      typeof item === 'string'
        ? item
        : item && typeof item === 'object' && typeof (item as { id?: unknown }).id === 'string'
          ? (item as { id: string }).id
          : ''
    if (id.trim()) ids.add(id.trim())
  }
  return { models: [...ids].sort() }
}
