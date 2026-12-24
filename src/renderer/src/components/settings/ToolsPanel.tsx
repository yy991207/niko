import { useCallback, useEffect, useState, type ReactElement } from 'react'
import type { ToolConfigDTO } from '@shared/schemas/settings.schema'
import { Card } from '../ui/card'
import { Switch } from '../ui/switch'

interface Props {
  open: boolean
}

// 设置页「工具」：开关内置工具，切换即保存
export default function ToolsPanel({ open }: Props): ReactElement {
  const [tools, setTools] = useState<ToolConfigDTO[]>([])
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const reload = useCallback(async (): Promise<void> => {
    try {
      setTools(await window.tutorApi.getTools())
    } catch {
      setTools([])
    }
  }, [])

  useEffect(() => {
    if (!open) return
    setMsg(null)
    void reload()
  }, [open, reload])

  const handleToggle = async (item: ToolConfigDTO): Promise<void> => {
    setMsg(null)
    setBusy(true)
    const next = tools.map((tool) => (tool.name === item.name ? { ...tool, enabled: !tool.enabled } : tool))
    try {
      await window.tutorApi.saveTools({ enabled: next.filter((tool) => tool.enabled).map((tool) => tool.name) })
      setTools(next)
    } catch {
      setMsg({ ok: false, text: '保存失败，请重试' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="rounded-[14px] border-[#ececec]">
      <div className="p-5 pb-3">
        <h3 className="text-[14px] font-medium">工具</h3>
        <p className="mt-1 text-[12px] leading-5 text-muted-foreground">
          开启或关闭内置工具，修改后立即生效。
        </p>
      </div>

      <ul className="divide-y divide-[#f0f0f0] border-t border-[#f0f0f0]">
        {tools.map((item) => (
          <li key={item.name} className="flex items-center justify-between gap-4 px-5 py-3">
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13px] font-medium">{item.label}</div>
              <div className="mt-0.5 truncate text-[11px] text-muted-foreground">{item.name}</div>
            </div>
            <Switch
              checked={item.enabled}
              disabled={busy}
              onCheckedChange={() => void handleToggle(item)}
              aria-label={item.label}
            />
          </li>
        ))}
        {tools.length === 0 && (
          <li className="px-5 py-3 text-[12px] text-muted-foreground">暂无可用工具</li>
        )}
      </ul>

      {msg && (
        <div className="border-t border-[#f0f0f0] px-5 py-3">
          <p className={`text-[12px] ${msg.ok ? 'text-success' : 'text-destructive'}`}>
            {msg.text}
          </p>
        </div>
      )}
    </Card>
  )
}
