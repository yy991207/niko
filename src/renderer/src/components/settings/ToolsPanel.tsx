import { useCallback, useEffect, useState, type ReactElement } from 'react'
import type { ToolConfigDTO } from '@shared/schemas/settings.schema'
import { useEduMode } from '../../stores/useEduMode'
import { SKIN_ACCENT_HEX } from '../../lib/skins'
import { Switch as GlassSwitch } from '../liquid-glass/controls/Switch'

interface Props {
  open: boolean
}

export default function ToolsPanel({ open }: Props): ReactElement {
  const eduMode = useEduMode((s) => s.mode)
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
    <section className="space-y-3">
      <div className="space-y-1">
        <h3 className="text-sm font-semibold">工具</h3>
      </div>

      <ul className="space-y-1.5">
        {tools.map((item) => (
          <li
            key={item.name}
            className="flex items-center justify-between gap-2 rounded-xl border border-border/60 bg-card/60 px-3 py-2"
          >
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13px] font-medium">{item.label}</div>
              <div className="truncate text-xs text-muted-foreground">{item.name}</div>
            </div>
            <GlassSwitch
              key={`${item.name}-${eduMode}`}
              size="sm"
              label=""
              checked={item.enabled}
              disabled={busy}
              onChange={() => void handleToggle(item)}
              color={SKIN_ACCENT_HEX[eduMode]}
            />
          </li>
        ))}
      </ul>

      {msg && <p className={`px-1 text-sm ${msg.ok ? 'text-success' : 'text-destructive'}`}>{msg.text}</p>}
    </section>
  )
}
