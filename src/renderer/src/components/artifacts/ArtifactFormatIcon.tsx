import type { ReactElement } from 'react'
import {
  BookOpen,
  File,
  FileArchive,
  FileAudio,
  FileCode,
  FileImage,
  FileJson,
  FileSpreadsheet,
  FileText,
  FileType,
  FileVideo,
  NotepadText,
  Presentation,
} from 'lucide-react'

interface Props {
  format?: string | null
  kind?: string | null
  path?: string | null
  className?: string
}

const CODE_EXTENSIONS = new Set([
  'html',
  'htm',
  'css',
  'scss',
  'js',
  'mjs',
  'cjs',
  'jsx',
  'ts',
  'tsx',
  'vue',
  'svelte',
  'xml',
  'yml',
  'yaml',
  'sh',
  'bash',
  'py',
  'java',
  'go',
  'rs',
  'c',
  'cpp',
  'h',
  'sql',
])

const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'ico', 'avif'])
const SHEET_EXTENSIONS = new Set(['csv', 'xls', 'xlsx', 'ods', 'tsv'])
const SLIDE_EXTENSIONS = new Set(['ppt', 'pptx', 'odp', 'key'])
const ARCHIVE_EXTENSIONS = new Set(['zip', 'rar', '7z', 'tar', 'gz', 'bz2'])
const AUDIO_EXTENSIONS = new Set(['mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac'])
const VIDEO_EXTENSIONS = new Set(['mp4', 'mov', 'webm', 'avi', 'mkv', 'm4v'])

// 取扩展名：优先文件路径后缀，其次产物 format 字段（数字类产物 format 直接是 md / html 等）
function resolveExtension(format?: string | null, path?: string | null): string {
  const pathExt = path?.split('.').pop()?.toLowerCase()
  if (pathExt && pathExt !== path?.toLowerCase()) return pathExt
  return (format || '').trim().toLowerCase()
}

// 按文件格式映射图标（参考 shadcn 文档列表：文本 / 代码 / 图片 / 表格 / 压缩包 / 音视频等）
export function resolveArtifactIcon(
  format?: string | null,
  kind?: string | null,
  path?: string | null
): typeof File {
  if (kind === 'lesson') return BookOpen
  const ext = resolveExtension(format, path)
  if (ext === 'md' || ext === 'markdown' || ext === 'mdx') return FileText
  if (ext === 'txt' || ext === 'log' || ext === 'rtf') return NotepadText
  if (ext === 'doc' || ext === 'docx' || ext === 'odt') return FileType
  if (ext === 'json') return FileJson
  if (CODE_EXTENSIONS.has(ext)) return FileCode
  if (IMAGE_EXTENSIONS.has(ext)) return FileImage
  if (SHEET_EXTENSIONS.has(ext)) return FileSpreadsheet
  if (SLIDE_EXTENSIONS.has(ext)) return Presentation
  if (ARCHIVE_EXTENSIONS.has(ext)) return FileArchive
  if (AUDIO_EXTENSIONS.has(ext)) return FileAudio
  if (VIDEO_EXTENSIONS.has(ext)) return FileVideo
  if (ext === 'pdf') return FileText
  return File
}

// 产物格式图标：根据 md / doc / html / txt / png 等不同格式展示对应图标
export default function ArtifactFormatIcon({
  format,
  kind,
  path,
  className,
}: Props): ReactElement {
  const Icon = resolveArtifactIcon(format, kind, path)
  return <Icon className={className} />
}
