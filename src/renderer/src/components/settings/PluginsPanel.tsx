import { useCallback, useEffect, useState, type ReactElement } from 'react'
import type { PluginConfigDTO } from '@shared/schemas/settings.schema'
import { Switch } from '../ui/switch'
import { SettingsRow, SettingsSection } from './SettingsLayout'

// 设置页「插件配置」：开关随应用安装的 Pi 扩展包，切换即保存，下一次对话生效
export default function PluginsPanel(): ReactElement {
  const [plugins, setPlugins] = useState<PluginConfigDTO[]>([])
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const reload = useCallback(async (): Promise<void> => {
    try {
      setPlugins(await window.tutorApi.getPlugins())
    } catch {
      setPlugins([])
    }
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  const handleToggle = async (item: PluginConfigDTO): Promise<void> => {
    setMsg(null)
    setBusy(true)
    const next = plugins.map((plugin) =>
      plugin.id === item.id ? { ...plugin, enabled: !plugin.enabled } : plugin
    )
    try {
      await window.tutorApi.savePlugins({
        enabled: next.filter((plugin) => plugin.enabled).map((plugin) => plugin.id),
      })
      setPlugins(next)
    } catch {
      setMsg({ ok: false, text: '保存失败，请重试' })
    } finally {
      setBusy(false)
    }
  }

  return (
    // 保存失败提示放在分组标题下，避免占用单独的开关行
    <SettingsSection
      title="插件"
      description={msg ? (
        <span className={msg.ok ? 'text-success' : 'text-destructive'}>{msg.text}</span>
      ) : undefined}
    >
      {plugins.map((item) => (
        <SettingsRow
          key={item.id}
          title={item.label}
          description={item.description}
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
      {plugins.length === 0 && <SettingsRow title="暂无可用插件" />}
    </SettingsSection>
  )
}
