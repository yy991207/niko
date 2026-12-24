import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react'
import { Check, ChevronUp } from 'lucide-react'
import { THINKING_LEVELS, type AgentSettingsDTO, type ModelDTO, type ThinkingLevelValue } from '@shared/schemas/settings.schema'
import { Switch as GlassSwitch } from '../liquid-glass/controls/Switch'
import { useEduMode } from '../../stores/useEduMode'
import { SKIN_ACCENT_HEX } from '../../lib/skins'
import { cn } from '@renderer/lib/utils'

interface Props {
  sessionId: string | null
  accentClassName?: string
}

// 对话框底部的模型选择按钮 + 弹层：切换当前会话模型、思考强度、上下文压缩开关
export default function ChatModelMenu({ sessionId, accentClassName = '' }: Props): ReactElement {
  const eduMode = useEduMode((s) => s.mode)
  const [models, setModels] = useState<ModelDTO[]>([])
  const [currentModelId, setCurrentModelId] = useState('')
  const [agentSettings, setAgentSettings] = useState<AgentSettingsDTO | null>(null)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const rootRef = useRef<HTMLDivElement | null>(null)

  const reload = useCallback(async (): Promise<void> => {
    try {
      const res = await window.tutorApi.listModels()
      setModels(res.models)
      setCurrentModelId(res.currentModelId)
      const agent = await window.tutorApi.getAgentSettings()
      setAgentSettings(agent)
    } catch {
      setModels([])
    }
  }, [])

  useEffect(() => {
    void reload()
  }, [reload, sessionId])

  // 点弹层外面关闭
  useEffect(() => {
    if (!open) return
    const onDown = (event: MouseEvent): void => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  const current = models.find((item) => item.id === currentModelId) ?? null

  const handleSelectModel = async (item: ModelDTO): Promise<void> => {
    setBusy(true)
    try {
      await window.tutorApi.selectModel({ sessionId: sessionId ?? null, modelId: item.id })
      setCurrentModelId(item.id)
    } catch {
      // 切换失败保持原选择
    } finally {
      setBusy(false)
    }
  }

  const patchAgent = async (patch: Partial<AgentSettingsDTO>): Promise<void> => {
    if (!agentSettings) return
    const next = { ...agentSettings, ...patch }
    setAgentSettings(next)
    try {
      await window.tutorApi.saveAgentSettings(next)
    } catch {
      setAgentSettings(agentSettings)
    }
  }

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => {
          setOpen((v) => !v)
          void reload()
        }}
        className={cn(
          'flex max-w-[200px] items-center gap-1 rounded-full border border-border/60 bg-card/70 px-2.5 py-1 text-[11px] leading-4 text-muted-foreground transition-colors hover:text-foreground',
          accentClassName
        )}
        aria-label="选择模型"
      >
        <span className="truncate">{current ? current.name : '未配置模型'}</span>
        <ChevronUp className={cn('h-3 w-3 shrink-0 transition-transform', open ? 'rotate-180' : '')} />
      </button>

      {open && (
        <div className="absolute bottom-full right-0 z-50 mb-2 w-64 rounded-2xl border border-border/60 bg-card/95 p-1.5 shadow-xl backdrop-blur-xl">
          <div className="max-h-56 overflow-y-auto">
            {models.length === 0 && (
              <div className="px-2.5 py-2 text-xs text-muted-foreground">还没有配置模型</div>
            )}
            {models.map((item) => (
              <button
                key={item.id}
                type="button"
                disabled={busy}
                onClick={() => void handleSelectModel(item)}
                className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left text-[13px] hover:bg-muted/60"
              >
                <span className="min-w-0 flex-1 truncate">{item.name}</span>
                {item.id === currentModelId && (
                  <Check className="h-3.5 w-3.5 shrink-0 text-primary" />
                )}
              </button>
            ))}
          </div>

          <div className="my-1 h-px bg-border/60" />

          <div className="space-y-1 px-2 py-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground">思考强度</span>
              <select
                aria-label="思考强度"
                value={agentSettings?.thinkingLevel ?? 'medium'}
                disabled={!agentSettings}
                onChange={(event) =>
                  void patchAgent({ thinkingLevel: event.target.value as ThinkingLevelValue })
                }
                className="rounded-lg border border-border/60 bg-transparent px-1.5 py-0.5 text-xs outline-none"
              >
                {THINKING_LEVELS.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground">上下文压缩</span>
              <GlassSwitch
                key={`composer-compaction-${eduMode}`}
                size="sm"
                label=""
                checked={agentSettings?.compactionEnabled ?? true}
                disabled={!agentSettings}
                onChange={() =>
                  void patchAgent({ compactionEnabled: !(agentSettings?.compactionEnabled ?? true) })
                }
                color={SKIN_ACCENT_HEX[eduMode]}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
