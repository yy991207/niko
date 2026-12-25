import { useCallback, useEffect, useState, type ReactElement } from 'react'
import type { PluginConfigDTO } from '@shared/schemas/settings.schema'
import { Card } from '../ui/card'
import { Switch } from '../ui/switch'

interface Props {
  open: boolean
}

// 设置页「插件配置」：开关随应用安装的 Pi 扩展包，切换即保存，下一次对话生效
export default function PluginsPanel({ open }: Props): ReactElement {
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
    if (!open) return
    setMsg(null)
    void reload()
  }, [open, reload])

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
    <Card className="rounded-[14px] border-[#ececec]">
      <div className="p-5 pb-3">
        <h3 className="text-[14px] font-medium">插件配置</h3>
        <p className="mt-1 text-[12px] leading-5 text-muted-foreground">
          开启或关闭插件，修改后在下一次对话生效。
        </p>
      </div>

      <ul className="divide-y divide-[#f0f0f0] border-t border-[#f0f0f0]">
        {plugins.map((item) => (
          <li key={item.id} className="flex items-center justify-between gap-4 px-5 py-3">
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13px] font-medium">{item.label}</div>
              <div className="mt-0.5 text-[11px] leading-5 text-muted-foreground">
                {item.description}
              </div>
            </div>
            <Switch
              checked={item.enabled}
              disabled={busy}
              onCheckedChange={() => void handleToggle(item)}
              aria-label={item.label}
            />
          </li>
        ))}
        {plugins.length === 0 && (
          <li className="px-5 py-3 text-[12px] text-muted-foreground">暂无可用插件</li>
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
