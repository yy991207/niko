import { useCallback, useEffect, useState, type ReactElement } from 'react'
import type { McpServerConfigDTO } from '@shared/schemas/settings.schema'
import { cn } from '../../lib/utils'
import { Button } from '../ui/button'
import { Switch } from '../ui/switch'
import { Textarea } from '../ui/textarea'
import { SettingsFeedback, SettingsRow, SettingsSection } from './SettingsLayout'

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
export default function McpPanel(): ReactElement {
  const [servers, setServers] = useState<McpServerConfigDTO[]>([])
  const [jsonText, setJsonText] = useState('')
  const [busy, setBusy] = useState(false)
  const [testingId, setTestingId] = useState('')
  // 每个服务器的连接测试结果：只在所属行内展示状态，不列具体工具
  const [statusMap, setStatusMap] = useState<Record<string, { ok: boolean; text: string; title?: string }>>({})
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const reload = useCallback(async (): Promise<void> => {
    try {
      setServers(await window.tutorApi.listMcpServers())
    } catch {
      setServers([])
    }
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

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
    setStatusMap((prev) => {
      const next = { ...prev }
      delete next[item.id]
      return next
    })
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
      // 成功只回「连接成功」，失败回原始错误信息作为��浮提示
      setStatusMap((prev) => ({
        ...prev,
        [item.id]: res.ok
          ? { ok: true, text: '连接成功' }
          : { ok: false, text: '连接失败', title: res.message },
      }))
    } catch (err) {
      setStatusMap((prev) => ({
        ...prev,
        [item.id]: { ok: false, text: '连接失败', title: errorText(err, '测试连接失败') },
      }))
    } finally {
      setTestingId('')
    }
  }

  return (
    <>
      <SettingsSection title="MCP 服务器">
        {msg && <SettingsRow title="提示" description={<SettingsFeedback msg={msg} />} />}
        {servers.map((item) => (
          <SettingsRow
            key={item.id}
            title={item.name}
            description={
              <span className="block truncate" title={item.transport === 'stdio' ? item.command : item.url}>
                {item.transport === 'stdio' ? 'stdio' : 'http'} ·{' '}
                {item.transport === 'stdio' ? [item.command, ...item.args].join(' ') : item.url}
              </span>
            }
            control={
              <>
                {statusMap[item.id] && (
                  <span
                    title={statusMap[item.id].title}
                    className={cn(
                      'mr-1 whitespace-nowrap text-[12px]',
                      statusMap[item.id].ok ? 'text-success' : 'text-destructive'
                    )}
                  >
                    {statusMap[item.id].text}
                  </span>
                )}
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
                <Switch
                  checked={item.enabled}
                  disabled={busy}
                  onCheckedChange={() => void handleToggle(item)}
                  aria-label={`启用 MCP 服务器 ${item.name}`}
                />
              </>
            }
          />
        ))}
        {servers.length === 0 && (
          <SettingsRow title="暂无 MCP 服务器" description="可在下方粘贴 JSON 导入" />
        )}
      </SettingsSection>

      <SettingsSection title="JSON 导入">
        <SettingsRow title="mcp.json 内容" description="粘贴 mcp.json 内容，导入成功后自动加入上方列表">
          <Textarea
            value={jsonText}
            onChange={(event) => setJsonText(event.target.value)}
            placeholder={JSON_PLACEHOLDER}
            aria-label="MCP JSON"
            rows={8}
            className="mt-3 max-h-[220px] min-h-[160px] resize-none font-mono text-[12px] leading-relaxed"
          />
          <div className="mt-3 flex items-center justify-end">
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
        </SettingsRow>
      </SettingsSection>
    </>
  )
}
