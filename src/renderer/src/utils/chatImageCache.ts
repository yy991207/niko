import type { ChatImageMeta } from '@shared/schemas/ipc'

// 已发送用户消息的图片项：previewUrl 是乐观消息的本地预览地址，仅存在于渲染进程内存
export interface ChatImageItem extends ChatImageMeta {
  previewUrl?: string
}

// imageId -> data URL（或本地预览 URL）的 Promise 缓存；合并同一图片的并发读取
const chatImageCache = new Map<string, Promise<string | null>>()

// 读取已发送图片原图：命中缓存直接复用，失败或为空时不写入缓存，便于下次重试
export function loadChatImage(imageId: string): Promise<string | null> {
  const cached = chatImageCache.get(imageId)
  if (cached) return cached
  const pending = window.tutorApi
    .getChatImage(imageId)
    .then((url) => {
      if (!url) chatImageCache.delete(imageId)
      return url
    })
    .catch(() => {
      chatImageCache.delete(imageId)
      return null
    })
  chatImageCache.set(imageId, pending)
  return pending
}

// 乐观消息直接登记本地预览 URL，发送后立即能显示缩略图
export function setChatImagePreview(imageId: string, url: string): void {
  chatImageCache.set(imageId, Promise.resolve(url))
}

// 乐观消息落库替换后清理旧预览缓存；若预览是本地 object URL 则一并释放
export function releaseChatImagePreview(imageId: string): void {
  const cached = chatImageCache.get(imageId)
  if (!cached) return
  chatImageCache.delete(imageId)
  void cached.then((url) => {
    if (url?.startsWith('blob:')) URL.revokeObjectURL(url)
  })
}
