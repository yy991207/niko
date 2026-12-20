import { useCallback, useEffect, useState, type ReactElement } from 'react'
import { Package, X } from 'lucide-react'
import type { ArtifactDTO, ArtifactDetailDTO } from '@shared/schemas/ipc'
import { Button } from '../components/ui/button'
import ArtifactPreview from '../components/textbook/ArtifactPreview'
import { cn } from '@renderer/lib/utils'

function formatTime(timestamp: number): string {
  const date = new Date(timestamp)
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`
}

export default function ArtifactsPage(): ReactElement {
  const [artifacts, setArtifacts] = useState<ArtifactDTO[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [detail, setDetail] = useState<ArtifactDetailDTO | null>(null)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async (): Promise<void> => {
    setLoading(true)
    try {
      setArtifacts(await window.tutorApi.listArtifacts())
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const open = async (id: string): Promise<void> => {
    setActiveId(id)
    const data = await window.tutorApi.getArtifact(id)
    setDetail(data)
  }

  const close = (): void => {
    setActiveId(null)
    setDetail(null)
  }

  return (
    <div className="flex min-h-0 flex-1">
      <aside className="flex w-72 shrink-0 flex-col border-r bg-card">
        <div className="border-b px-4 py-3 text-sm font-medium">全部产物</div>
        <div className="min-h-0 flex-1 space-y-1 overflow-y-auto p-2">
          {!loading && artifacts.length === 0 && (
            <p className="px-2 py-1 text-xs text-muted-foreground">还没有产物，先去学习页生成一节课吧</p>
          )}
          {artifacts.map((artifact) => (
            <button
              key={artifact.id}
              type="button"
              onClick={() => void open(artifact.id)}
              className={cn(
                'w-full rounded-lg px-3 py-2 text-left text-sm transition-colors hover:bg-muted',
                activeId === artifact.id && 'bg-muted'
              )}
            >
              <div className="flex items-center gap-2">
                <Package className="h-4 w-4 shrink-0 text-primary" />
                <span className="truncate font-medium">{artifact.title}</span>
              </div>
              <div className="mt-0.5 text-xs text-muted-foreground">
                {artifact.block_count} 张卡片 · {formatTime(artifact.updated_at)}
              </div>
            </button>
          ))}
        </div>
      </aside>

      <section className="flex min-w-0 flex-1 flex-col">
        {detail ? (
          <>
            <div className="flex h-12 shrink-0 items-center justify-between border-b bg-card px-4">
              <span className="truncate text-sm font-medium">{detail.title}</span>
              <Button variant="ghost" size="icon" title="关闭产物预览" onClick={close}>
                <X />
              </Button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-4">
              <div className="mx-auto max-w-3xl">
                <ArtifactPreview
                  blocks={detail.blocks}
                  interactive={false}
                  emptyText="该产物暂无内容"
                />
              </div>
            </div>
          </>
        ) : (
          <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
            点击左侧产物查看内容
          </div>
        )}
      </section>
    </div>
  )
}
