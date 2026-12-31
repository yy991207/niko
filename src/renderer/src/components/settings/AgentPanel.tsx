import { Maximize2, Minimize2 } from 'lucide-react'
import { useEffect, useState, type ReactElement } from 'react'
import type { ThinkingLevelValue } from '@shared/schemas/settings.schema'
import { cn } from '@renderer/lib/utils'
import { Button } from '../ui/button'
import { Card } from '../ui/card'
import { Input } from '../ui/input'
import { Label } from '../ui/label'
import { Switch } from '../ui/switch'
import { Textarea } from '../ui/textarea'

interface Props {
  open: boolean
}

// 设置页「Agent」：编辑 AGENTS.md、压缩阈值与失败重试
export default function AgentPanel({ open }: Props): ReactElement {
  const [agentsMd, setAgentsMd] = useState('')
  const [thinkingLevel, setThinkingLevel] = useState<ThinkingLevelValue>('medium')
  const [compactionEnabled, setCompactionEnabled] = useState(true)
  const [retryEnabled, setRetryEnabled] = useState(true)
  const [compactionThreshold, setCompactionThreshold] = useState('80')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [expanded, setExpanded] = useState(false)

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
        setCompactionThreshold(String(value.compactionThreshold))
      })
      .catch(() => {
        setAgentsMd('')
        setThinkingLevel('medium')
        setCompactionEnabled(true)
        setRetryEnabled(true)
        setCompactionThreshold('80')
      })
  }, [open])

  const save = async (next: { agentsMd?: string; retryEnabled?: boolean }): Promise<void> => {
    setMsg(null)
    setBusy(true)
    try {
      const parsedThreshold = Number.parseInt(compactionThreshold, 10)
      const thresholdValue = Math.min(95, Math.max(10, Number.isFinite(parsedThreshold) ? parsedThreshold : 80))
      setCompactionThreshold(String(thresholdValue))
      await window.tutorApi.saveAgentSettings({
        agentsMd: next.agentsMd ?? agentsMd,
        thinkingLevel,
        compactionEnabled,
        retryEnabled: next.retryEnabled ?? retryEnabled,
        compactionThreshold: thresholdValue,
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
    <Card className="rounded-[14px] border-border">
      <div className="p-5 pb-3">
        <h3 className="text-[14px] font-medium">Agent</h3>
        <p className="mt-1 text-[12px] leading-5 text-muted-foreground">
          配置对话上下文与压缩策略，保存后在下一次对话中生效。
        </p>
      </div>

      <div className="border-t border-border px-5 py-3">
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <Label
              htmlFor="agent-agents-md"
              className="text-[12px] font-normal text-muted-foreground"
            >
              AGENTS.md
            </Label>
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
          </div>
          <Textarea
            id="agent-agents-md"
            value={agentsMd}
            onChange={(event) => setAgentsMd(event.target.value)}
            aria-label="AGENTS.md"
            rows={8}
            className={cn(
              'resize-none text-[13px] leading-relaxed transition-[max-height,min-height] duration-200',
              expanded ? 'min-h-[420px] max-h-[60vh]' : 'max-h-[220px] min-h-[150px]'
            )}
          />
        </div>

        <div className="mt-3 space-y-1">
          <Label
            htmlFor="agent-compaction-threshold"
            className="text-[12px] font-normal text-muted-foreground"
          >
            压缩阈值（%）
          </Label>
          <Input
            id="agent-compaction-threshold"
            value={compactionThreshold}
            onChange={(event) => setCompactionThreshold(event.target.value)}
            aria-label="压缩阈值"
            inputMode="numeric"
            className="h-9 w-[160px] text-[13px]"
          />
        </div>
      </div>

      <div className="flex items-center justify-between gap-4 border-t border-border px-5 py-3">
        <div className="min-w-0">
          <div className="text-[13px]">失败重试</div>
          <div className="mt-0.5 text-[12px] text-muted-foreground">请求失败时自动重试</div>
        </div>
        <Switch
          checked={retryEnabled}
          disabled={busy}
          onCheckedChange={() => {
            const next = !retryEnabled
            setRetryEnabled(next)
            void save({ retryEnabled: next })
          }}
          aria-label="失败重试"
        />
      </div>

      {/* 底部操作栏：提示在左、保存按钮靠右下角 */}
      <div className="flex items-center justify-end gap-3 border-t border-border px-5 py-3">
        {msg && (
          <span className={`truncate text-[12px] ${msg.ok ? 'text-success' : 'text-destructive'}`}>
            {msg.text}
          </span>
        )}
        <Button
          type="button"
          size="sm"
          className="shrink-0"
          onClick={() => void save({})}
          disabled={busy}
        >
          {busy ? '保存中…' : '保存'}
        </Button>
      </div>
    </Card>
  )
}
