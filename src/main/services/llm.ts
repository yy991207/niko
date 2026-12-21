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
    if (err instanceof LessonError) {
      switch (err.code) {
        case 'INVALID_API_KEY':
          return { ok: false, message: 'API Key 无效或没有访问权限，请检查设置' }
        case 'INSUFFICIENT_BALANCE':
          return { ok: false, message: '账户余额不足或请求被限流，请检查账户状态' }
        case 'TIMEOUT':
          return { ok: false, message: '请求超时，请检查网络或接口地址' }
        case 'NETWORK_ERROR':
          return { ok: false, message: '网络请求失败，请检查接口地址与网络连接' }
        default:
          return { ok: false, message: '接口地址或模型名称不正确，请检查设置' }
      }
    }
    return { ok: false, message: '网络请求失败，请检查接口地址与网络连接' }
  }
}
