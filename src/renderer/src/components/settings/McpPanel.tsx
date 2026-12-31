import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react'
import type { McpServerConfigDTO } from '@shared/schemas/settings.schema'
import { Trash2 } from 'lucide-react'
import { Button } from '../ui/button'
import { Switch } from '../ui/switch'
import { Textarea } from '../ui/textarea'
import { SettingsFeedback, SettingsRow, SettingsSection, SuccessDot } from './SettingsLayout'
import ConfirmDialog from '../common/ConfirmDialog'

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
  // 删除服务器的二次确认目标
  const [deleteTarget, setDeleteTarget] = useState<McpServerConfigDTO | null>(null)
  const [testingId, setTestingId] = useState('')
  // 每个服务器的连接测试结果：只在所属行内展示状态，不列具体工具
  const [statusMap, setStatusMap] = useState<Record<string, { ok: boolean; text: string; title?: string }>>({})
  // 每个服务器最近一次测试的令牌：用于避免旧的 3 秒定时器提前清掉新结果
  const testToken = useRef<Record<string, number>>({})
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
      // 成功只回绿点（3 秒后消失），失败保留文字并用悬浮提示展示原因
      const token = (testToken.current[item.id] = (testToken.current[item.id] ?? 0) + 1)
      setStatusMap((prev) => ({
        ...prev,
        [item.id]: res.ok
          ? { ok: true, text: '' }
          : { ok: false, text: '连接失败', title: res.message },
      }))
      if (res.ok) {
        window.setTimeout(() => {
          if (testToken.current[item.id] !== token) return
          setStatusMap((prev) => {
            const next = { ...prev }
            delete next[item.id]
            return next
          })
        }, 3000)
      }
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
                {statusMap[item.id] &&
                  (statusMap[item.id].ok ? (
                    <span className="mr-1 flex items-center">
                      <SuccessDot />
                    </span>
                  ) : (
                    <span
                      title={statusMap[item.id].title}
                      className="mr-1 whitespace-nowrap text-[12px] text-destructive"
                    >
                      连接失败
                    </span>
                  ))}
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
                  size="icon-sm"
                  className="text-muted-foreground hover:text-foreground"
                  onClick={() => setDeleteTarget(item)}
                  disabled={busy}
                  aria-label={`删除服务器 ${item.name}`}
                  title={`删除服务器 ${item.name}`}
                >
                  <Trash2 className="h-4 w-4" />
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

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(next) => {
          if (!next) setDeleteTarget(null)
        }}
        title="删除这个服务器？"
        description={deleteTarget ? `「${deleteTarget.name}」会从列表中移除。` : undefined}
        confirmText="删除"
        destructive
        onConfirm={() => {
          if (deleteTarget) void handleDelete(deleteTarget)
        }}
      />
    </>
  )
}
