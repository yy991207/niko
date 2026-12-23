import { useCallback, useEffect, useState, type ReactElement } from 'react'
import type { McpServerConfigDTO } from '@shared/schemas/settings.schema'
import { useEduMode } from '../../stores/useEduMode'
import { SKIN_ACCENT_HEX } from '../../lib/skins'
import { GlassButton } from '../liquid-glass/glass-button'
import { Switch as GlassSwitch } from '../liquid-glass/controls/Switch'
import { Textarea } from '../ui/textarea'

interface Props {
  open: boolean
}

const JSON_PLACEHOLDER = `{
  "mcpServers": {
    "filesystem": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-filesystem", "D:\\\\study"]
    }
  }
}`

// 把主进程抛回的 Error 文本整理成可读提示
function errorText(err: unknown, fallback: string): string {
  const message = err instanceof Error ? err.message : fallback
  const idx = message.lastIndexOf('Error: ')
  return idx >= 0 ? message.slice(idx + 7) : message
}

export default function McpPanel({ open }: Props): ReactElement {
  const eduMode = useEduMode((s) => s.mode)
  const [servers, setServers] = useState<McpServerConfigDTO[]>([])
  const [jsonText, setJsonText] = useState('')
  const [busy, setBusy] = useState(false)
  const [testingId, setTestingId] = useState('')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const reload = useCallback(async (): Promise<void> => {
    try {
      setServers(await window.tutorApi.listMcpServers())
    } catch {
      setServers([])
    }
  }, [])

  useEffect(() => {
    if (!open) return
    setJsonText('')
    setMsg(null)
    void reload()
  }, [open, reload])

  const handleImport = async (): Promise<void> => {
    setMsg(null)
    if (!jsonText.trim()) {
      setMsg({ ok: false, text: '请粘贴 mcp.json 内容' })
      return
    }
    setBusy(true)
    try {
      const res = await window.tutorApi.importMcpServers({ json: jsonText })
      const parts: string[] = []
      if (res.imported.length > 0) parts.push(`已导入：${res.imported.join('、')}`)
      if (res.errors.length > 0) parts.push(`跳过 ${res.errors.length} 条：${res.errors.join('；')}`)
      setMsg({ ok: res.imported.length > 0 && res.errors.length === 0, text: parts.join('。') })
      if (res.imported.length > 0) setJsonText('')
      await reload()
    } catch (err) {
      setMsg({ ok: false, text: errorText(err, '导入失败') })
    } finally {
      setBusy(false)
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
      setMsg({ ok: true, text: `已删除服务器 ${item.name}` })
      await reload()
    } catch (err) {
      setMsg({ ok: false, text: errorText(err, '删除 MCP 服务器失败') })
    } finally {
      setBusy(false)
    }
  }

  const handleTest = async (item: McpServerConfigDTO): Promise<void> => {
    setMsg(null)
    setTestingId(item.id)
    try {
      const res = await window.tutorApi.testMcpServer({
        name: item.name,
        transport: item.transport,
        command: item.command,
        args: item.args,
        env: item.env,
        url: item.url,
        headers: item.headers,
        enabled: item.enabled,
      })
      const text =
        res.tools.length > 0
          ? `${item.name}：${res.message}（${res.tools.join('、')}）`
          : `${item.name}：${res.message}`
      setMsg({ ok: res.ok, text })
    } catch (err) {
      setMsg({ ok: false, text: errorText(err, '测试连接失败') })
    } finally {
      setTestingId('')
    }
  }

  return (
    <section className="space-y-3">
      <div className="space-y-1">
        <h3 className="text-sm font-semibold">MCP 配置</h3>
      </div>

      <ul className="space-y-1.5">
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
              onClick={() => void handleTest(item)}
              disabled={busy || testingId === item.id}
            >
              {testingId === item.id ? '测试中…' : '测试'}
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
        <div className="text-[13px] font-medium">JSON 导入</div>
        <Textarea
          value={jsonText}
          onChange={(event) => setJsonText(event.target.value)}
          placeholder={JSON_PLACEHOLDER}
          aria-label="MCP JSON"
          rows={8}
          className="max-h-[220px] min-h-[160px] resize-none font-mono text-[12px] leading-relaxed"
        />
        <div className="flex flex-wrap items-center gap-2">
          <GlassButton
            type="button"
            size="sm"
            material="tinted"
            className="text-foreground"
            onClick={() => void handleImport()}
            disabled={busy}
          >
            {busy ? '导入中…' : '导入'}
          </GlassButton>
          {msg && (
            <span className={`text-sm ${msg.ok ? 'text-success' : 'text-destructive'}`}>{msg.text}</span>
          )}
        </div>
      </div>
    </section>
  )
}
