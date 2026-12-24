import { useEffect, useState, type ReactElement } from 'react'
import { THINKING_LEVELS, type ThinkingLevelValue } from '@shared/schemas/settings.schema'
import { GlassButton } from '../liquid-glass/glass-button'
import { GlassInput } from '../liquid-glass/glass-input'
import { GlassSelect } from '../liquid-glass/glass-select'
import { Switch as GlassSwitch } from '../liquid-glass/controls/Switch'
import { Textarea } from '../ui/textarea'
import { useEduMode } from '../../stores/useEduMode'
import { SKIN_ACCENT_HEX } from '../../lib/skins'

interface Props {
  open: boolean
}

export default function AgentPanel({ open }: Props): ReactElement {
  const eduMode = useEduMode((s) => s.mode)
  const [agentsMd, setAgentsMd] = useState('')
  const [thinkingLevel, setThinkingLevel] = useState<ThinkingLevelValue>('medium')
  const [compactionEnabled, setCompactionEnabled] = useState(true)
  const [retryEnabled, setRetryEnabled] = useState(true)
  const [contextWindow, setContextWindow] = useState('128000')
  const [compactionThreshold, setCompactionThreshold] = useState('80')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  useEffect(() => {
    if (!open) return
    setMsg(null)
    window.tutorApi
      .getAgentSettings()
      .then((value) => {
        setAgentsMd(value.agentsMd)
        setThinkingLevel(value.thinkingLevel)
        setCompactionEnabled(value.compactionEnabled)
        setRetryEnabled(value.retryEnabled)
        setContextWindow(String(value.contextWindow))
        setCompactionThreshold(String(value.compactionThreshold))
      })
      .catch(() => {
        setAgentsMd('')
        setThinkingLevel('medium')
        setCompactionEnabled(true)
        setRetryEnabled(true)
        setContextWindow('128000')
        setCompactionThreshold('80')
      })
  }, [open])

  const save = async (next: {
    agentsMd?: string
    thinkingLevel?: ThinkingLevelValue
    compactionEnabled?: boolean
    retryEnabled?: boolean
    contextWindow?: number
    compactionThreshold?: number
  }): Promise<void> => {
    setMsg(null)
    setBusy(true)
    try {
      const parsedWindow = Number.parseInt(contextWindow, 10)
      const parsedThreshold = Number.parseInt(compactionThreshold, 10)
      const windowValue = Math.min(4000000, Math.max(4096, Number.isFinite(parsedWindow) ? parsedWindow : 128000))
      const thresholdValue = Math.min(95, Math.max(10, Number.isFinite(parsedThreshold) ? parsedThreshold : 80))
      setContextWindow(String(windowValue))
      setCompactionThreshold(String(thresholdValue))
      await window.tutorApi.saveAgentSettings({
        agentsMd: next.agentsMd ?? agentsMd,
        thinkingLevel: next.thinkingLevel ?? thinkingLevel,
        compactionEnabled: next.compactionEnabled ?? compactionEnabled,
        retryEnabled: next.retryEnabled ?? retryEnabled,
        contextWindow: next.contextWindow ?? windowValue,
        compactionThreshold: next.compactionThreshold ?? thresholdValue,
      })
      setMsg({ ok: true, text: '已保存，下一次对话生效' })
    } catch {
      setMsg({ ok: false, text: '保存失败，请重试' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="space-y-3">
      <div className="space-y-1">
        <h3 className="text-sm font-semibold">Agent</h3>
      </div>

      <div className="space-y-0.5">
        <span className="block px-1 text-xs text-muted-foreground">AGENTS.md</span>
        <Textarea
          value={agentsMd}
          onChange={(event) => setAgentsMd(event.target.value)}
          aria-label="AGENTS.md"
          rows={8}
          className="max-h-[220px] min-h-[150px] resize-none text-[13px] leading-relaxed"
        />
      </div>

      <div className="space-y-0.5">
        <GlassSelect
          label="思考强度"
          value={thinkingLevel}
          onValueChange={(next) => {
            if (next) void save({ thinkingLevel: next as ThinkingLevelValue })
          }}
          options={THINKING_LEVELS.map((item) => ({ value: item.value, label: item.label }))}
          className="w-full"
        />
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-0.5">
          <span className="block px-1 text-xs text-muted-foreground">上下文窗口（tokens）</span>
          <GlassInput
            size="sm"
            value={contextWindow}
            onValueChange={(next) => setContextWindow(next)}
            aria-label="上下文窗口"
            clearable={false}
            inputMode="numeric"
          />
        </div>
        <div className="space-y-0.5">
          <span className="block px-1 text-xs text-muted-foreground">压缩阈值（%）</span>
          <GlassInput
            size="sm"
            value={compactionThreshold}
            onValueChange={(next) => setCompactionThreshold(next)}
            aria-label="压缩阈值"
            clearable={false}
            inputMode="numeric"
          />
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 rounded-xl border border-border/60 bg-card/60 px-3 py-2">
        <span className="text-[13px]">上下文压缩</span>
        <GlassSwitch
          key={`compaction-${eduMode}`}
          size="sm"
          label=""
          checked={compactionEnabled}
          disabled={busy}
          onChange={() => {
            const next = !compactionEnabled
            setCompactionEnabled(next)
            void save({ compactionEnabled: next })
          }}
          color={SKIN_ACCENT_HEX[eduMode]}
        />
      </div>

      <div className="flex items-center justify-between gap-2 rounded-xl border border-border/60 bg-card/60 px-3 py-2">
        <span className="text-[13px]">失败重试</span>
        <GlassSwitch
          key={`retry-${eduMode}`}
          size="sm"
          label=""
          checked={retryEnabled}
          disabled={busy}
          onChange={() => {
            const next = !retryEnabled
            setRetryEnabled(next)
            void save({ retryEnabled: next })
          }}
          color={SKIN_ACCENT_HEX[eduMode]}
        />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <GlassButton
          type="button"
          size="sm"
          material="tinted"
          className="text-foreground"
          onClick={() => void save({})}
          disabled={busy}
        >
          {busy ? '保存中…' : '保存'}
        </GlassButton>
        {msg && (
          <span className={`text-sm ${msg.ok ? 'text-success' : 'text-destructive'}`}>{msg.text}</span>
        )}
      </div>
    </section>
  )
}
