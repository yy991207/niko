import type { ToolDefinition } from '@earendil-works/pi-coding-agent'
import { app } from 'electron'
import { spawn } from 'node:child_process'
import { join } from 'node:path'

// office 文件读取工具：调用项目内置 python 环境里的 tools/office/read_office.py 解析 pdf/doc/docx/xls/xlsx/csv 正文
// 工具描述即提示词协议，Pi 会自动把描述注入系统提示；设置页工具开关关闭时不注册该工具
const OFFICE_READ_DESCRIPTION = `读取本机文档文件的正文纯文本（支持 pdf、doc、docx、xls、xlsx、csv）。
当用户消息的附件清单里出现这些格式的文件时，直接调用本工具并传入清单中给出的文件绝对路径，不要自己编写 python 脚本。

参数：
- path：文件绝对路径（来自附件清单里的「路径：」内容）

返回：提取出的正文纯文本；文件不存在、格式不支持或解析失败时返回错误原因。`

const parameters = {
  type: 'object',
  properties: {
    path: {
      type: 'string',
      description: '文件绝对路径',
    },
  },
  required: ['path'],
} as never

// 解析内置 python 可执行文件路径：macOS/Linux 为 venv/bin，Windows 为 venv/Scripts
function resolvePythonPath(): string {
  const venvDir = join(app.getAppPath(), 'tools', 'office', 'venv')
  return process.platform === 'win32'
    ? join(venvDir, 'Scripts', 'python.exe')
    : join(venvDir, 'bin', 'python')
}

// 调用 read_office.py 解析文件正文，把 stdout 作为文本结果、stderr 作为失败原因返回给模型
export const officeReadTool: ToolDefinition = {
  name: 'office_read',
  label: 'office文件读写',
  description: OFFICE_READ_DESCRIPTION,
  promptSnippet: '用 office_read 工具读取 pdf/doc/docx/xls/xlsx/csv 附件正文',
  parameters,
  async execute(_toolCallId: string, params: unknown) {
    const { path } = (params ?? {}) as { path?: unknown }
    if (typeof path !== 'string' || !path.trim()) {
      throw new Error('path 必须是非空文件绝对路径')
    }
    const scriptPath = join(app.getAppPath(), 'tools', 'office', 'read_office.py')
    const pythonPath = resolvePythonPath()
    const result = await new Promise<{ code: number; stdout: string; stderr: string }>((resolve, reject) => {
      const child = spawn(pythonPath, [scriptPath, path.trim()], { windowsHide: true })
      let stdout = ''
      let stderr = ''
      child.stdout.on('data', (chunk: Buffer) => {
        stdout += chunk.toString('utf-8')
      })
      child.stderr.on('data', (chunk: Buffer) => {
        stderr += chunk.toString('utf-8')
      })
      child.on('error', (err) => reject(new Error(`启动 office 解析脚本失败（请确认 tools/office/venv 已安装）：${err.message}`)))
      child.on('close', (code) => resolve({ code: code ?? 1, stdout, stderr }))
    })
    const text = result.stdout.trim()
    if (result.code !== 0) {
      return {
        content: [
          {
            type: 'text' as const,
            text: `读取失败：${result.stderr.trim() || '未知错误'}`,
          },
        ],
        details: { path, code: result.code },
      }
    }
    return {
      content: [{ type: 'text' as const, text: text || '（文件已读取，但没有提取到文本）' }],
      details: { path, chars: text.length },
    }
  },
} satisfies ToolDefinition
