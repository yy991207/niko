import type { ChatImage } from '@shared/schemas/event.schema'

export interface ChatAttachmentMeta {
  name: string
  sizeLabel: string
  isImage: boolean
  // 清单行里的本地绝对路径或资料库虚拟路径，供点击用系统默认程序打开
  path?: string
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

// 判断附件路径是否为本机绝对路径（排除资料库虚拟路径 artifacts/...）
export function isAbsoluteLocalPath(path: string | undefined): boolean {
  if (!path) return false
  return path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(path) || path.startsWith('\\\\')
}

export function isImageFile(file: File): boolean {
  return file.type.startsWith('image/') || isImageName(file.name)
}

function mimeTypeOf(file: File): string | null {
  if (file.type.startsWith('image/')) return file.type
  return MIME_BY_EXTENSION[fileExtension(file.name)] ?? null
}

// 发图前统一缩放转码：长边不超过 1568px、JPEG 质量 0.85，避免几十 MB 的 base64 走 WS 并撑大会话存储
const MAX_IMAGE_SIDE = 1568
const JPEG_QUALITY = 0.85

// 把 Blob/File 读成完整 data URL（含前缀），用于本地保存原图供点击查看大图
function readDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error('图片读取失败'))
        return
      }
      resolve(reader.result)
    }
    reader.onerror = () => reject(reader.error ?? new Error('图片读取失败'))
    reader.readAsDataURL(blob)
  })
}

// 图片查看大图时允许的最大原图体积（超过则退回压缩后的 JPEG 预览），避免单条消息撑爆数据库
const MAX_STORED_IMAGE_SIZE = 4 * 1024 * 1024

export interface PreparedChatImage {
  // 随模型请求发送的内联压缩图
  chatImage: ChatImage
  // 点击查看大图的 data URL（原图或压缩兜底）
  dataUrl: string
}

// 图片原图另存一份 data URL 供查看大图：decode 不了的格式（heic/svg）不提供大图
async function prepareChatImage(file: File): Promise<PreparedChatImage | null> {
  const mimeType = mimeTypeOf(file)
  if (!mimeType) return null
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch (err) {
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
    const compressedDataUrl = await readDataUrl(blob)
    // 原图可直接解码且体积可控时保留原图，否则用压缩后的 JPEG 作为大图
    const dataUrl =
      file.size <= MAX_STORED_IMAGE_SIZE && file.type.startsWith('image/')
        ? await readDataUrl(file)
        : compressedDataUrl
    return {
      chatImage: {
        mimeType: 'image/jpeg',
        data: compressedDataUrl.slice(compressedDataUrl.indexOf(',') + 1),
      },
      dataUrl,
    }
  } finally {
    bitmap.close()
  }
}

// 重建 File 会丢失 webUtils 关联的磁盘路径，按最终使用的 File 记录原路径
const localFilePaths = new WeakMap<File, string>()

export function getLocalFilePath(file: File): string | undefined {
  return localFilePaths.get(file)
}

// 图片文件名缺扩展名时按 MIME 补上（如 macOS 截图粘贴得到的「图片 1」），否则附件清单无法识别为图片；
// 收进待发送区前统一调用，后续渲染与附件清单都按同一份名字处理
export function normalizeAttachmentFile(file: File): File {
  // 重建前先取原路径，保证后续发送与点击打开都能找回磁盘文件
  const localPath = window.tutorApi.getFilePathForFile(file)
  if (!isImageFile(file) || isImageName(file.name)) {
    if (localPath) localFilePaths.set(file, localPath)
    return file
  }
  const extension = file.type.split('/')[1]?.replace(/[^a-z0-9]/gi, '') || 'png'
  const baseName = file.name || `图片-${Date.now()}`
  const normalized = new File([file], `${baseName}.${extension}`, {
    type: file.type,
    lastModified: file.lastModified,
  })
  if (localPath) localFilePaths.set(normalized, localPath)
  return normalized
}

// 仅图片文件会转成模型可读的 base64 图片，其它文件继续以文件名文本形式展示
export async function prepareChatImages(files: File[]): Promise<PreparedChatImage[]> {
  const images: PreparedChatImage[] = []
  for (const file of files) {
    if (!isImageFile(file)) continue
    try {
      const image = await prepareChatImage(file)
      if (image) images.push(image)
    } catch (err) {
      console.warn('图片处理失败，已跳过发送', file.name, err)
    }
  }
  return images
}

// 非图片附件路径直传：传本地绝对路径或资料库虚拟路径 path，
// 由主进程生成带路径与读取方式的清单
export interface ChatAttachmentPayload {
  name: string
  path?: string
  size?: number
  data_base64?: string
}

// 资料库产物选择后转成 File 放入附件区展示；发送时通过这个标记拿回它在 SQLite 里的路径
export interface LibraryAttachmentRef {
  id: string
  path: string
}

const libraryAttachmentRefs = new WeakMap<File, LibraryAttachmentRef>()

export function markLibraryAttachment(file: File, ref: LibraryAttachmentRef): File {
  libraryAttachmentRefs.set(file, ref)
  return file
}

export function getLibraryAttachment(file: File): LibraryAttachmentRef | undefined {
  return libraryAttachmentRefs.get(file)
}

const MAX_ATTACHMENT_FILES = 5

// 非图片附件只传路径，不读 base64；内存文件没有路径时跳过
export async function prepareChatAttachments(
  files: File[]
): Promise<{ attachments: ChatAttachmentPayload[]; skipped: string[] }> {
  const attachments: ChatAttachmentPayload[] = []
  const skipped: string[] = []
  for (const file of files) {
    if (attachments.length >= MAX_ATTACHMENT_FILES) break
    const libraryRef = getLibraryAttachment(file)
    if (libraryRef) {
      attachments.push({ name: file.name, path: libraryRef.path })
      continue
    }
    const localPath = getLocalFilePath(file) || window.tutorApi.getFilePathForFile(file)
    if (localPath) {
      attachments.push({ name: file.name, path: localPath, size: file.size })
    } else {
      skipped.push(file.name)
    }
  }
  return { attachments, skipped }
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
    const match = line.match(/^- (.+?)（(\d+(?:\.\d+)? (?:KB|MB))） 路径：(.+?)；读取方式：.+$/)
    if (!match) return { body: text, attachments: [] }
    const name = match[1]
    attachments.push({ name, sizeLabel: match[2], isImage: isImageName(name), path: match[3] })
  }
  if (attachments.length === 0) return { body: text, attachments: [] }
  return { body, attachments }
}
