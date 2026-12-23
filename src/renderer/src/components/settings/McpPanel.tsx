import { useCallback, useEffect, useState, type ReactElement } from 'react'
import type { McpServerConfigDTO } from '@shared/schemas/settings.schema'
import { useEduMode } from '../../stores/useEduMode'
import { SKIN_ACCENT_HEX } from '../../lib/skins'
import { GlassButton } from '../liquid-glass/glass-button'
import { GlassInput } from '../liquid-glass/glass-input'
import { GlassSelect } from '../liquid-glass/glass-select'
import { Switch as GlassSwitch } from '../liquid-glass/controls/Switch'
import { Textarea } from '../ui/textarea'

interface Props {
  open: boolean
}

interface FormState {
  id: string | null
  name: string
  transport: 'stdio' | 'http'
  command: string
  argsText: string
  envText: string
  url: string
  headersText: string
  enabled: boolean
}

const EMPTY_FORM: FormState = {
  id: null,
  name: '',
  transport: 'stdio',
  command: '',
  argsText: '',
  envText: '',
  url: '',
  headersText: '',
  enabled: true,
}

// 把主进程抛回的 Error 文本整理成可读提示
function errorText(err: unknown, fallback: string): string {
  const message = err instanceof Error ? err.message : fallback
  const idx = message.lastIndexOf('Error: ')
  return idx >= 0 ? message.slice(idx + 7) : message
}

// 每行一条「键=值」或「键: 值」，按第一个分隔符切开，空行忽略
function parseLines(text: string, separator: '=' | ':'): Record<string, string> {
  const result: Record<string, string> = {}
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed) continue
    const idx = trimmed.indexOf(separator)
    if (idx <= 0) continue
    const key = trimmed.slice(0, idx).trim()
    const value = trimmed.slice(idx + 1).trim()
    if (key) result[key] = value
  }
  return result
}

function formatLines(record: Record<string, string>, separator: '=' | ':'): string {
  return Object.entries(record)
    .map(([key, value]) => `${key}${separator === '=' ? '=' : ': '}${value}`)
    .join('\n')
}

