import { useEffect, useState, type ReactElement } from 'react'
import { X } from 'lucide-react'
import type { ArtifactDTO, ArtifactDetailDTO } from '@shared/schemas/ipc'
import { Button } from '../ui/button'
import ArtifactViewer, { formatLabel } from './ArtifactViewer'

interface Props {
  artifact: ArtifactDTO
  // 拖动后的固定宽度（px）；未传时按窗口比例自适应
  width?: number
  onClose: () => void
}

// 学习页右侧产物预览面板：按产物加载详情并在当前页内展示，不跳转资料库
export default function ArtifactPreviewPanel({ artifact, width, onClose }: Props): ReactElement {
  const [detail, setDetail] = useState<ArtifactDetailDTO | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    setDetail(null)
    setLoading(true)
    setError('')
    void (async () => {
      try {
        // 优先按路径读取最新内容；路径不可用时退回按 id 读取
        const loaded = artifact.path
          ? await window.tutorApi.readArtifactByPath(artifact.path)
          : await window.tutorApi.getArtifact(artifact.id)
        if (cancelled) return
        if (!loaded) {
          setError('产物不存在或已被删除')
          return
        }
        setDetail(loaded)
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : '加载产物失败')
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [artifact.id, artifact.path])

  const title = detail?.title || artifact.title || '产物预览'
  const format = detail?.format ?? artifact.format

  return (
    <aside
      className="flex min-h-0 w-[min(720px,46%)] min-w-[360px] shrink-0 flex-col border-l border-border bg-white"
      style={width ? { width } : undefined}
    >
      <header className="flex h-12 shrink-0 items-center gap-3 border-b border-border px-4">
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-semibold">{title}</div>
          <div className="truncate text-[11px] text-muted-foreground">
            {formatLabel(format)}
            {detail?.path ? ` · ${detail.path}` : ''}
          </div>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-8 w-8 shrink-0"
          title="关闭预览"
          aria-label="关闭产物预览"
          onClick={onClose}
        >
          <X className="h-4 w-4" />
        </Button>
      </header>
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {error ? (
          <div className="flex flex-1 items-center justify-center p-6 text-sm text-muted-foreground">
            {error}
          </div>
        ) : loading && !detail ? (
          <div className="flex flex-1 items-center justify-center p-6 text-sm text-muted-foreground">
            正在加载产物…
          </div>
        ) : (
          <ArtifactViewer detail={detail} showHeader={false} className="min-h-0 flex-1" />
        )}
      </div>
    </aside>
  )
}
