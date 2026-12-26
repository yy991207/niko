import {
  FileArchive,
  FileAudio,
  FileCode,
  FileImage,
  FileQuestion,
  FileSpreadsheet,
  FileText,
  FileType,
  FileVideo,
  Presentation,
  type LucideIcon,
} from 'lucide-react'

// 附件类型：按扩展名归类，决定输入框与消息气泡里附件条目的图标、文案与强调色
export type AttachmentKind =
  | 'pdf'
  | 'word'
  | 'sheet'
  | 'slides'
  | 'archive'
  | 'code'
  | 'markdown'
  | 'text'
  | 'audio'
  | 'video'
  | 'image'
  | 'other'

export interface AttachmentKindMeta {
  kind: AttachmentKind
  // 附件条目里展示的类型名（如「PDF」「表格」）
  label: string
  icon: LucideIcon
  // 图标强调色，保持清爽不抢眼
  accentClass: string
}

const KIND_META: Record<AttachmentKind, Omit<AttachmentKindMeta, 'kind'>> = {
  pdf: { label: 'PDF', icon: FileText, accentClass: 'text-red-500' },
  word: { label: 'Word', icon: FileType, accentClass: 'text-blue-500' },
  sheet: { label: '表格', icon: FileSpreadsheet, accentClass: 'text-emerald-600' },
  slides: { label: '演示', icon: Presentation, accentClass: 'text-orange-500' },
  archive: { label: '压缩包', icon: FileArchive, accentClass: 'text-amber-600' },
  code: { label: '代码', icon: FileCode, accentClass: 'text-sky-500' },
  markdown: { label: 'Markdown', icon: FileType, accentClass: 'text-slate-600' },
  text: { label: '文本', icon: FileText, accentClass: 'text-slate-500' },
  audio: { label: '音频', icon: FileAudio, accentClass: 'text-pink-500' },
  video: { label: '视频', icon: FileVideo, accentClass: 'text-cyan-600' },
  image: { label: '图片', icon: FileImage, accentClass: 'text-teal-600' },
  other: { label: '文件', icon: FileQuestion, accentClass: 'text-muted-foreground' },
}

// 扩展名 -> 附件类型映射，未列出的走 other
const KIND_BY_EXTENSION: Record<string, AttachmentKind> = {
  pdf: 'pdf',
  doc: 'word',
  docx: 'word',
  rtf: 'word',
  xls: 'sheet',
  xlsx: 'sheet',
  csv: 'sheet',
  ppt: 'slides',
  pptx: 'slides',
  key: 'slides',
  zip: 'archive',
  rar: 'archive',
  '7z': 'archive',
  tar: 'archive',
  gz: 'archive',
  js: 'code',
  ts: 'code',
  tsx: 'code',
  jsx: 'code',
  json: 'code',
  html: 'code',
  css: 'code',
  py: 'code',
  java: 'code',
  go: 'code',
  rs: 'code',
  sh: 'code',
  yml: 'code',
  yaml: 'code',
  txt: 'text',
  md: 'markdown',
  markdown: 'markdown',
  mdx: 'markdown',
  log: 'text',
  mp3: 'audio',
  wav: 'audio',
  m4a: 'audio',
  aac: 'audio',
  flac: 'audio',
  mp4: 'video',
  mov: 'video',
  mkv: 'video',
  webm: 'video',
  avi: 'video',
  png: 'image',
  jpg: 'image',
  jpeg: 'image',
  gif: 'image',
  webp: 'image',
  bmp: 'image',
  svg: 'image',
  heic: 'image',
  avif: 'image',
}

// 按文件名（扩展名）取附件类型元信息：图标、类型名与强调色
export function attachmentKindOf(name: string): AttachmentKindMeta {
  const extension = name.split('.').pop()?.toLowerCase() ?? ''
  // 无扩展名或把整个名字当扩展名时归为 other
  const kind = extension && extension !== name.toLowerCase() ? (KIND_BY_EXTENSION[extension] ?? 'other') : 'other'
  return { kind, ...KIND_META[kind] }
}
