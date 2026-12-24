import type { TestConnectionInput } from '@shared/schemas/settings.schema'
import { getCurrentModelConfig } from './models'
import { completeText, LessonError } from '../agent/client'

// 测试连通性同样走 Pi Agent：发一句最短问候，能正常返回即说明地址、Key、模型可用
export async function testConnection(
  input: TestConnectionInput
): Promise<{ ok: boolean; message: string }> {
  let apiKey = input.apiKey?.trim() ?? ''
  if (!apiKey) {
    // 编辑已有模型时密钥留空：用当前模型的密钥测试
    try {
      apiKey = (await getCurrentModelConfig()).apiKey
    } catch {
      apiKey = ''
    }
  }
  if (!apiKey) {
    return { ok: false, message: '请先填写 API Key' }
  }
  try {
    await completeText(
      { baseUrl: input.baseUrl, apiKey, model: input.modelName, contextWindow: 128000 },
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
