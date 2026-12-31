import { useEffect, useState, type ReactElement } from 'react'
import { Input } from '../ui/input'
import { Switch } from '../ui/switch'
import { SettingsRow, SettingsSection } from './SettingsLayout'

// 设置页「大模型 -> 上下文与重试」：集中管理自动上下文压缩策略与失败重试次数
export default function ContextRetrySection(): ReactElement {
  const [compactionEnabled, setCompactionEnabled] = useState(true)
  const [compactionThreshold, setCompactionThreshold] = useState('80')
  const [retryEnabled, setRetryEnabled] = useState(true)
  const [retryMaxRetries, setRetryMaxRetries] = useState('2')
  // 保存时一并回传 Agent 面板维护的字段，避免覆盖用户在 AGENTS.md / 思考强度里的设置
  const [agentsMd, setAgentsMd] = useState('')
  const [thinkingLevel, setThinkingLevel] = useState<'off' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max'>('medium')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    window.tutorApi
      .getAgentSettings()
      .then((value) => {
        setAgentsMd(value.agentsMd)
        setThinkingLevel(value.thinkingLevel)
        setCompactionEnabled(value.compactionEnabled)
        setCompactionThreshold(String(value.compactionThreshold))
        setRetryEnabled(value.retryEnabled)
        setRetryMaxRetries(String(value.retryMaxRetries ?? 2))
      })
      .catch(() => {
        setCompactionEnabled(true)
        setCompactionThreshold('80')
        setRetryEnabled(true)
        setRetryMaxRetries('2')
      })
  }, [])

  // 即时保存：阈值收敛到 10~95，重试次数收敛到 1~5，未修改的字段沿用当前值
  const persist = async (next: {
    compactionEnabled?: boolean
    compactionThreshold?: number
    retryEnabled?: boolean
    retryMaxRetries?: number
  }): Promise<void> => {
    setBusy(true)
    try {
      const parsedThreshold = Number.parseInt(compactionThreshold, 10)
      const threshold = Math.min(95, Math.max(10, Number.isFinite(parsedThreshold) ? parsedThreshold : 80))
      const parsedRetries = Number.parseInt(retryMaxRetries, 10)
      const maxRetries = Math.min(5, Math.max(1, Number.isFinite(parsedRetries) ? parsedRetries : 2))
      setCompactionThreshold(String(next.compactionThreshold ?? threshold))
      setRetryMaxRetries(String(next.retryMaxRetries ?? maxRetries))
      await window.tutorApi.saveAgentSettings({
        agentsMd,
        thinkingLevel,
        compactionEnabled: next.compactionEnabled ?? compactionEnabled,
        compactionThreshold: next.compactionThreshold ?? threshold,
        retryEnabled: next.retryEnabled ?? retryEnabled,
        retryMaxRetries: next.retryMaxRetries ?? maxRetries,
      })
      window.dispatchEvent(new Event('tutor:model-config-updated'))
    } catch (err) {
      console.error('保存上下文与重试设置失败：', err)
    } finally {
      setBusy(false)
    }
  }

  return (
    <SettingsSection title="上下文与重试">
      <SettingsRow
        title="上下文压缩"
        description="多轮会话接近上下文上限时自动摘要"
        control={
          <Switch
            checked={compactionEnabled}
            disabled={busy}
            onCheckedChange={(checked) => {
              setCompactionEnabled(checked)
              void persist({ compactionEnabled: checked })
            }}
            aria-label="上下文压缩"
          />
        }
      />

      {/* 压缩阈值作为上下文压缩的子项，开启后才显示；默认 80%，失焦空值回退 80 */}
      {compactionEnabled && (
        <SettingsRow
          className="pl-4"
          title="压缩阈值"
          description="上下文用量超过模型窗口的该比例时自动压缩（10~95）"
          control={
            <div className="flex items-center gap-1.5">
              <Input
                value={compactionThreshold}
                onChange={(event) =>
                  setCompactionThreshold(event.target.value.replace(/[^0-9]/g, ''))
                }
                onBlur={() => {
                  if (!compactionThreshold.trim()) setCompactionThreshold('80')
                  void persist({ compactionThreshold: Number(compactionThreshold) })
                }}
                placeholder="80"
                aria-label="压缩阈值"
                inputMode="numeric"
                className="h-9 w-[88px] text-right text-[13px]"
              />
              <span className="text-[12px] text-muted-foreground">%</span>
            </div>
          }
        />
      )}

      <SettingsRow
        title="失败重试"
        description="请求失败时自动重试，可设置最大重试次数（1~5 次）"
        control={
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1.5">
              <Input
                value={retryMaxRetries}
                onChange={(event) => setRetryMaxRetries(event.target.value)}
                onBlur={() => void persist({ retryMaxRetries: Number(retryMaxRetries) })}
                disabled={!retryEnabled || busy}
                aria-label="最大重试次数"
                inputMode="numeric"
                className="h-9 w-[64px] text-right text-[13px] disabled:opacity-50"
              />
              <span className="text-[12px] text-muted-foreground">次</span>
            </div>
            <Switch
              checked={retryEnabled}
              disabled={busy}
              onCheckedChange={(checked) => {
                setRetryEnabled(checked)
                void persist({ retryEnabled: checked })
              }}
              aria-label="失败重试"
            />
          </div>
        }
      />
    </SettingsSection>
  )
}
