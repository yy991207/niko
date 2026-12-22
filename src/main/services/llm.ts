import type { TestConnectionInput } from '@shared/schemas/settings.schema'
import { getPlainApiKey } from './settings'
import { completeText, LessonError } from '../agent/client'

// 测试连通性同样走 Pi Agent：发一句最短问候，能正常返回即说明地址、Key、模型可用
export async function testConnection(
  input: TestConnectionInput
): Promise<{ ok: boolean; message: string }> {
  const apiKey = input.apiKey?.trim() || (await getPlainApiKey())
  if (!apiKey) {
    return { ok: false, message: '请先填写 API Key' }
  }
  try {
    await completeText(
      { baseUrl: input.baseUrl, apiKey, model: input.modelName },
      [{ role: 'user', content: '你好' }],
      { timeoutMs: 15000 }
    )
    return { ok: true, message: '连接成功，模型接口可用' }
  } catch (err) {
    // LessonError 已带上按错误码映射好的中文提示，直接透传避免重复维护文案
    if (err instanceof LessonError) {
      return { ok: false, message: err.message }
    }
    return { ok: false, message: '网络请求失败，请检查接口地址与网络连接' }
  }
}
