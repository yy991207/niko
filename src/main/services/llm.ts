import type { TestConnectionInput } from '@shared/schemas/settings.schema'
import { getPlainApiKey } from './settings'

// 兼容各家 OpenAI 兼容接口：base 带版本号路径则直接拼 /chat/completions，否则补 /v1
export function resolveChatCompletionsUrl(baseUrl: string): string {
  const base = baseUrl.trim().replace(/\/+$/, '')
  if (/\/chat\/completions$/.test(base)) return base
  if (/\/v\d+[a-z]*$/i.test(base)) return `${base}/chat/completions`
  return `${base}/v1/chat/completions`
}

function describeHttpError(status: number, bodyText: string): string {
  if (status === 401 || status === 403) {
    return 'API Key 无效或没有访问权限，请检查设置'
  }
  if (status === 402 || status === 429) {
    return '账户余额不足或请求被限流，请检查账户状态'
  }
  if (status === 404) {
    return '接口地址或模型名称不正确，请检查设置'
  }
  const brief = bodyText.slice(0, 120)
  return `模型接口返回错误（${status}）${brief ? '：' + brief : ''}`
}

export async function testConnection(
  input: TestConnectionInput
): Promise<{ ok: boolean; message: string }> {
  const apiKey = input.apiKey?.trim() || (await getPlainApiKey())
  if (!apiKey) {
    return { ok: false, message: '请先填写 API Key' }
  }
  const url = resolveChatCompletionsUrl(input.baseUrl)
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: input.modelName,
        messages: [{ role: 'user', content: '你好' }],
        max_tokens: 1,
        stream: false,
      }),
      signal: AbortSignal.timeout(15000),
    })
    if (!res.ok) {
      const bodyText = await res.text().catch(() => '')
      return { ok: false, message: describeHttpError(res.status, bodyText) }
    }
    return { ok: true, message: '连接成功，模型接口可用' }
  } catch (err) {
    if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
      return { ok: false, message: '请求超时，请检查网络或接口地址' }
    }
    return { ok: false, message: '网络请求失败，请检查接口地址与网络连接' }
  }
}
