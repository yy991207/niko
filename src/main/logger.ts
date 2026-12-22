import { app } from 'electron'
import { appendFileSync, existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'

type LogLevel = 'INFO' | 'WARN' | 'ERROR'

let logFilePath = ''
let logDir = ''

// 单份日志最大 5MB，最多保留 3 份历史文件（app.log + app.log.1 ~ app.log.3）
const MAX_LOG_BYTES = 5 * 1024 * 1024
const MAX_LOG_FILES = 3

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

// 日志按体积滚动，避免长期运行无限增长
function rotateIfNeeded(): void {
  if (!logFilePath || !logDir) return
  try {
    if (!existsSync(logFilePath)) return
    if (statSync(logFilePath).size < MAX_LOG_BYTES) return
    // 删除最旧一份，其余依次后移
    const oldest = `${logFilePath}.${MAX_LOG_FILES}`
    if (existsSync(oldest)) rmSync(oldest, { force: true })
    for (let i = MAX_LOG_FILES - 1; i >= 1; i--) {
      const from = `${logFilePath}.${i}`
      const to = `${logFilePath}.${i + 1}`
      if (existsSync(from)) renameSync(from, to)
    }
    renameSync(logFilePath, `${logFilePath}.1`)
  } catch {
    // 滚动失败不影响写日志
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
  if (logFilePath) {
    try {
      rotateIfNeeded()
      appendFileSync(logFilePath, line + '\n')
    } catch {
      // 写日志失败不影响主流程
    }
  }
}

export function initLogger(): string {
  // 日志放在项目目录（开发时为项目根目录 D:AI-Tutorlogs）
  logDir = join(app.getAppPath(), 'logs')
  mkdirSync(logDir, { recursive: true })
  logFilePath = join(logDir, 'app.log')
  write('INFO', 'App', `日志初始化完成，日志文件：${logFilePath}`)
  return logFilePath
}

export function getLogFilePath(): string {
  return logFilePath
}

export const logger = {
  info: (scope: string, message: string, detail?: unknown) => write('INFO', scope, message, detail),
  warn: (scope: string, message: string, detail?: unknown) => write('WARN', scope, message, detail),
  error: (scope: string, message: string, detail?: unknown) =>
    write('ERROR', scope, message, detail),
}