export default function McpPanel({ open }: Props): ReactElement {
  const eduMode = useEduMode((s) => s.mode)
  const [servers, setServers] = useState<McpServerConfigDTO[]>([])
  const [form, setForm] = useState<FormState>(EMPTY_FORM)
  const [busy, setBusy] = useState(false)
  const [testing, setTesting] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [tools, setTools] = useState<string[]>([])

  const reload = useCallback(async (): Promise<void> => {
    try {
      setServers(await window.tutorApi.listMcpServers())
    } catch {
      setServers([])
    }
  }, [])

  useEffect(() => {
    if (!open) return
    setForm(EMPTY_FORM)
    setMsg(null)
    setTools([])
    void reload()
  }, [open, reload])

  const startEdit = (item: McpServerConfigDTO): void => {
    setMsg(null)
    setTools([])
    setForm({
      id: item.id,
      name: item.name,
      transport: item.transport,
      command: item.command,
      argsText: item.args.join('\n'),
      envText: formatLines(item.env, '='),
      url: item.url,
      headersText: formatLines(item.headers, ':'),
      enabled: item.enabled,
    })
  }

  const buildInput = () => ({
    name: form.name.trim(),
    transport: form.transport,
    command: form.transport === 'stdio' ? form.command.trim() : '',
    args:
      form.transport === 'stdio'
        ? form.argsText.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
        : [],
    env: form.transport === 'stdio' ? parseLines(form.envText, '=') : {},
    url: form.transport === 'http' ? form.url.trim() : '',
    headers: form.transport === 'http' ? parseLines(form.headersText, ':') : {},
    enabled: form.enabled,
  })

  const handleSave = async (): Promise<void> => {
    setMsg(null)
    const input = buildInput()
    if (!input.name) {
      setMsg({ ok: false, text: '请填写服务器名称（字母、数字、下划线或连字符）' })
      return
    }
    if (form.transport === 'stdio' && !input.command) {
      setMsg({ ok: false, text: '请填写启动命令（如 npx）' })
      return
    }
    if (form.transport === 'http' && !input.url) {
      setMsg({ ok: false, text: '请填写 MCP 服务地址' })
      return
    }
    setBusy(true)
    try {
      await window.tutorApi.saveMcpServer({ id: form.id ?? undefined, ...input })
      setMsg({ ok: true, text: form.id ? `已更新服务器 ${input.name}，下一次对话自动生效` : `已添加服务器 ${input.name}，下一次对话自动生效` })
      setForm(EMPTY_FORM)
      setTools([])
      await reload()
    } catch (err) {
      setMsg({ ok: false, text: errorText(err, '保存 MCP 服务器失败') })
    } finally {
      setBusy(false)
    }
  }

  const handleTest = async (): Promise<void> => {
    setMsg(null)
    setTools([])
    setTesting(true)
    try {
      const res = await window.tutorApi.testMcpServer(buildInput())
      setMsg({ ok: res.ok, text: res.message })
      setTools(res.tools)
    } catch (err) {
      setMsg({ ok: false, text: errorText(err, '测试连接失败') })
    } finally {
      setTesting(false)
    }
  }

  const handleToggle = async (item: McpServerConfigDTO): Promise<void> => {
    setMsg(null)
    setBusy(true)
    try {
      await window.tutorApi.saveMcpServer({
        id: item.id,
        name: item.name,
        transport: item.transport,
        command: item.command,
        args: item.args,
        env: item.env,
        url: item.url,
        headers: item.headers,
        enabled: !item.enabled,
      })
      await reload()
    } catch (err) {
      setMsg({ ok: false, text: errorText(err, '切换启用状态失败') })
    } finally {
      setBusy(false)
    }
  }

  const handleDelete = async (item: McpServerConfigDTO): Promise<void> => {
    setMsg(null)
    setBusy(true)
    try {
      await window.tutorApi.deleteMcpServer(item.id)
      if (form.id === item.id) setForm(EMPTY_FORM)
      setMsg({ ok: true, text: `已删除服务器 ${item.name}` })
      await reload()
    } catch (err) {
      setMsg({ ok: false, text: errorText(err, '删除 MCP 服务器失败') })
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="space-y-3">
      <div className="space-y-1">
        <h3 className="text-sm font-semibold">MCP 配置</h3>
        <p className="px-1 text-xs text-muted-foreground">
          添加 MCP 服务器后，模型可直接调用它提供的工具。stdio 服务器由主进程启动子进程并回收，http 服务器由主进程直接请求；保存后下一次对话自动生效。
        </p>
      </div>

      <ul className="space-y-1.5">
        {servers.length === 0 && (
          <li className="rounded-xl border border-dashed border-border/60 px-3 py-3 text-[13px] text-muted-foreground">
            还没有配置 MCP 服务器，在下方添加。
          </li>
        )}
        {servers.map((item) => (
          <li
            key={item.id}
            className="flex items-center justify-between gap-2 rounded-xl border border-border/60 bg-card/60 px-3 py-2"
          >
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13px] font-medium">
                {item.name}
                <span className="ml-2 text-xs font-normal text-muted-foreground">
                  {item.transport === 'stdio' ? 'stdio' : 'http'}
                </span>
              </div>
              <div
                className="truncate text-xs text-muted-foreground"
                title={item.transport === 'stdio' ? item.command : item.url}
              >
                {item.transport === 'stdio' ? [item.command, ...item.args].join(' ') : item.url}
              </div>
            </div>
            <GlassSwitch
              key={`${item.id}-${eduMode}`}
              size="sm"
              label=""
              checked={item.enabled}
              disabled={busy}
              onChange={() => void handleToggle(item)}
              color={SKIN_ACCENT_HEX[eduMode]}
            />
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
        <div className="text-[13px] font-medium">{form.id ? '编辑 MCP 服务器' : '添加 MCP 服务器'}</div>
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-0.5">
            <span className="block px-1 text-xs text-muted-foreground">名称</span>
            <GlassInput
              size="sm"
              value={form.name}
              onValueChange={(next) => setForm((prev) => ({ ...prev, name: next }))}
              placeholder="例如 filesystem"
              aria-label="MCP 服务器名称"
              clearable={false}
              className="w-full"
            />
          </div>
          <GlassSelect
            label="传输方式"
            value={form.transport}
            onValueChange={(next) => {
              if (next === 'stdio' || next === 'http') setForm((prev) => ({ ...prev, transport: next }))
            }}
            options={[
              { value: 'stdio', label: 'stdio（本机命令）' },
              { value: 'http', label: 'http（远程地址）' },
            ]}
            className="w-full"
          />
        </div>

        {form.transport === 'stdio' ? (
          <>
            <div className="space-y-0.5">
              <span className="block px-1 text-xs text-muted-foreground">启动命令</span>
              <GlassInput
                size="sm"
                value={form.command}
                onValueChange={(next) => setForm((prev) => ({ ...prev, command: next }))}
                placeholder="例如 npx"
                aria-label="启动命令"
                clearable={false}
                className="w-full"
              />
            </div>
            <div className="space-y-0.5">
              <span className="block px-1 text-xs text-muted-foreground">参数（每行一个）</span>
              <Textarea
                value={form.argsText}
                onChange={(event) => setForm((prev) => ({ ...prev, argsText: event.target.value }))}
                placeholder={'-y\n@modelcontextprotocol/server-filesystem\nD:\\study'}
                aria-label="启动参数"
                rows={3}
                className="max-h-32 min-h-[64px] resize-none text-[13px]"
              />
            </div>
            <div className="space-y-0.5">
              <span className="block px-1 text-xs text-muted-foreground">环境变量（每行 键=值，可留空）</span>
              <Textarea
                value={form.envText}
                onChange={(event) => setForm((prev) => ({ ...prev, envText: event.target.value }))}
                placeholder="API_KEY=xxxx"
                aria-label="环境变量"
                rows={2}
                className="max-h-28 min-h-[52px] resize-none text-[13px]"
              />
            </div>
          </>
        ) : (
          <>
            <div className="space-y-0.5">
              <span className="block px-1 text-xs text-muted-foreground">服务地址</span>
              <GlassInput
                size="sm"
                value={form.url}
                onValueChange={(next) => setForm((prev) => ({ ...prev, url: next }))}
                placeholder="https://example.com/mcp"
                aria-label="服务地址"
                clearable={false}
                className="w-full"
              />
            </div>
            <div className="space-y-0.5">
              <span className="block px-1 text-xs text-muted-foreground">请求头（每行 键: 值，可留空）</span>
              <Textarea
                value={form.headersText}
                onChange={(event) => setForm((prev) => ({ ...prev, headersText: event.target.value }))}
                placeholder="Authorization: Bearer xxxx"
                aria-label="请求头"
                rows={2}
                className="max-h-28 min-h-[52px] resize-none text-[13px]"
              />
            </div>
          </>
        )}

        <div className="flex items-center justify-between">
          <GlassSwitch
            key={`form-${eduMode}`}
            size="sm"
            label="启用"
            checked={form.enabled}
            onChange={(next) => setForm((prev) => ({ ...prev, enabled: next }))}
            color={SKIN_ACCENT_HEX[eduMode]}
          />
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
            {form.id ? '保存修改' : '添加服务器'}
          </GlassButton>
          <GlassButton
            type="button"
            size="sm"
            material="clear"
            className="text-foreground"
            onClick={() => void handleTest()}
            disabled={testing}
          >
            {testing ? '测试中…' : '测试连接'}
          </GlassButton>
          {form.id && (
            <GlassButton
              type="button"
              size="sm"
              material="clear"
              className="text-foreground"
              onClick={() => {
                setForm(EMPTY_FORM)
                setTools([])
                setMsg(null)
              }}
              disabled={busy}
            >
              取消编辑
            </GlassButton>
          )}
        </div>
        {msg && (
          <div className="space-y-1">
            <p className={`px-1 text-sm ${msg.ok ? 'text-success' : 'text-destructive'}`}>{msg.text}</p>
            {tools.length > 0 && (
              <div className="max-h-24 overflow-y-auto rounded-lg border border-border/60 bg-card/40 px-2 py-1 text-xs text-muted-foreground">
                {tools.join('、')}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  )
}
