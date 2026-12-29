// 兼容既有主进程 import：清单生成逻辑已抽到前后端共享层
export {
  buildAttachmentManifest,
  formatSizeLabel,
  type AttachmentManifestItem,
} from '@shared/utils/attachmentManifest'

// 去掉消息末尾的附件清单块，只保留正文（用于生成会话标题或重建清单）
export function stripAttachmentBlock(text: string): string {
  const marker = '\n\n[附件]\n'
  const index = text.lastIndexOf(marker)
  return index >= 0 ? text.slice(0, index) : text
}
