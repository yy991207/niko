import { app } from 'electron'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { extname, join } from 'node:path'

// 非图片附件的本机绝对路径管理：发送时把文件落到 userData/chat-attachments/<会话 id>/，
// 并生成带「路径 + 读取方式」的附件清单文本，主进程据此把可读方式提示给模型

export interface ChatAttachmentInput {
  name: string
  data_base64: string
}

export interface SavedChatAttachment {
  name: string
  path: string
  sizeLabel: string
}

// 按扩展名给出模型读取该附件的建议方式：文本类用 read 工具，办公/PDF 用 office_read 工具（内置 python 脚本）
function attachmentHint(name: string): string {
  const ext = extname(name).slice(1).toLowerCase()
  if (ext === 'pdf') return '用 office_read 工具读取（python 脚本：pypdf / pdfplumber）'
  if (ext === 'doc' || ext === 'docx') return '用 office_read 工具读取（python 脚本：python-docx）'
  if (ext === 'xls' || ext === 'xlsx' || ext === 'csv') {
    return '用 office_read 工具读取（python 脚本：openpyxl / pandas）'
  }
  if (
    ['md', 'markdown', 'mdx', 'txt', 'log', 'json', 'csv', 'yml', 'yaml', 'xml', 'html', 'css', 'js', 'ts', 'tsx', 'jsx', 'py', 'java', 'c', 'cpp', 'go', 'rs', 'sh', 'sql'].includes(
      ext
    )
  ) {
    return '直接用 read 工具读取'
  }
  return '按文件类型自行选择合适方式读取'
}

// 生成附件清单行：文件名（大小） 路径：绝对路径；读取方式：提示
function formatAttachmentLine(item: SavedChatAttachment): string {
  return `- ${item.name}（${item.sizeLabel}） 路径：${item.path}；读取方式：${attachmentHint(item.name)}`
}

function formatSizeLabel(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

// 清洗文件名：去掉路径分隔符和上级目录，避免写到附件目录之外
function sanitizeFileName(name: string): string {
  const base = name.replace(/[\\/]/g, '_').replace(/\.\.+/g, '_').trim()
  return base.slice(0, 120) || 'attachment'
}

// 保存本轮非图片附件到会话附件目录，同名文件自动加序号避免覆盖
export function saveChatAttachments(
  sessionId: string,
  attachments: ChatAttachmentInput[]
): string {
  const dir = join(app.getPath('userData'), 'chat-attachments', sanitizeFileName(sessionId))
  mkdirSync(dir, { recursive: true })
  const used = new Set<string>()
  const lines: string[] = []
  for (const item of attachments) {
    let fileName = sanitizeFileName(item.name)
    const ext = extname(fileName)
    const stem = fileName.slice(0, fileName.length - ext.length)
    let seq = 1
    while (used.has(fileName)) {
      fileName = `${stem}-${seq}${ext}`
      seq += 1
    }
    used.add(fileName)
    const buffer = Buffer.from(item.data_base64, 'base64')
    const filePath = join(dir, fileName)
    writeFileSync(filePath, buffer)
    lines.push(formatAttachmentLine({ name: item.name, path: filePath, sizeLabel: formatSizeLabel(buffer.length) }))
  }
  return `\n\n[附件]\n${lines.join('\n')}`
}

// 去掉消息末尾的附件清单块，只保留正文（用于生成会话标题或重建清单）
export function stripAttachmentBlock(text: string): string {
  const marker = '\n\n[附件]\n'
  const index = text.lastIndexOf(marker)
  return index >= 0 ? text.slice(0, index) : text
}

// 删除某会话的附件目录（会话删除时一并清理）
export function deleteChatAttachments(sessionId: string): void {
  const dir = join(app.getPath('userData'), 'chat-attachments', sanitizeFileName(sessionId))
  if (existsSync(dir)) rmSync(dir, { recursive: true, force: true })
}
