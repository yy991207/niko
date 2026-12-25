import type { ChatImage } from '@shared/schemas/event.schema'

export interface ChatAttachmentMeta {
  name: string
  sizeLabel: string
  isImage: boolean
}

const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'heic', 'avif']

const MIME_BY_EXTENSION: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  svg: 'image/svg+xml',
  heic: 'image/heic',
  avif: 'image/avif',
}

function fileExtension(name: string): string {
  return name.split('.').pop()?.toLowerCase() ?? ''
}

function isImageName(name: string): boolean {
  return IMAGE_EXTENSIONS.includes(fileExtension(name))
}

function isImageFile(file: File): boolean {
  return file.type.startsWith('image/') || isImageName(file.name)
}

function mimeTypeOf(file: File): string | null {
  if (file.type.startsWith('image/')) return file.type
  return MIME_BY_EXTENSION[fileExtension(file.name)] ?? null
}

// 发图前统一缩放转码：长边不超过 1568px、JPEG 质量 0.85，避免几十 MB 的 base64 走 WS 并撑大会话存储
const MAX_IMAGE_SIDE = 1568
const JPEG_QUALITY = 0.85

// 把 Blob/File 读成 base64（去掉 data URL 前缀），用于随模型请求内联发送，不保存文件
function readBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error('图片读取失败'))
        return
      }
      const comma = reader.result.indexOf(',')
      if (comma < 0) {
        reject(new Error('图片读取失败'))
        return
      }
      resolve(reader.result.slice(comma + 1))
    }
    reader.onerror = () => reject(reader.error ?? new Error('图片读取失败'))
    reader.readAsDataURL(blob)
  })
}

// 单张图片转成模型可读的内联图片：解码后缩放到长边上限并统一转 JPEG（动图也只取首帧）
async function fileToChatImage(file: File): Promise<ChatImage | null> {
  const mimeType = mimeTypeOf(file)
  if (!mimeType) return null
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch (err) {
    // 浏览器解不了的格式（如 heic、svg）不发图，避免模型侧静默丢弃，仍保留附件名提示
    console.warn('图片无法解码，已跳过发送', file.name, err)
    return null
  }
  try {
    const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(bitmap.width, bitmap.height))
    const width = Math.max(1, Math.round(bitmap.width * scale))
    const height = Math.max(1, Math.round(bitmap.height * scale))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('画布不可用')
    // JPEG 没有透明通道，先铺白底避免透明区域变黑
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, width, height)
    ctx.drawImage(bitmap, 0, 0, width, height)
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (result) => (result ? resolve(result) : reject(new Error('图片编码失败'))),
        'image/jpeg',
        JPEG_QUALITY
      )
    })
    return { mimeType: 'image/jpeg', data: await readBase64(blob) }
  } finally {
    bitmap.close()
  }
}

// 仅图片文件会转成模型可读的 base64 图片，其它文件继续以文件名文本形式展示
export async function filesToChatImages(files: File[]): Promise<ChatImage[]> {
  const images: ChatImage[] = []
  for (const file of files) {
    if (!isImageFile(file)) continue
    try {
      const image = await fileToChatImage(file)
      if (image) images.push(image)
    } catch (err) {
      console.warn('图片处理失败，已跳过发送', file.name, err)
    }
  }
  return images
}

// 解析发送消息末尾的附件清单，供已发送用户气泡用 shadcn Attachment 渲染
export function parseChatMessageAttachments(text: string): {
  body: string
  attachments: ChatAttachmentMeta[]
} {
  const marker = '\n\n[附件]\n'
  const markerIndex = text.lastIndexOf(marker)
  if (markerIndex < 0) return { body: text, attachments: [] }

  const body = text.slice(0, markerIndex)
  const lines = text
    .slice(markerIndex + marker.length)
    .split('\n')
    .filter((line) => line.trim().length > 0)
  const attachments: ChatAttachmentMeta[] = []
  for (const line of lines) {
    const match = line.match(/^- (.+)（(\d+(?:\.\d+)? (?:KB|MB))）$/)
    if (!match) return { body: text, attachments: [] }
    const name = match[1]
    attachments.push({ name, sizeLabel: match[2], isImage: isImageName(name) })
  }
  if (attachments.length === 0) return { body: text, attachments: [] }
  return { body, attachments }
}
