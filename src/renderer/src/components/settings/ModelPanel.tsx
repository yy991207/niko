import { useCallback, useEffect, useState, type ReactElement } from 'react'
import type { ModelDTO } from '@shared/schemas/settings.schema'
import { GlassButton } from '../liquid-glass/glass-button'
import { GlassInput } from '../liquid-glass/glass-input'

interface Props {
  open: boolean
}

// 设置页「大模型」：多条模型配置，对话框里选择当前使用的模型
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
    <section className="space-y-3">
      <div className="space-y-1">
        <h3 className="text-sm font-semibold">大模型</h3>
      </div>

      <ul className="space-y-1.5">
        {models.map((item) => (
          <li
            key={item.id}
            className="flex items-center justify-between gap-2 rounded-xl border border-border/60 bg-card/60 px-3 py-2"
          >
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13px] font-medium">
                {item.name}
                {item.id === currentModelId && (
                  <span className="ml-2 text-xs font-normal text-muted-foreground">当前</span>
                )}
              </div>
              <div className="truncate text-xs text-muted-foreground">
                {item.modelName} · {item.baseUrl} · {item.contextWindow} tokens
              </div>
            </div>
            <GlassButton
              type="button"
              size="sm"
              material="clear"
              className="text-foreground"
              onClick={() => startEdit(item)}
              disabled={busy}
            >
              编辑
            </GlassButton>
            <GlassButton
              type="button"
              size="sm"
              material="clear"
              className="text-destructive"
              onClick={() => void handleDelete(item)}
              disabled={busy}
            >
              删除
            </GlassButton>
          </li>
        ))}
      </ul>

      <div className="space-y-2 rounded-xl border border-border/60 bg-card/40 p-3">
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-0.5">
            <span className="block px-1 text-xs text-muted-foreground">显示名</span>
            <GlassInput
              size="sm"
              value={name}
              onValueChange={(next) => setName(next)}
              aria-label="模型显示名"
              clearable={false}
              className="w-full"
            />
          </div>
          <div className="space-y-0.5">
            <span className="block px-1 text-xs text-muted-foreground">模型名称</span>
            <GlassInput
              size="sm"
              value={modelName}
              onValueChange={(next) => setModelName(next)}
              aria-label="模型名称"
              clearable={false}
              className="w-full"
            />
          </div>
        </div>
        <div className="space-y-0.5">
          <span className="block px-1 text-xs text-muted-foreground">API Base URL</span>
          <GlassInput
            size="sm"
            value={baseUrl}
            onValueChange={(next) => setBaseUrl(next)}
            placeholder="https://api.deepseek.com/v1"
            aria-label="API Base URL"
            clearable={false}
            className="w-full"
          />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-0.5">
            <span className="block px-1 text-xs text-muted-foreground">API Key</span>
            <GlassInput
              size="sm"
              type="password"
              value={apiKey}
              onValueChange={(next) => setApiKey(next)}
              placeholder={editingId ? '留空表示不修改' : '请输入 API Key'}
              aria-label="API Key"
              clearable={false}
              className="w-full"
            />
          </div>
          <div className="space-y-0.5">
            <span className="block px-1 text-xs text-muted-foreground">上下文窗口（tokens）</span>
            <GlassInput
              size="sm"
              value={contextWindow}
              onValueChange={(next) => setContextWindow(next)}
              aria-label="上下文窗口"
              clearable={false}
              inputMode="numeric"
              className="w-full"
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <GlassButton
            type="button"
            size="sm"
            material="tinted"
            className="text-foreground"
            onClick={() => void handleSave()}
            disabled={busy}
          >
            {busy ? '保存中…' : editingId ? '保存修改' : '添加模型'}
          </GlassButton>
          {editingId && (
            <GlassButton
              type="button"
              size="sm"
              material="clear"
              className="text-foreground"
              onClick={() => {
                setMsg(null)
                resetForm()
              }}
              disabled={busy}
            >
              取消编辑
            </GlassButton>
          )}
          <GlassButton
            type="button"
            size="sm"
            material="clear"
            className="text-foreground"
            onClick={() => void handleTest()}
            disabled={testing}
          >
            {testing ? '测试中…' : '测试连通性'}
          </GlassButton>
          {msg && (
            <span className={`text-sm ${msg.ok ? 'text-success' : 'text-destructive'}`}>{msg.text}</span>
          )}
        </div>
      </div>
    </section>
  )
}
