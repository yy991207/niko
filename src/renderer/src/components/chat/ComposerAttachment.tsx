import { useEffect, useState, type ReactElement } from 'react'
import { FileText, X } from 'lucide-react'
import { cn } from '@renderer/lib/utils'
import { isImageFile } from '@renderer/utils/chatAttachments'
import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentMedia,
  AttachmentTitle,
} from '../ui/attachment'

interface Props {
  file: File
  onRemove: () => void
  onPreview?: (file: File, previewUrl: string) => void
}

// 图片附件使用本地 object URL 预览，卸载时释放，避免内存泄漏
function useImagePreview(file: File, isImage: boolean): string | null {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)

  useEffect(() => {
    if (!isImage) {
      setPreviewUrl(null)
      return
    }
    const url = URL.createObjectURL(file)
    setPreviewUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [file, isImage])

  return previewUrl
}

function formatFileSize(size: number): string {
  if (size >= 1024 * 1024) return `${(size / 1024 / 1024).toFixed(1)} MB`
  return `${Math.max(1, Math.round(size / 1024))} KB`
}

// 待发送附件：复用 shadcn Attachment 展示图片缩略图或文档图标
export default function ComposerAttachment({ file, onRemove, onPreview }: Props): ReactElement {
  const isImage = isImageFile(file)
  const previewUrl = useImagePreview(file, isImage)
  const sizeLabel = formatFileSize(file.size)
  const canPreview = isImage && Boolean(previewUrl) && Boolean(onPreview)

  return (
    <Attachment size="sm" className="max-w-[240px]">
      <AttachmentMedia
        variant={isImage ? 'image' : 'icon'}
        className={cn(isImage && 'size-9', canPreview && 'cursor-zoom-in')}
        role={canPreview ? 'button' : undefined}
        tabIndex={canPreview ? 0 : undefined}
        aria-label={canPreview ? `查看大图 ${file.name}` : undefined}
        title={canPreview ? '点击查看大图' : undefined}
        onClick={canPreview ? () => onPreview?.(file, previewUrl!) : undefined}
        onKeyDown={
          canPreview
            ? (event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  onPreview?.(file, previewUrl!)
                }
              }
            : undefined
        }
      >
        {isImage && previewUrl ? (
          <img src={previewUrl} alt={file.name} className="size-full object-cover" />
        ) : (
          <FileText />
        )}
      </AttachmentMedia>
      <AttachmentContent
        className={cn(canPreview && 'cursor-zoom-in')}
        role={canPreview ? 'button' : undefined}
        tabIndex={canPreview ? 0 : undefined}
        aria-label={canPreview ? `查看大图 ${file.name}` : undefined}
        title={canPreview ? '点击查看大图' : undefined}
        onClick={canPreview ? () => onPreview?.(file, previewUrl!) : undefined}
        onKeyDown={
          canPreview
            ? (event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  onPreview?.(file, previewUrl!)
                }
              }
            : undefined
        }
      >
        <AttachmentTitle>{file.name}</AttachmentTitle>
        <AttachmentDescription>{isImage ? `图片 · ${sizeLabel}` : sizeLabel}</AttachmentDescription>
      </AttachmentContent>
      <AttachmentActions>
        <AttachmentAction
          aria-label={`移除 ${file.name}`}
          title="移除附件"
          onClick={onRemove}
        >
          <X />
        </AttachmentAction>
      </AttachmentActions>
    </Attachment>
  )
}
