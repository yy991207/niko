import { useCallback, useEffect, useState, type ReactElement } from 'react'
import {
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Eye,
  EyeOff,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react'
import {
  API_FORMATS,
  MAX_MODEL_ENTRIES,
  MODEL_THINKING_LEVEL_VALUES,
  THINKING_LEVELS,
  type ApiFormatValue,
  type ModelEntryDTO,
  type ModelProviderDTO,
  type SaveModelEntryInput,
} from '@shared/schemas/settings.schema'
import { Badge } from '../ui/badge'
import { Button } from '../ui/button'
import { Checkbox } from '../ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog'
import { Input } from '../ui/input'
import { Label } from '../ui/label'
import { ScrollArea } from '../ui/scroll-area'
import ConfirmDialog from '../common/ConfirmDialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select'
import { Switch } from '../ui/switch'
import { SettingsRow, SettingsSection, StatusDot } from './SettingsLayout'
import ContextRetrySection from './ContextRetrySection'

// 表单里的模型行：窗口与输出上限用输入框字符串保存，附带本地 key 与展开状态
interface FormEntry
  extends Omit<SaveModelEntryInput, 'contextWindow' | 'maxOutputTokens' | 'thinkingLevels'> {
  key: string
  expanded: boolean
  thinkingExpanded: boolean
  contextWindow: string
  maxOutputTokens: string
  thinkingLevels: string[]
}

const DEFAULT_CONTEXT_WINDOW = '1000000'
const DEFAULT_MAX_OUTPUT_TOKENS = '100000'

// 新建一行模型配置时的默认值
function createEmptyEntry(): FormEntry {
  return {
    key: crypto.randomUUID(),
    expanded: true,
    thinkingExpanded: false,
    modelId: '',
    displayName: '',
    contextWindow: DEFAULT_CONTEXT_WINDOW,
    maxOutputTokens: DEFAULT_MAX_OUTPUT_TOKENS,
    supportsReasoning: true,
    supportsVision: true,
    thinkingLevels: [...MODEL_THINKING_LEVEL_VALUES] as string[],
  }
}

// 把已保存的模型配置转成表单行
function toFormEntry(entry: ModelEntryDTO): FormEntry {
  return {
    key: entry.id,
    expanded: false,
    thinkingExpanded: false,
    id: entry.id,
    modelId: entry.modelId,
    displayName: entry.displayName,
    contextWindow: String(entry.contextWindow),
    maxOutputTokens: String(entry.maxOutputTokens),
    supportsReasoning: entry.supportsReasoning,
    supportsVision: entry.supportsVision,
    thinkingLevels: [...entry.thinkingLevels],
  }
}

// 设置页「大模型」：每个接口（接口格式 / Base URL / API Key）下可挂多个独立配置的模型
export default function ModelPanel(): ReactElement {
  const [providers, setProviders] = useState<ModelProviderDTO[]>([])
  const [currentEntryId, setCurrentEntryId] = useState('')
  // 设置页「大模型」开关：每个会话是否各自保存模型与思考等级
  const [sessionModelIsolated, setSessionModelIsolated] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  // 接口配置区域默认收起，点击「添加接口」或编辑已有接口后才展开
  const [configOpen, setConfigOpen] = useState(false)
  const [name, setName] = useState('')
  const [apiFormat, setApiFormat] = useState<ApiFormatValue>('openai-completions')
  const [baseUrl, setBaseUrl] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [savedKeyMasked, setSavedKeyMasked] = useState('')
  const [showKey, setShowKey] = useState(false)
  const [entries, setEntries] = useState<FormEntry[]>([createEmptyEntry()])
  const [busy, setBusy] = useState(false)
  const [testing, setTesting] = useState(false)
  const [fetching, setFetching] = useState(false)
  const [fetchOpen, setFetchOpen] = useState(false)
  const [availableModels, setAvailableModels] = useState<string[]>([])
  const [selectedModels, setSelectedModels] = useState<Set<string>>(new Set())
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  // 删除接口配置 / 删除单个模型的二次确认目标
  const [deleteProvider, setDeleteProvider] = useState<ModelProviderDTO | null>(null)
  const [deleteEntryKey, setDeleteEntryKey] = useState<string | null>(null)

  const reload = useCallback(async (): Promise<void> => {
    try {
      const res = await window.tutorApi.listModels()
      setProviders(res.providers)
      setCurrentEntryId(res.currentEntryId)
      setSessionModelIsolated(res.sessionModelIsolated)
    } catch {
      setProviders([])
      setCurrentEntryId('')
    }
  }, [])

  useEffect(() => {
    setMsg(null)
    resetForm()
    void reload()
  }, [reload])

  // 成功提示用绿点表示，3 秒后自动消失（失败保留文字，便于定位问题）
  useEffect(() => {
    if (!msg?.ok) return
    const timer = window.setTimeout(() => setMsg(null), 3000)
    return () => window.clearTimeout(timer)
  }, [msg])

  // 重置编辑表单为新增状态
  function resetForm(): void {
    setConfigOpen(false)
    setEditingId(null)
    setName('')
    setApiFormat('openai-completions')
    setBaseUrl('')
    setApiKey('')
    setSavedKeyMasked('')
    setShowKey(false)
    setEntries([createEmptyEntry()])
  }

  // 进入某条接口配置的编辑
  const startEdit = (provider: ModelProviderDTO): void => {
    setMsg(null)
    setConfigOpen(true)
    setEditingId(provider.id)
    setName(provider.name)
    setApiFormat(provider.apiFormat)
    setBaseUrl(provider.baseUrl)
    setApiKey('')
    setSavedKeyMasked(provider.apiKeyMasked)
    setShowKey(false)
    setEntries(provider.models.length > 0 ? provider.models.map(toFormEntry) : [createEmptyEntry()])
  }

  // 更新某行模型配置的字段
  const updateEntry = (key: string, patch: Partial<FormEntry>): void => {
    setEntries((prev) => prev.map((item) => (item.key === key ? { ...item, ...patch } : item)))
  }

  const removeEntry = (key: string): void => {
    setEntries((prev) => prev.filter((item) => item.key !== key))
  }

  // 切换思考档位开关
  const toggleThinkingLevel = (key: string, level: string): void => {
    setEntries((prev) =>
      prev.map((item) => {
        if (item.key !== key) return item
        const checked = item.thinkingLevels.includes(level)
        const next = checked
          ? item.thinkingLevels.filter((value) => value !== level)
          : [...item.thinkingLevels, level]
        return { ...item, thinkingLevels: next }
      })
    )
  }

  // 校验表单并把输入框字符串转成后端需要的结构
  const buildSavePayload = (): {
    name: string
    apiFormat: ApiFormatValue
    baseUrl: string
    models: SaveModelEntryInput[]
  } | null => {
    if (!name.trim()) {
      setMsg({ ok: false, text: '请填写提供商' })
      return null
    }
    if (!baseUrl.trim()) {
      setMsg({ ok: false, text: '请填写 Base URL' })
      return null
    }
    if (entries.length === 0) {
      setMsg({ ok: false, text: '请至少添加一个模型' })
      return null
    }
    if (entries.length > MAX_MODEL_ENTRIES) {
      setMsg({ ok: false, text: `最多添加 ${MAX_MODEL_ENTRIES} 个模型` })
      return null
    }
    const models: SaveModelEntryInput[] = []
    const seen = new Set<string>()
    for (const item of entries) {
      const modelId = item.modelId.trim()
      if (!modelId) {
        setMsg({ ok: false, text: '请填写模型 ID' })
        return null
      }
      if (seen.has(modelId)) {
        setMsg({ ok: false, text: `模型 ID 不能重复：${modelId}` })
        return null
      }
      seen.add(modelId)
      const contextWindow = Number.parseInt(item.contextWindow, 10)
      if (!Number.isFinite(contextWindow) || contextWindow < 4096 || contextWindow > 4000000) {
        setMsg({ ok: false, text: '上下文窗口需在 4096 ~ 4000000 之间' })
        return null
      }
      const maxOutputTokens = Number.parseInt(item.maxOutputTokens, 10)
      if (!Number.isFinite(maxOutputTokens) || maxOutputTokens < 1 || maxOutputTokens > 2000000) {
        setMsg({ ok: false, text: '最大输出 Token 需在 1 ~ 2000000 之间' })
        return null
      }
      const displayName = item.displayName.trim()
      if (!displayName) {
        setMsg({ ok: false, text: '请填写显示名称' })
        return null
      }
      models.push({
        id: item.id,
        modelId,
        displayName,
        contextWindow,
        maxOutputTokens,
        supportsReasoning: item.supportsReasoning,
        supportsVision: item.supportsVision,
        thinkingLevels: (item.supportsReasoning ? item.thinkingLevels : []) as SaveModelEntryInput['thinkingLevels'],
      })
    }
    return { name: name.trim(), apiFormat, baseUrl: baseUrl.trim(), models }
  }

  const handleSave = async (): Promise<void> => {
    setMsg(null)
    const payload = buildSavePayload()
    if (!payload) return
    if (!editingId && !apiKey.trim()) {
      setMsg({ ok: false, text: '请填写 API Key' })
      return
    }
    setBusy(true)
    try {
      await window.tutorApi.saveModel({
        id: editingId ?? undefined,
        name: payload.name,
        apiFormat: payload.apiFormat,
        baseUrl: payload.baseUrl,
        apiKey: apiKey.trim() || undefined,
        models: payload.models,
      })
      setMsg({ ok: true, text: editingId ? '已更新接口配置' : '已添加接口配置' })
      window.dispatchEvent(new Event('tutor:model-config-updated'))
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

  const handleDelete = async (provider: ModelProviderDTO): Promise<void> => {
    setMsg(null)
    setBusy(true)
    try {
      await window.tutorApi.deleteModel(provider.id)
      if (editingId === provider.id) resetForm()
      setMsg({ ok: true, text: `已删除接口配置 ${provider.name}` })
      window.dispatchEvent(new Event('tutor:model-config-updated'))
      await reload()
    } catch {
      setMsg({ ok: false, text: '删除失败，请重试' })
    } finally {
      setBusy(false)
    }
  }

  // 用表单里第一个模型配置测试当前接口连通性
  const handleTest = async (): Promise<void> => {
    setMsg(null)
    const first = entries.find((item) => item.modelId.trim())
    if (!baseUrl.trim() || !first) {
      setMsg({ ok: false, text: '请先填写 Base URL 和至少一个模型 ID' })
      return
    }
    setTesting(true)
    try {
      const res = await window.tutorApi.testConnection({
        providerId: editingId ?? undefined,
        baseUrl: baseUrl.trim(),
        apiKey: apiKey.trim() || undefined,
        apiFormat,
        modelName: first.modelId.trim(),
        contextWindow: Number.parseInt(first.contextWindow, 10) || 1000000,
        maxOutputTokens: Number.parseInt(first.maxOutputTokens, 10) || 100000,
        supportsReasoning: first.supportsReasoning,
        thinkingLevels: first.thinkingLevels,
      })
      setMsg({ ok: res.ok, text: res.message })
    } catch {
      setMsg({ ok: false, text: '测试失败，请检查配置内容' })
    } finally {
      setTesting(false)
    }
  }

  // 从接口拉取模型列表并打开勾选弹窗
  const handleFetchModels = async (): Promise<void> => {
    setMsg(null)
    if (!baseUrl.trim()) {
      setMsg({ ok: false, text: '请先填写 Base URL' })
      return
    }
    if (!editingId && !apiKey.trim()) {
      setMsg({ ok: false, text: '请先填写 API Key' })
      return
    }
    setFetching(true)
    try {
      const res = await window.tutorApi.fetchModelList({
        providerId: editingId ?? undefined,
        baseUrl: baseUrl.trim(),
        apiKey: apiKey.trim() || undefined,
        apiFormat,
      })
      const existingIds = new Set(entries.map((item) => item.modelId.trim()))
      const candidates = res.models.filter((id) => !existingIds.has(id))
      if (res.models.length === 0) {
        setMsg({ ok: false, text: '接口未返回可用模型' })
        return
      }
      if (candidates.length === 0) {
        setMsg({ ok: true, text: '接口返回的模型都已添加' })
        return
      }
      setAvailableModels(candidates)
      setSelectedModels(new Set())
      setFetchOpen(true)
    } catch (err) {
      const message = err instanceof Error ? err.message : '获取模型列表失败'
      const idx = message.lastIndexOf('Error: ')
      setMsg({ ok: false, text: idx >= 0 ? message.slice(idx + 7) : message })
    } finally {
      setFetching(false)
    }
  }

  const toggleSelectedModel = (id: string): void => {
    setSelectedModels((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  // 把勾选的模型批量加入表单（每个模型一份默认配置）
  const confirmAddModels = (): void => {
    const picked = availableModels.filter((id) => selectedModels.has(id))
    if (picked.length === 0) return
    const remaining = MAX_MODEL_ENTRIES - entries.length
    if (remaining <= 0) {
      setMsg({ ok: false, text: `最多添加 ${MAX_MODEL_ENTRIES} 个模型` })
      setFetchOpen(false)
      return
    }
    const toAdd = picked.slice(0, remaining).map((id) => {
      const entry = createEmptyEntry()
      return { ...entry, modelId: id, displayName: id }
    })
    setEntries((prev) => [...prev, ...toAdd])
    if (picked.length > remaining) {
      setMsg({ ok: false, text: `已达到模型数量上限，仅添加了前 ${remaining} 个` })
    } else {
      setMsg({ ok: true, text: `已添加 ${toAdd.length} 个模型` })
    }
    setFetchOpen(false)
  }

  // 切换会话独立模型选择开关：乐观更新，失败回滚；成功后通知对话框菜单重新拉取
  const handleToggleSessionModelIsolated = async (next: boolean): Promise<void> => {
    setSessionModelIsolated(next)
    try {
      await window.tutorApi.setSessionModelIsolated({ on: next })
      window.dispatchEvent(new Event('tutor:model-config-updated'))
    } catch {
      setSessionModelIsolated(!next)
    }
  }

  // 复制 API Key 输入框内容
  const handleCopyKey = async (): Promise<void> => {
    if (!apiKey.trim()) return
    try {
      await navigator.clipboard.writeText(apiKey.trim())
      setMsg({ ok: true, text: '已复制 API Key' })
    } catch {
      setMsg({ ok: false, text: '复制失败，请手动复制' })
    }
  }

  const currentProvider = providers.find((item) =>
    item.models.some((entry) => entry.id === currentEntryId)
  )

  return (
    <>
      <SettingsSection title="大模型">
        <SettingsRow
          title="不同会话独立模型选择"
          description="打开后每个会话各自保存模型与思考等级；关闭后所有会话共用全局选择"
          control={
            <Switch
              checked={sessionModelIsolated}
              onCheckedChange={(checked) => void handleToggleSessionModelIsolated(checked)}
              aria-label="不同会话独立模型选择"
            />
          }
        />

        {providers.length === 0 ? (
          <SettingsRow title="暂无接口配置" description="请在下方添加" />
        ) : (
          <ScrollArea className="max-h-[300px]">
            <div className="divide-y divide-border/70">
              {providers.map((provider) => {
                const formatLabel =
                  API_FORMATS.find((item) => item.value === provider.apiFormat)?.label ??
                  provider.apiFormat
                const hasCurrent = provider.models.some((entry) => entry.id === currentEntryId)
                return (
                  <SettingsRow
                    key={provider.id}
                    title={
                      <span className="flex items-center gap-2">
                        <span className="truncate">{provider.name}</span>
                        {hasCurrent && (
                          <Badge variant="secondary" className="shrink-0">
                            当前 ·{' '}
                            {currentProvider?.models.find((e) => e.id === currentEntryId)
                              ?.displayName ?? ''}
                          </Badge>
                        )}
                      </span>
                    }
                    description={
                      <span className="block truncate">
                        {formatLabel} · {provider.baseUrl} · {provider.models.length} 个模型
                        {provider.models.length > 0
                          ? `（${provider.models.map((item) => item.modelId).join(' / ')}）`
                          : ''}
                      </span>
                    }
                    control={
                      <>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          onClick={() => startEdit(provider)}
                          disabled={busy}
                          title={`编辑配置 ${provider.name}`}
                          aria-label={`编辑配置 ${provider.name}`}
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          className="text-muted-foreground hover:text-foreground"
                          onClick={() => setDeleteProvider(provider)}
                          disabled={busy}
                          title={`删除配置 ${provider.name}`}
                          aria-label={`删除配置 ${provider.name}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </>
                    }
                  />
                )
              })}
            </div>
          </ScrollArea>
        )}
        {/* 添加接口配置与模型配置同属一个折叠分区，点击右侧添加按钮才展开配置区域 */}
        <div className="flex items-center justify-between gap-3 py-4">
          <h4 className="text-[13px] font-medium text-foreground">
            {editingId ? '编辑接口配置' : '添加接口配置'}
          </h4>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="shrink-0"
            onClick={() => {
              setMsg(null)
              resetForm()
              setConfigOpen(true)
            }}
            disabled={busy}
          >
            <Plus className="h-4 w-4" />
            添加接口
          </Button>
        </div>

        <Dialog
          open={configOpen}
          onOpenChange={(open) => {
            if (open) setConfigOpen(true)
            else resetForm()
          }}
        >
          <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="text-[15px]">
                {editingId ? '编辑接口配置' : '添加接口配置'}
              </DialogTitle>
            </DialogHeader>
        <div className="space-y-3 py-2">
          <div className="grid grid-cols-2 gap-3">
            <div className="min-w-0 space-y-1">
              <Label htmlFor="model-api-format" className="text-[12px] font-normal text-muted-foreground">
                接口格式
              </Label>
              <Select
                value={apiFormat}
                onValueChange={(value) => setApiFormat(value as ApiFormatValue)}
              >
                <SelectTrigger id="model-api-format" aria-label="接口格式" className="h-9 text-[13px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {API_FORMATS.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="min-w-0 space-y-1">
              <Label htmlFor="model-provider-name" className="text-[12px] font-normal text-muted-foreground">
                提供商 *
              </Label>
              <Input
                id="model-provider-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={60}
                placeholder="如 OpenCode Go"
                aria-label="提供商"
                className="h-9 text-[13px]"
              />
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <Label htmlFor="model-api-key" className="text-[12px] font-normal text-muted-foreground">
                API Key *
              </Label>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-6 px-2 text-[11px] text-muted-foreground"
                onClick={() => void handleCopyKey()}
                disabled={!apiKey.trim()}
              >
                <Copy className="h-3.5 w-3.5" />
                复制
              </Button>
            </div>
            <div className="relative">
              <Input
                id="model-api-key"
                type={showKey ? 'text' : 'password'}
                value={apiKey}
                onChange={(event) => setApiKey(event.target.value)}
                placeholder={editingId ? '留空表示不修改已保存的密钥' : '请输入 API Key'}
                maxLength={2000}
                aria-label="API Key"
                className="h-9 pr-9 text-[13px]"
              />
              <button
                type="button"
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:bg-muted"
                onClick={() => setShowKey((prev) => !prev)}
                aria-label={showKey ? '隐藏 API Key' : '显示 API Key'}
                title={showKey ? '隐藏 API Key' : '显示 API Key'}
              >
                {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            {editingId && savedKeyMasked && (
              <p className="text-[11px] text-muted-foreground">已保存密钥：{savedKeyMasked}</p>
            )}
          </div>

          <div className="space-y-1">
            <Label htmlFor="model-base-url" className="text-[12px] font-normal text-muted-foreground">
              Base URL *
            </Label>
            <Input
              id="model-base-url"
              value={baseUrl}
              onChange={(event) => setBaseUrl(event.target.value)}
              placeholder="https://api.openai.com/v1"
              maxLength={500}
              aria-label="Base URL"
              className="h-9 text-[13px]"
            />
          </div>
        </div>

        <div className="border-t border-border/70 py-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h4 className="text-[13px] font-medium">模型配置</h4>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void handleFetchModels()}
                disabled={fetching || busy}
              >
                <Download className="h-4 w-4" />
                {fetching ? '获取中…' : '获取模型列表'}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setEntries((prev) => [...prev, createEmptyEntry()])}
                disabled={busy || entries.length >= MAX_MODEL_ENTRIES}
              >
                <Plus className="h-4 w-4" />
                添加模型
              </Button>
            </div>
          </div>

          <ScrollArea className="mt-3 max-h-[480px]">
            <div className="space-y-3 pr-2">
              {entries.length === 0 ? (
                <div className="rounded-[10px] border border-dashed border-border px-3 py-6 text-center text-[12px] text-muted-foreground">
                  暂无模型，点击「添加模型」或「获取模型列表」
                </div>
              ) : (
                entries.map((entry, index) => (
                  <div key={entry.key} className="rounded-[12px]">
                    <div className="flex items-end gap-2 p-3">
                      <button
                        type="button"
                        className="mb-2 rounded p-1 text-muted-foreground hover:bg-muted"
                        onClick={() => updateEntry(entry.key, { expanded: !entry.expanded })}
                        aria-label={entry.expanded ? '收起模型配置' : '展开模型配置'}
                      >
                        {entry.expanded ? (
                          <ChevronDown className="h-4 w-4" />
                        ) : (
                          <ChevronRight className="h-4 w-4" />
                        )}
                      </button>
                      <div className="min-w-0 flex-1 space-y-1">
                        <Label
                          htmlFor={`model-id-${entry.key}`}
                          className="text-[12px] font-normal text-muted-foreground"
                        >
                          模型 ID *
                        </Label>
                        <Input
                          id={`model-id-${entry.key}`}
                          value={entry.modelId}
                          onChange={(event) => {
                            const modelId = event.target.value
                            updateEntry(entry.key, {
                              modelId,
                              // 显示名未手动修改过时跟随模型 ID
                              displayName:
                                !entry.displayName || entry.displayName === entry.modelId
                                  ? modelId
                                  : entry.displayName,
                            })
                          }}
                          placeholder="如 deepseek-chat"
                          maxLength={200}
                          aria-label={`第 ${index + 1} 个模型 ID`}
                          className="h-9 text-[13px]"
                        />
                      </div>
                      <div className="min-w-0 flex-1 space-y-1">
                        <Label
                          htmlFor={`model-display-name-${entry.key}`}
                          className="text-[12px] font-normal text-muted-foreground"
                        >
                          显示名称 *
                        </Label>
                        <Input
                          id={`model-display-name-${entry.key}`}
                          value={entry.displayName}
                          onChange={(event) =>
                            updateEntry(entry.key, { displayName: event.target.value })
                          }
                          placeholder="对话中显示的名称"
                          maxLength={200}
                          aria-label={`第 ${index + 1} 个模型显示名称`}
                          className="h-9 text-[13px]"
                        />
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        className="mb-1 text-muted-foreground hover:text-foreground"
                        onClick={() => setDeleteEntryKey(entry.key)}
                        disabled={busy}
                        title="删除该模型"
                        aria-label={`删除模型 ${entry.displayName || entry.modelId || index + 1}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>

                    {entry.expanded && (
                      <div className="border-t border-border px-3 py-3">
                        <div className="flex flex-wrap items-center gap-5">
                          <div className="flex items-center gap-2">
                            <span className="text-[12px] text-muted-foreground">支持扩展思考</span>
                            <Switch
                              checked={entry.supportsReasoning}
                              onCheckedChange={(checked) =>
                                updateEntry(entry.key, {
                                  supportsReasoning: checked,
                                  thinkingLevels: checked
                                    ? [...MODEL_THINKING_LEVEL_VALUES]
                                    : [],
                                })
                              }
                              aria-label="支持扩展思考"
                            />
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="text-[12px] text-muted-foreground">支持图片输入</span>
                            <Switch
                              checked={entry.supportsVision}
                              onCheckedChange={(checked) =>
                                updateEntry(entry.key, { supportsVision: checked })
                              }
                              aria-label="支持图片输入"
                            />
                          </div>
                        </div>

                        <div className="mt-3 grid grid-cols-2 gap-3">
                          <div className="min-w-0 space-y-1">
                            <Label
                              htmlFor={`model-context-${entry.key}`}
                              className="text-[12px] font-normal text-muted-foreground"
                            >
                              上下文窗口 *
                            </Label>
                            <Input
                              id={`model-context-${entry.key}`}
                              value={entry.contextWindow}
                              onChange={(event) =>
                                updateEntry(entry.key, { contextWindow: event.target.value })
                              }
                              inputMode="numeric"
                              aria-label={`第 ${index + 1} 个模型上下文窗口`}
                              className="h-9 text-[13px]"
                            />
                          </div>
                          <div className="min-w-0 space-y-1">
                            <Label
                              htmlFor={`model-max-output-${entry.key}`}
                              className="text-[12px] font-normal text-muted-foreground"
                            >
                              最大输出 Token *
                            </Label>
                            <Input
                              id={`model-max-output-${entry.key}`}
                              value={entry.maxOutputTokens}
                              onChange={(event) =>
                                updateEntry(entry.key, { maxOutputTokens: event.target.value })
                              }
                              inputMode="numeric"
                              aria-label={`第 ${index + 1} 个模型最大输出 Token`}
                              className="h-9 text-[13px]"
                            />
                          </div>
                        </div>

                        <div className="mt-3">
                          <div className="flex items-center justify-between">
                            {/* 思考档位默认收起，按模型独立展开 */}
                            <button
                              type="button"
                              className="flex items-center gap-1 rounded text-[12px] text-muted-foreground hover:text-foreground"
                              onClick={() =>
                                updateEntry(entry.key, { thinkingExpanded: !entry.thinkingExpanded })
                              }
                              aria-expanded={entry.thinkingExpanded}
                              aria-label={entry.thinkingExpanded ? '收起思考档位' : '展开思考档位'}
                            >
                              {entry.thinkingExpanded ? (
                                <ChevronDown className="h-3.5 w-3.5" />
                              ) : (
                                <ChevronRight className="h-3.5 w-3.5" />
                              )}
                              思考档位
                            </button>
                            <span className="text-[11px] text-muted-foreground">
                              {entry.supportsReasoning ? '勾选该模型可用的档位' : '未开启扩展思考时全部不可用'}
                            </span>
                          </div>
                          {entry.thinkingExpanded && (
                            <div className="mt-2 max-h-[220px] space-y-1.5 overflow-y-auto rounded-[10px] border border-border p-2">
                              <div className="flex items-center justify-between rounded px-1.5 py-1">
                                <span className="text-[12px]">关闭</span>
                                <span className="text-[11px] text-muted-foreground">Pi 默认</span>
                              </div>
                              {MODEL_THINKING_LEVEL_VALUES.map((level) => {
                                const levelInfo = THINKING_LEVELS.find((item) => item.value === level)
                                const checked =
                                  entry.supportsReasoning && entry.thinkingLevels.includes(level)
                                return (
                                  <label
                                    key={level}
                                    className={`flex items-center justify-between rounded px-1.5 py-1 text-[12px] ${
                                      entry.supportsReasoning ? 'cursor-pointer hover:bg-muted/60' : 'opacity-60'
                                    }`}
                                  >
                                    <span className="flex items-center gap-2">
                                      <Checkbox
                                        checked={checked}
                                        disabled={!entry.supportsReasoning || busy}
                                        onCheckedChange={() => toggleThinkingLevel(entry.key, level)}
                                        aria-label={`启用思考档位 ${levelInfo?.label ?? level}`}
                                      />
                                      {levelInfo?.label ?? level}
                                    </span>
                                    <span className="text-[11px] text-muted-foreground">
                                      {checked ? '可用' : '不可用'}
                                    </span>
                                  </label>
                                )
                              })}
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </ScrollArea>

          <div className="mt-4 flex items-center justify-end gap-2">
            {/* 操作结果统一用圆点表示（成功绿 / 失败红），紧挨「测试连通性」左侧；具体说明见悬停提示 */}
            {msg && <StatusDot ok={msg.ok} titleText={msg.text} />}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void handleTest()}
              disabled={testing || busy}
            >
              {testing ? '测试中…' : '测试连通性'}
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
            <Button type="button" size="sm" onClick={() => void handleSave()} disabled={busy}>
              {busy ? '保存中…' : editingId ? '保存修改' : '保存配置'}
            </Button>
          </div>
        </div>
          </DialogContent>
        </Dialog>
      </SettingsSection>

      <ContextRetrySection />

      <Dialog open={fetchOpen} onOpenChange={setFetchOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-[15px]">选择要添加的模型</DialogTitle>
          </DialogHeader>
          <div className="space-y-2">
            <div className="flex items-center justify-between text-[12px] text-muted-foreground">
              <span>共 {availableModels.length} 个可添加模型，已选 {selectedModels.size} 个</span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-6 px-2 text-[11px]"
                onClick={() =>
                  setSelectedModels(
                    selectedModels.size === availableModels.length
                      ? new Set()
                      : new Set(availableModels)
                  )
                }
              >
                {selectedModels.size === availableModels.length ? '取消全选' : '全选'}
              </Button>
            </div>
            <ScrollArea className="max-h-[320px] rounded-[10px] border border-border p-1">
              <div className="space-y-0.5">
                {availableModels.map((modelId) => (
                  <label
                    key={modelId}
                    className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-[13px] hover:bg-muted/60"
                  >
                    <Checkbox
                      checked={selectedModels.has(modelId)}
                      onCheckedChange={() => toggleSelectedModel(modelId)}
                      aria-label={`选择模型 ${modelId}`}
                    />
                    <span className="min-w-0 flex-1 truncate">{modelId}</span>
                  </label>
                ))}
              </div>
            </ScrollArea>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" size="sm" onClick={() => setFetchOpen(false)}>
              取消
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={confirmAddModels}
              disabled={selectedModels.size === 0}
            >
              添加所选（{selectedModels.size}）
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteProvider)}
        onOpenChange={(next) => {
          if (!next) setDeleteProvider(null)
        }}
        title="删除接口配置？"
        description={deleteProvider ? `「${deleteProvider.name}」会一并删除。` : undefined}
        confirmText="删除"
        destructive
        onConfirm={() => {
          if (!deleteProvider) return
          void handleDelete(deleteProvider)
        }}
      />

      <ConfirmDialog
        open={Boolean(deleteEntryKey)}
        onOpenChange={(next) => {
          if (!next) setDeleteEntryKey(null)
        }}
        title="删除这个模型？"
        description="保存后从该接口移除。"
        confirmText="删除"
        destructive
        onConfirm={() => {
          if (deleteEntryKey) removeEntry(deleteEntryKey)
        }}
      />
    </>
  )
}
