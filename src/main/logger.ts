import { app } from 'electron'
import { appendFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

type LogLevel = 'INFO' | 'WARN' | 'ERROR'

let logFilePath = ''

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

function write(level: LogLevel, scope: string, message: string, detail?: unknown): void {
  const line = `[${new Date().toISOString()}] [${level}] [${scope}] ${message}${formatDetail(detail)}`
  if (level === 'ERROR') {
    console.error(line)
  } else if (level === 'WARN') {
    console.warn(line)
  } else {
    console.log(line)
  }
  if (logFilePath) {
    try {
      appendFileSync(logFilePath, line + '\n')
    } catch {
      // 写日志失败不影响主流程
    }
  }
}

export function initLogger(): string {
  // 日志放在项目目录（开发时为项目根目录 D:AI-Tutorlogs）
  const dir = join(app.getAppPath(), 'logs')
  mkdirSync(dir, { recursive: true })
  logFilePath = join(dir, 'app.log')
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
