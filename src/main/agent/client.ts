import type { LessonErrorCode } from '@shared/schemas/ipc'
import { logger } from '../logger'

export class LessonError extends Error {
  code: LessonErrorCode

  constructor(code: LessonErrorCode, message: string) {
    super(message)
    this.name = 'LessonError'
    this.code = code
  }
}

// 兼容各家 OpenAI 兼容接口：base 带版本号路径则直接拼 /chat/completions，否则补 /v1
export function resolveChatCompletionsUrl(baseUrl: string): string {
  const base = baseUrl.trim().replace(/\/+$/, '')
  if (/\/chat\/completions$/.test(base)) return base
  if (/\/v\d+[a-z]*$/i.test(base)) return `${base}/chat/completions`
  return `${base}/v1/chat/completions`
}

function mapHttpError(status: number, bodyText: string): LessonError {
  if (status === 401 || status === 403) {
    return new LessonError('INVALID_API_KEY', 'API Key 无效或没有访问权限，请前往设置检查')
  }
  if (status === 402 || status === 429) {
    return new LessonError('INSUFFICIENT_BALANCE', '账户余额不足或请求被限流，请检查账户状态')
  }
  const brief = bodyText.slice(0, 120)
  return new LessonError('MODEL_ERROR', `模型接口返回错误（${status}）${brief ? '：' + brief : ''}`)
}

export interface ChatConfig {
  baseUrl: string
  apiKey: string
  model: string
}

interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

// 流式调用 OpenAI 兼容接口，逐段回调正文增量，返回完整正文
export async function streamChat(
  config: ChatConfig,
  messages: ChatMessage[],
  onDelta: (delta: string) => void
): Promise<string> {
  const url = resolveChatCompletionsUrl(config.baseUrl)
  let response: Response
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify({
        model: config.model,
        messages,
        stream: true,
        temperature: 0.4,
      }),
      signal: AbortSignal.timeout(180000),
    })
  } catch (err) {
    logger.error('LLM', '模型接口请求异常', err)
    if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
      throw new LessonError('TIMEOUT', '模型接口请求超时，请检查网络后重试')
    }
    throw new LessonError('NETWORK_ERROR', '网络请求失败，请检查接口地址与网络连接')
  }

  if (!response.ok) {
    const bodyText = await response.text().catch(() => '')
    logger.error('LLM', `模型接口返回 HTTP ${response.status}`, bodyText.slice(0, 300))
    throw mapHttpError(response.status, bodyText)
  }
  if (!response.body) {
    throw new LessonError('MODEL_ERROR', '模型接口未返回内容')
  }

  const reader = response.body.getReader()
  const decoder = new TextDecoder('utf-8')
  let buffer = ''
  let fullText = ''

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      let newlineIndex = buffer.indexOf('\n')
      while (newlineIndex >= 0) {
        const line = buffer.slice(0, newlineIndex).trim()
        buffer = buffer.slice(newlineIndex + 1)
        newlineIndex = buffer.indexOf('\n')
        if (!line.startsWith('data:')) continue
        const data = line.slice(5).trim()
        if (!data || data === '[DONE]') continue
        try {
          const parsed = JSON.parse(data)
          const delta = parsed?.choices?.[0]?.delta
          // 推理模型会先输出 reasoning_content，这里只取最终正文
          const content: string = typeof delta?.content === 'string' ? delta.content : ''
          if (content) {
            fullText += content
            onDelta(content)
          }
        } catch {
          // 忽略无法解析的 SSE 片段
        }
      }
    }
  } catch (err) {
    if (err instanceof LessonError) throw err
    if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
      throw new LessonError('TIMEOUT', '模型接口响应超时，请检查网络后重试')
    }
    throw new LessonError('NETWORK_ERROR', '读取模型返回内容失败，请检查网络连接')
  }

  return fullText
}

// 非流式文本调用：把流式正文收集后返回
export async function completeText(config: ChatConfig, messages: ChatMessage[]): Promise<string> {
  return streamChat(config, messages, () => {})
}

// 从模型输出中提取 JSON（容错处理代码块包裹与前后说明文字）
export function extractJson(raw: string): string {
  let text = raw.trim()
  const fenceMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/i)
  if (fenceMatch) {
    text = fenceMatch[1].trim()
  }
  const arrayStart = text.indexOf('[')
  const objectStart = text.indexOf('{')
  let start = -1
  if (arrayStart >= 0 && (objectStart < 0 || arrayStart < objectStart)) {
    start = arrayStart
  } else if (objectStart >= 0) {
    start = objectStart
  }
  if (start < 0) return text
  const openChar = text[start]
  const closeChar = openChar === '[' ? ']' : '}'
  let depth = 0
  let inString = false
  let escape = false
  for (let i = start; i < text.length; i++) {
    const ch = text[i]
    if (inString) {
      if (escape) escape = false
      else if (ch === '\\') escape = true
      else if (ch === '"') inString = false
      continue
    }
    if (ch === '"') {
      inString = true
    } else if (ch === openChar) {
      depth++
    } else if (ch === closeChar) {
      depth--
      if (depth === 0) {
        return text.slice(start, i + 1)
      }
    }
  }
  return text.slice(start)
}
