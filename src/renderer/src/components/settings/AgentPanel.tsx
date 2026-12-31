import { Maximize2, Minimize2 } from 'lucide-react'
import { useEffect, useState, type ReactElement } from 'react'
import type { AgentSettingsDTO, ThinkingLevelValue } from '@shared/schemas/settings.schema'
import { cn } from '@renderer/lib/utils'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import { Switch } from '../ui/switch'
import { Textarea } from '../ui/textarea'
import { SettingsFeedback, SettingsRow, SettingsSection } from './SettingsLayout'

// 设置页「Agent」：编辑 AGENTS.md、压缩阈值与失败重试，改动即保存
export default function AgentPanel(): ReactElement {
  const [agentsMd, setAgentsMd] = useState('')
  const [thinkingLevel, setThinkingLevel] = useState<ThinkingLevelValue>('medium')
  const [compactionEnabled, setCompactionEnabled] = useState(true)
  const [retryEnabled, setRetryEnabled] = useState(true)
  const [compactionThreshold, setCompactionThreshold] = useState('80')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [expanded, setExpanded] = useState(false)

  useEffect(() => {
    window.tutorApi
      .getAgentSettings()
      .then((value) => {
        setAgentsMd(value.agentsMd)
        setThinkingLevel(value.thinkingLevel)
        setCompactionEnabled(value.compactionEnabled)
        setRetryEnabled(value.retryEnabled)
        setCompactionThreshold(String(value.compactionThreshold))
      })
      .catch(() => {
        setAgentsMd('')
        setThinkingLevel('medium')
        setCompactionEnabled(true)
        setRetryEnabled(true)
        setCompactionThreshold('80')
      })
  }, [])

  // 即时保存：未传的字段沿用当前状态，阈值先收敛到 10~95
  const persist = async (next: Partial<AgentSettingsDTO>): Promise<void> => {
    setMsg(null)
    setBusy(true)
    try {
      const parsed = Number.parseInt(compactionThreshold, 10)
      const threshold = Math.min(95, Math.max(10, Number.isFinite(parsed) ? parsed : 80))
      setCompactionThreshold(String(threshold))
      await window.tutorApi.saveAgentSettings({
        agentsMd: next.agentsMd ?? agentsMd,
        thinkingLevel: next.thinkingLevel ?? thinkingLevel,
        compactionEnabled: next.compactionEnabled ?? compactionEnabled,
        retryEnabled: next.retryEnabled ?? retryEnabled,
        compactionThreshold: next.compactionThreshold ?? threshold,
      })
      window.dispatchEvent(new Event('tutor:model-config-updated'))
      setMsg({ ok: true, text: '已保存，下一次对话生效' })
    } catch {
      setMsg({ ok: false, text: '保存失败，请重试' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <SettingsSection title="Agent">
      <SettingsRow
        title="AGENTS.md"
        description="作为上下文文件注入系统提示词，留空表示不注入"
        control={
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-expanded={expanded}
            aria-label={expanded ? '收起 AGENTS.md 编辑区' : '放大 AGENTS.md 编辑区'}
            title={expanded ? '收起' : '放大'}
            onClick={() => setExpanded((prev) => !prev)}
          >
            {expanded ? <Minimize2 /> : <Maximize2 />}
          </Button>
        }
      >
        <Textarea
          value={agentsMd}
          onChange={(event) => setAgentsMd(event.target.value)}
          onBlur={() => void persist({ agentsMd })}
          aria-label="AGENTS.md"
          rows={8}
          className={cn(
            'mt-3 resize-none text-[13px] leading-relaxed transition-[max-height,min-height] duration-200',
            expanded ? 'min-h-[420px] max-h-[60vh]' : 'max-h-[220px] min-h-[150px]'
          )}
        />
      </SettingsRow>

      <SettingsRow
        title="压缩阈值"
        description="上下文用量超过模型窗口的该比例时自动压缩（10~95）"
        control={
          <div className="flex items-center gap-1.5">
            <Input
              value={compactionThreshold}
              onChange={(event) => setCompactionThreshold(event.target.value)}
              onBlur={() => void persist({ compactionThreshold: Number(compactionThreshold) })}
              aria-label="压缩阈值"
              inputMode="numeric"
              className="h-9 w-[88px] text-right text-[13px]"
            />
            <span className="text-[12px] text-muted-foreground">%</span>
          </div>
        }
      />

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

      <SettingsRow
        title="失败重试"
        description="请求失败时自动重试"
        control={
          <Switch
            checked={retryEnabled}
            disabled={busy}
            onCheckedChange={(checked) => {
              setRetryEnabled(checked)
              void persist({ retryEnabled: checked })
            }}
            aria-label="失败重试"
          />
        }
      />

      {msg && <SettingsRow title="保存提示" description={<SettingsFeedback msg={msg} />} />}
    </SettingsSection>
  )
}
