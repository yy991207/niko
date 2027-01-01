import { useCallback, useEffect, useState, type ReactElement } from 'react'
import type { ToolConfigDTO } from '@shared/schemas/settings.schema'
import { Switch } from '../ui/switch'
import { SettingsRow, SettingsSection } from './SettingsLayout'

// 设置页「工具」：开关内置工具，切换即保存生效
export default function ToolsPanel(): ReactElement {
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
    void reload()
  }, [reload])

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
    // 保存失败提示放在分组标题下，避免占用单独的工具行
    <SettingsSection
      title="工具"
      description={msg ? (
        <span className={msg.ok ? 'text-success' : 'text-destructive'}>{msg.text}</span>
      ) : undefined}
    >
      {tools.map((item) => (
        <SettingsRow
          key={item.name}
          title={item.label}
          description={item.name}
          control={
            <Switch
              checked={item.enabled}
              disabled={busy}
              onCheckedChange={() => void handleToggle(item)}
              aria-label={item.label}
            />
          }
        />
      ))}
      {tools.length === 0 && (
        <SettingsRow title="暂无可用工具" />
      )}
    </SettingsSection>
  )
}
