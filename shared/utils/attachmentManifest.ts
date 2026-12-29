// 前后端共用的附件清单生成：只传原路径或资料库虚拟路径与读取方式，不读取或落盘附件正文
const LIBRARY_HINT = '用 read_artifact 工具按路径查询详情（支持 offset/limit 分段读取）'

export interface AttachmentManifestItem {
  name: string
  path: string
  sizeLabel: string
  isLibrary: boolean
}

// 与 node:path 的 extname 等价的纯字符串实现，避免渲染进程依赖 node 内置模块
function extensionOf(name: string): string {
  const slash = Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\'))
  const base = name.slice(slash + 1)
  const dot = base.lastIndexOf('.')
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : ''
}

// 按扩展名给出模型读取该附件的建议方式：文本类用 read 工具，办公/PDF 用 office_read 工具（内置 python 脚本）
function attachmentHint(name: string): string {
  const ext = extensionOf(name)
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

export function formatSizeLabel(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

// 生成附件清单：文件名（大小） 路径：原路径或库内虚拟路径；读取方式：提示
export function buildAttachmentManifest(items: AttachmentManifestItem[]): string {
  const lines = items.map(
    (item) =>
      `- ${item.name}（${item.sizeLabel}） 路径：${item.path}；读取方式：${
        item.isLibrary ? LIBRARY_HINT : attachmentHint(item.name)
      }`
  )
  return `\n\n[附件]\n${lines.join('\n')}`
}
