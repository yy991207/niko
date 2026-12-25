import { useCallback, useEffect, useState, type ReactElement } from 'react'
import { Pencil, Plus, Trash2, X } from 'lucide-react'
import { MAX_MODEL_NAMES, type ModelDTO } from '@shared/schemas/settings.schema'
import { Badge } from '../ui/badge'
import { Button } from '../ui/button'
import { Card } from '../ui/card'
import { Input } from '../ui/input'
import { Label } from '../ui/label'
import { ScrollArea } from '../ui/scroll-area'

interface Props {
  open: boolean
}

// 设置页「大模型」：每条接口配置可挂多个模型名，下方表单新增或编辑配置
export default function ModelPanel({ open }: Props): ReactElement {
  const [models, setModels] = useState<ModelDTO[]>([])
  const [currentModelId, setCurrentModelId] = useState('')
  const [currentModelName, setCurrentModelName] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [baseUrl, setBaseUrl] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [modelNames, setModelNames] = useState<string[]>([])
  const [modelInput, setModelInput] = useState('')
  const [contextWindow, setContextWindow] = useState('128000')
  const [busy, setBusy] = useState(false)
  const [testing, setTesting] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const reload = useCallback(async (): Promise<void> => {
    try {
      const res = await window.tutorApi.listModels()
      setModels(res.models)
      setCurrentModelId(res.currentModelId)
      setCurrentModelName(res.currentModelName)
    } catch {
      setModels([])
      setCurrentModelId('')
      setCurrentModelName('')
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
    setModelNames([])
    setModelInput('')
    setContextWindow('128000')
  }

  const startEdit = (item: ModelDTO): void => {
    setMsg(null)
    setEditingId(item.id)
    setName(item.name)
    setBaseUrl(item.baseUrl)
    setApiKey('')
    setModelNames(item.modelNames)
    setModelInput('')
    setContextWindow(String(item.contextWindow))
  }

  // 把输入框里的模型名加入列表：去空白、去重、限制数量上限
  const appendModelName = (): string[] => {
    const trimmed = modelInput.trim()
    if (!trimmed) return modelNames
    if (modelNames.includes(trimmed)) {
      setModelInput('')
      return modelNames
    }
    if (modelNames.length >= MAX_MODEL_NAMES) {
      setMsg({ ok: false, text: `最多添加 ${MAX_MODEL_NAMES} 个模型名称` })
      return modelNames
    }
    const next = [...modelNames, trimmed]
    setModelNames(next)
    setModelInput('')
    return next
  }

  const removeModelName = (target: string): void => {
    setModelNames(modelNames.filter((item) => item !== target))
  }

  const handleSave = async (): Promise<void> => {
    setMsg(null)
    const names = modelInput.trim() && !modelNames.includes(modelInput.trim())
      ? appendModelName()
      : modelNames
    if (!name.trim() || !baseUrl.trim()) {
      setMsg({ ok: false, text: '请填写显示名和接口地址' })
      return
    }
    if (names.length === 0) {
      setMsg({ ok: false, text: '请至少填写一个模型名称' })
      return
    }
    if (names.length > MAX_MODEL_NAMES) {
      setMsg({ ok: false, text: `最多添加 ${MAX_MODEL_NAMES} 个模型名称` })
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
        modelNames: names,
        contextWindow: windowValue,
      })
      setMsg({ ok: true, text: editingId ? '已更新配置' : '已添加配置' })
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
      setMsg({ ok: true, text: `已删除配置 ${item.name}` })
      await reload()
    } catch {
      setMsg({ ok: false, text: '删除失败，请重试' })
    } finally {
      setBusy(false)
    }
  }

  const handleTest = async (): Promise<void> => {
    setMsg(null)
    const testModelName = modelNames[0] ?? modelInput.trim()
    if (!baseUrl.trim() || !testModelName) {
      setMsg({ ok: false, text: '请先填写接口地址和模型名称' })
      return
    }
    setTesting(true)
    try {
      const res = await window.tutorApi.testConnection({
        baseUrl: baseUrl.trim(),
        apiKey: apiKey.trim() || undefined,
        modelName: testModelName,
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
              管理可用的大模型接口，每条配置可添加多个模型，编辑或删除已有配置。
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
          <ScrollArea className="max-h-[320px] border-t border-[#f0f0f0]">
          <ul className="divide-y divide-[#f0f0f0]">
            {models.map((item) => {
              const isCurrent = item.id === currentModelId
              return (
                <li key={item.id} className="flex items-center justify-between gap-3 px-5 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-[13px] font-medium">{item.name}</span>
                      {isCurrent && (
                        <Badge variant="secondary" className="shrink-0">
                          当前 · {currentModelName}
                        </Badge>
                      )}
                    </div>
                    <div className="mt-0.5 truncate text-[11px] text-muted-foreground">
                      {item.modelNames.join(' / ')} · {item.baseUrl} · {item.contextWindow} tokens
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => startEdit(item)}
                      disabled={busy}
                      title={`编辑配置 ${item.name}`}
                      aria-label={`编辑配置 ${item.name}`}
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
                      title={`删除配置 ${item.name}`}
                      aria-label={`删除配置 ${item.name}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </li>
              )
            })}
          </ul>
          </ScrollArea>
        )}
      </Card>

      <Card className="rounded-[14px] border-[#ececec]">
        <div className="p-5 pb-3">
          <h3 className="text-[14px] font-medium">{editingId ? '编辑配置' : '添加配置'}</h3>
          <p className="mt-1 text-[12px] leading-5 text-muted-foreground">
            {editingId
              ? '修改后保存即可生效；API Key 留空表示不修改已保存的密钥。'
              : '填写接口地址与密钥，可添加多个模型名称，保存后即可在对话中选择。'}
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
                maxLength={60}
                aria-label="配置显示名"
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
              maxLength={500}
              aria-label="API Base URL"
              className="h-9 text-[13px]"
            />
          </div>

          <div className="mt-3 space-y-1">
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

          <div className="mt-3 space-y-1">
            <Label
              htmlFor="model-model-name"
              className="text-[12px] font-normal text-muted-foreground"
            >
              模型名称（{modelNames.length}/{MAX_MODEL_NAMES}）
            </Label>
            <div className="flex items-center gap-2">
              <Input
                id="model-model-name"
                value={modelInput}
                onChange={(event) => setModelInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    appendModelName()
                  }
                }}
                placeholder="输入模型名称后点击添加，如 deepseek-chat"
                maxLength={200}
                disabled={modelNames.length >= MAX_MODEL_NAMES}
                aria-label="模型名称"
                className="h-9 text-[13px]"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="shrink-0"
                onClick={() => appendModelName()}
                disabled={busy || !modelInput.trim() || modelNames.length >= MAX_MODEL_NAMES}
              >
                <Plus className="h-4 w-4" />
                添加
              </Button>
            </div>
            {modelNames.length > 0 && (
              <ScrollArea className="mt-2 max-h-[120px]" viewportClassName="flex flex-wrap gap-1.5">
                {modelNames.map((item) => (
                  <Badge key={item} variant="secondary" className="gap-1 pr-1 font-normal">
                    <span className="max-w-[240px] truncate">{item}</span>
                    <button
                      type="button"
                      className="rounded-full p-0.5 hover:bg-muted-foreground/20"
                      onClick={() => removeModelName(item)}
                      aria-label={`移除模型 ${item}`}
                      title={`移除模型 ${item}`}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </Badge>
                ))}
              </ScrollArea>
            )}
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
              <span className={`text-[12px] ${msg.ok ? 'text-success' : 'text-destructive'}`}>
                {msg.text}
              </span>
            )}
          </div>
        </div>
      </Card>
    </div>
  )
}
