import { useCallback, useEffect, useState, type ReactElement } from 'react'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import type { ModelDTO } from '@shared/schemas/settings.schema'
import { Badge } from '../ui/badge'
import { Button } from '../ui/button'
import { Card } from '../ui/card'
import { Input } from '../ui/input'
import { Label } from '../ui/label'

interface Props {
  open: boolean
}

// 设置页「大模型」：多条模型配置，下方表单新增或编辑模型
export default function ModelPanel({ open }: Props): ReactElement {
  const [models, setModels] = useState<ModelDTO[]>([])
  const [currentModelId, setCurrentModelId] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [baseUrl, setBaseUrl] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [modelName, setModelName] = useState('')
  const [contextWindow, setContextWindow] = useState('128000')
  const [busy, setBusy] = useState(false)
  const [testing, setTesting] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const reload = useCallback(async (): Promise<void> => {
    try {
      const res = await window.tutorApi.listModels()
      setModels(res.models)
      setCurrentModelId(res.currentModelId)
    } catch {
      setModels([])
      setCurrentModelId('')
    }
  }, [])

  useEffect(() => {
    if (!open) return
    setMsg(null)
    resetForm()
    void reload()
  }, [open, reload])

  function resetForm(): void {
    setEditingId(null)
    setName('')
    setBaseUrl('')
    setApiKey('')
    setModelName('')
    setContextWindow('128000')
  }

  const startEdit = (item: ModelDTO): void => {
    setMsg(null)
    setEditingId(item.id)
    setName(item.name)
    setBaseUrl(item.baseUrl)
    setApiKey('')
    setModelName(item.modelName)
    setContextWindow(String(item.contextWindow))
  }

  const handleSave = async (): Promise<void> => {
    setMsg(null)
    if (!name.trim() || !baseUrl.trim() || !modelName.trim()) {
      setMsg({ ok: false, text: '请填写显示名、接口地址和模型名称' })
      return
    }
    const parsed = Number.parseInt(contextWindow, 10)
    const windowValue = Math.min(4000000, Math.max(4096, Number.isFinite(parsed) ? parsed : 128000))
    setBusy(true)
    try {
      await window.tutorApi.saveModel({
        id: editingId ?? undefined,
        name: name.trim(),
        baseUrl: baseUrl.trim(),
        apiKey: apiKey.trim() || undefined,
        modelName: modelName.trim(),
        contextWindow: windowValue,
      })
      setMsg({ ok: true, text: editingId ? '已更新模型' : '已添加模型' })
      resetForm()
      await reload()
    } catch (err) {
      const message = err instanceof Error ? err.message : '保存失败，请重试'
      const idx = message.lastIndexOf('Error: ')
      setMsg({ ok: false, text: idx >= 0 ? message.slice(idx + 7) : message })
    } finally {
      setBusy(false)
    }
  }

  const handleDelete = async (item: ModelDTO): Promise<void> => {
    setMsg(null)
    setBusy(true)
    try {
      await window.tutorApi.deleteModel(item.id)
      if (editingId === item.id) resetForm()
      setMsg({ ok: true, text: `已删除模型 ${item.name}` })
      await reload()
    } catch {
      setMsg({ ok: false, text: '删除失败，请重试' })
    } finally {
      setBusy(false)
    }
  }

  const handleTest = async (): Promise<void> => {
    setMsg(null)
    if (!baseUrl.trim() || !modelName.trim()) {
      setMsg({ ok: false, text: '请先填写接口地址和模型名称' })
      return
    }
    setTesting(true)
    try {
      const res = await window.tutorApi.testConnection({
        baseUrl: baseUrl.trim(),
        apiKey: apiKey.trim() || undefined,
        modelName: modelName.trim(),
      })
      setMsg({ ok: res.ok, text: res.message })
    } catch {
      setMsg({ ok: false, text: '测试失败，请检查配置内容' })
    } finally {
      setTesting(false)
    }
  }

  return (
    <div className="space-y-3">
      <Card className="rounded-[14px] border-[#ececec]">
        <div className="flex items-start justify-between gap-4 p-5 pb-3">
          <div className="min-w-0">
            <h3 className="text-[14px] font-medium">大模型</h3>
            <p className="mt-1 text-[12px] leading-5 text-muted-foreground">
              管理可用的大模型接口，编辑或删除已有模型配置。
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="shrink-0"
            onClick={() => {
              setMsg(null)
              resetForm()
            }}
            disabled={busy}
          >
            <Plus className="h-4 w-4" />
            添加模型
          </Button>
        </div>

        {models.length === 0 ? (
          <div className="border-t border-[#f0f0f0] px-5 py-3 text-[12px] text-muted-foreground">
            暂无模型，请在下方添加
          </div>
        ) : (
          <ul className="divide-y divide-[#f0f0f0] border-t border-[#f0f0f0]">
            {models.map((item) => (
              <li key={item.id} className="flex items-center justify-between gap-3 px-5 py-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-[13px] font-medium">{item.name}</span>
                    {item.id === currentModelId && <Badge variant="secondary">当前</Badge>}
                  </div>
                  <div className="mt-0.5 truncate text-[11px] text-muted-foreground">
                    {item.modelName} · {item.baseUrl} · {item.contextWindow} tokens
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => startEdit(item)}
                    disabled={busy}
                    title={`编辑模型 ${item.name}`}
                    aria-label={`编辑模型 ${item.name}`}
                  >
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    className="text-destructive"
                    onClick={() => void handleDelete(item)}
                    disabled={busy}
                    title={`删除模型 ${item.name}`}
                    aria-label={`删除模型 ${item.name}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card className="rounded-[14px] border-[#ececec]">
        <div className="p-5 pb-3">
          <h3 className="text-[14px] font-medium">{editingId ? '编辑模型' : '添加模型'}</h3>
          <p className="mt-1 text-[12px] leading-5 text-muted-foreground">
            {editingId
              ? '修改后保存即可生效；API Key 留空表示不修改已保存的密钥。'
              : '填写接口地址与密钥，保存后即可在对话中选择该模型。'}
          </p>
        </div>
        <div className="border-t border-[#f0f0f0] px-5 py-3">
          <div className="grid grid-cols-2 gap-3">
            <div className="min-w-0 space-y-1">
              <Label
                htmlFor="model-display-name"
                className="text-[12px] font-normal text-muted-foreground"
              >
                显示名
              </Label>
              <Input
                id="model-display-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                aria-label="模型显示名"
                className="h-9 text-[13px]"
              />
            </div>
            <div className="min-w-0 space-y-1">
              <Label
                htmlFor="model-model-name"
                className="text-[12px] font-normal text-muted-foreground"
              >
                模型名称
              </Label>
              <Input
                id="model-model-name"
                value={modelName}
                onChange={(event) => setModelName(event.target.value)}
                aria-label="模型名称"
                className="h-9 text-[13px]"
              />
            </div>
          </div>

          <div className="mt-3 space-y-1">
            <Label
              htmlFor="model-base-url"
              className="text-[12px] font-normal text-muted-foreground"
            >
              API Base URL
            </Label>
            <Input
              id="model-base-url"
              value={baseUrl}
              onChange={(event) => setBaseUrl(event.target.value)}
              placeholder="https://api.deepseek.com/v1"
              aria-label="API Base URL"
              className="h-9 text-[13px]"
            />
          </div>

          <div className="mt-3 grid grid-cols-2 gap-3">
            <div className="min-w-0 space-y-1">
              <Label
                htmlFor="model-api-key"
                className="text-[12px] font-normal text-muted-foreground"
              >
                API Key
              </Label>
              <Input
                id="model-api-key"
                type="password"
                value={apiKey}
                onChange={(event) => setApiKey(event.target.value)}
                placeholder={editingId ? '留空表示不修改' : '请输入 API Key'}
                aria-label="API Key"
                className="h-9 text-[13px]"
              />
            </div>
            <div className="min-w-0 space-y-1">
              <Label
                htmlFor="model-context-window"
                className="text-[12px] font-normal text-muted-foreground"
              >
                上下文窗口（tokens）
              </Label>
              <Input
                id="model-context-window"
                value={contextWindow}
                onChange={(event) => setContextWindow(event.target.value)}
                aria-label="上下文窗口"
                inputMode="numeric"
                className="h-9 text-[13px]"
              />
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" onClick={() => void handleSave()} disabled={busy}>
              {busy ? '保存中…' : editingId ? '保存修改' : '添加模型'}
            </Button>
            {editingId && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setMsg(null)
                  resetForm()
                }}
                disabled={busy}
              >
                取消编辑
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void handleTest()}
              disabled={testing}
            >
              {testing ? '测试中…' : '测试连通性'}
            </Button>
            {msg && (
              <span
                className={`text-[12px] ${msg.ok ? 'text-success' : 'text-destructive'}`}
              >
                {msg.text}
              </span>
            )}
          </div>
        </div>
      </Card>
    </div>
  )
}
