import { useCallback, useEffect, useState, type ReactElement } from 'react'
import type { McpServerConfigDTO } from '@shared/schemas/settings.schema'
import { Button } from '../ui/button'
import { Card } from '../ui/card'
import { Switch } from '../ui/switch'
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

// 设置页「MCP 配置」：列出已导入的服务器，支持启停、测试、删除与 JSON 导入
export default function McpPanel({ open }: Props): ReactElement {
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
    <Card className="w-full min-w-0 overflow-hidden rounded-[14px] border-border">
      <div className="p-5 pb-3">
        <h3 className="text-[14px] font-medium">MCP 配置</h3>
        <p className="mt-1 text-[12px] leading-5 text-muted-foreground">
          管理 MCP 服务器，可逐个启用、测试连通性，或粘贴 mcp.json 批量导入。
        </p>
      </div>

      <ul className="divide-y divide-border border-t border-border">
        {servers.map((item) => (
          <li key={item.id} className="flex min-w-0 items-center justify-between gap-3 px-5 py-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="truncate text-[13px] font-medium">{item.name}</span>
                <span className="shrink-0 text-[11px] text-muted-foreground">
                  {item.transport === 'stdio' ? 'stdio' : 'http'}
                </span>
              </div>
              <div
                className="mt-0.5 truncate text-[11px] text-muted-foreground"
                title={item.transport === 'stdio' ? item.command : item.url}
              >
                {item.transport === 'stdio' ? [item.command, ...item.args].join(' ') : item.url}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Switch
                checked={item.enabled}
                disabled={busy}
                onCheckedChange={() => void handleToggle(item)}
                aria-label={`启用 MCP 服务器 ${item.name}`}
              />
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => void handleTest(item)}
                disabled={busy || testingId === item.id}
              >
                {testingId === item.id ? '测试中…' : '测试'}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                className="text-destructive"
                onClick={() => void handleDelete(item)}
                disabled={busy}
              >
                删除
              </Button>
            </div>
          </li>
        ))}
        {servers.length === 0 && (
          <li className="px-5 py-3 text-[12px] text-muted-foreground">
            暂无 MCP 服务器，可在下方粘贴 JSON 导入
          </li>
        )}
      </ul>

      <div className="border-t border-border px-5 py-3">
        <div className="text-[13px] font-medium">JSON 导入</div>
        <p className="mt-0.5 text-[12px] text-muted-foreground">
          粘贴 mcp.json 内容，导入成功后自动加入上方列表。
        </p>
        <Textarea
          value={jsonText}
          onChange={(event) => setJsonText(event.target.value)}
          placeholder={JSON_PLACEHOLDER}
          aria-label="MCP JSON"
          rows={8}
          className="mt-2 max-h-[220px] min-h-[160px] resize-none font-mono text-[12px] leading-relaxed"
        />
        {/* 底部操作栏：提示在左、导入按钮靠右下角 */}
        <div className="mt-3 flex items-center justify-end gap-3">
          {msg && (
            <span className={`truncate text-[12px] ${msg.ok ? 'text-success' : 'text-destructive'}`}>
              {msg.text}
            </span>
          )}
          <Button
            type="button"
            size="sm"
            className="shrink-0"
            onClick={() => void handleImport()}
            disabled={busy}
          >
            {busy ? '导入中…' : '导入'}
          </Button>
        </div>
      </div>
    </Card>
  )
}
