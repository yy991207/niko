import { useCallback, useEffect, useState, type ReactElement } from 'react'
import { Package, Pencil, Trash2, X } from 'lucide-react'
import type { ArtifactDTO, ArtifactDetailDTO } from '@shared/schemas/ipc'
import { Button } from '../components/ui/button'
import { Input } from '../components/ui/input'
import { Label } from '../components/ui/label'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog'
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
  const [renameTarget, setRenameTarget] = useState<ArtifactDTO | null>(null)
  const [renameTitle, setRenameTitle] = useState('')
  const [error, setError] = useState('')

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

  const openRename = (artifact: ArtifactDTO): void => {
    setRenameTarget(artifact)
    setRenameTitle(artifact.title)
    setError('')
  }

  const submitRename = async (): Promise<void> => {
    if (!renameTarget) return
    const title = renameTitle.trim()
    if (!title) {
      setError('名称不能为空')
      return
    }
    await window.tutorApi.renameArtifact(renameTarget.id, title)
    if (detail && detail.id === renameTarget.id) {
      setDetail({ ...detail, title })
    }
    setRenameTarget(null)
    await load()
  }

  const handleDelete = async (artifact: ArtifactDTO): Promise<void> => {
    if (!window.confirm(`确定删除产物「${artifact.title}」吗？`)) return
    await window.tutorApi.deleteArtifact(artifact.id)
    if (activeId === artifact.id) {
      close()
    }
    await load()
  }

  return (
    <div className="flex min-h-0 flex-1">
      <aside className="flex w-72 shrink-0 flex-col border-r bg-card">
        <div className="border-b px-4 py-3 text-sm font-medium">全部产物</div>
        <div className="min-h-0 flex-1 space-y-1 overflow-y-auto p-2">
          {!loading && artifacts.length === 0 && (
            <p className="px-2 py-1 text-xs text-muted-foreground">
              还没有产物，先去学习页生成一节课吧
            </p>
          )}
          {artifacts.map((artifact) => (
            <div
              key={artifact.id}
              className={cn(
                'group flex items-start gap-1 rounded-lg transition-colors hover:bg-muted',
                activeId === artifact.id && 'bg-muted'
              )}
            >
              <button
                type="button"
                onClick={() => void open(artifact.id)}
                className="min-w-0 flex-1 px-3 py-2 text-left text-sm"
              >
                <div className="flex items-center gap-2">
                  <Package className="h-4 w-4 shrink-0 text-primary" />
                  <span className="truncate font-medium">{artifact.title}</span>
                </div>
                <div className="mt-0.5 text-xs text-muted-foreground">
                  {artifact.block_count} 张卡片 · {formatTime(artifact.updated_at)}
                </div>
              </button>
              <div className="flex shrink-0 items-center gap-0.5 pr-1 pt-2 opacity-0 transition-opacity group-hover:opacity-100">
                <button
                  type="button"
                  title="重命名产物"
                  onClick={() => openRename(artifact)}
                  className="rounded p-1 text-muted-foreground hover:bg-gray-200 hover:text-foreground"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  title="删除产物"
                  onClick={() => void handleDelete(artifact)}
                  className="rounded p-1 text-muted-foreground hover:bg-red-50 hover:text-destructive"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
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
                  narration={detail.narration}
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

      <Dialog
        open={Boolean(renameTarget)}
        onOpenChange={(open) => {
          if (!open) setRenameTarget(null)
        }}
      >
        <DialogContent className="max-w-[420px]">
          <DialogHeader>
            <DialogTitle>重命名产物</DialogTitle>
            <DialogDescription>给这份教辅产物起一个容易记住的名字。</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="artifactTitle" className="text-xs text-muted-foreground">
              产物名称
            </Label>
            <Input
              id="artifactTitle"
              value={renameTitle}
              maxLength={100}
              onChange={(e) => setRenameTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void submitRename()
              }}
              placeholder="例如：相反数 同步教辅"
            />
            {error && <p className="text-sm text-destructive">{error}</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRenameTarget(null)}>
              取消
            </Button>
            <Button onClick={() => void submitRename()}>保存</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
