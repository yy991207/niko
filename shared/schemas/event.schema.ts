import { z } from 'zod'

// 随用户消息一起发给模型的内联图片（base64，不保存文件、不落库）
// data 上限按前端压缩后的 JPEG 留余量，防止超大 base64 撑爆 WS 帧和主进程内存
export const ChatImageSchema = z.object({
  mimeType: z.string().min(1).max(64),
  data: z.string().min(1).max(8_000_000),
})
export type ChatImage = z.infer<typeof ChatImageSchema>
