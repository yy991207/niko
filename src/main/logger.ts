import { app } from 'electron'
import { existsSync, mkdirSync, statSync } from 'node:fs'
import { appendFile, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'

type LogLevel = 'INFO' | 'WARN' | 'ERROR'

let logFilePath = ''
let logDir = ''

// 单份日志最大 5MB，最多保留 3 份历史文件（app.log + app.log.1 ~ app.log.3）
const MAX_LOG_BYTES = 5 * 1024 * 1024
const MAX_LOG_FILES = 3

// 异步写日志队列：主进程里不阻塞事件循环（原来每条日志都 statSync + appendFileSync）
let pending: string[] = []
let writing = false
let sizeBytes = 0

// 敏感信息脱敏：API Key、Authorization、密码与令牌不得写入日志
function redact(text: string): string {
  return text
    .replace(/\bsk-[A-Za-z0-9_-]{6,}\b/g, 'sk-***')
    .replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, '$1***')
    .replace(
      /("?(?:api[_-]?key|authorization|password|passwordHash|passwordSalt|encryptedApiKey|token|ws_token)"?\s*[:=]\s*"?)([^",\s}]+)/gi,
      '$1***'
    )
}

function formatDetail(detail: unknown): string {
  if (detail === undefined) return ''
  if (detail instanceof Error) {
    return ` ${detail.message}${detail.stack ? '\n' + detail.stack : ''}`
  }
  if (typeof detail === 'string') return ` ${detail}`
  try {
    return ` ${JSON.stringify(detail)}`
  } catch {
    return ` ${String(detail)}`
  }
}

// 日志按体积滚动（异步，不阻塞主进程）
async function rotateAsync(): Promise<void> {
  if (!logFilePath) return
  try {
    const oldest = `${logFilePath}.${MAX_LOG_FILES}`
    if (existsSync(oldest)) await rm(oldest, { force: true })
    for (let i = MAX_LOG_FILES - 1; i >= 1; i--) {
      const from = `${logFilePath}.${i}`
      const to = `${logFilePath}.${i + 1}`
      if (existsSync(from)) await rename(from, to)
    }
    if (existsSync(logFilePath)) await rename(logFilePath, `${logFilePath}.1`)
  } catch {
    // 滚动失败不影响写日志
  }
}

async function flushQueue(): Promise<void> {
  if (writing) return
  writing = true
  try {
    while (pending.length > 0) {
      const chunk = pending.join('')
      pending = []
      const chunkBytes = Buffer.byteLength(chunk)
      if (sizeBytes + chunkBytes > MAX_LOG_BYTES) {
        await rotateAsync()
        sizeBytes = 0
      }
      await appendFile(logFilePath, chunk, 'utf-8')
      sizeBytes += chunkBytes
    }
  } catch {
    // 写日志失败不影响主流程
  } finally {
    writing = false
    if (pending.length > 0) void flushQueue()
  }
}

function write(level: LogLevel, scope: string, message: string, detail?: unknown): void {
  const line = redact(
    `[${new Date().toISOString()}] [${level}] [${scope}] ${message}${formatDetail(detail)}`
  )
  if (level === 'ERROR') {
    console.error(line)
  } else if (level === 'WARN') {
    console.warn(line)
  } else {
    console.log(line)
  }
  if (!logFilePath) return
  pending.push(line + '\n')
  if (!writing) void flushQueue()
}

export function initLogger(): string {
  // 日志放在项目目录（开发时为项目根目录下的 logs 目录）
  logDir = join(app.getAppPath(), 'logs')
  mkdirSync(logDir, { recursive: true })
  logFilePath = join(logDir, 'app.log')
  try {
    sizeBytes = existsSync(logFilePath) ? statSync(logFilePath).size : 0
  } catch {
    sizeBytes = 0
  }
  write('INFO', 'App', `日志初始化完成，日志文件：${logFilePath}`)
  return logFilePath
}

export const logger = {
  info: (scope: string, message: string, detail?: unknown) => write('INFO', scope, message, detail),
  warn: (scope: string, message: string, detail?: unknown) => write('WARN', scope, message, detail),
  error: (scope: string, message: string, detail?: unknown) =>
    write('ERROR', scope, message, detail),
}
