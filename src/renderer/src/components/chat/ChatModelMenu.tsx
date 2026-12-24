import { useCallback, useEffect, useState, type ReactElement } from 'react'
import { ChevronDown, Sparkles } from 'lucide-react'
import {
  THINKING_LEVELS,
  type AgentSettingsDTO,
  type ModelDTO,
  type ThinkingLevelValue,
} from '@shared/schemas/settings.schema'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu'
import { Switch } from '../ui/switch'
import { InputGroupButton } from '../ui/input-group'
import { cn } from '@renderer/lib/utils'

interface Props {
  sessionId: string | null
  className?: string
}

// AI Elements Model Selector 模式：两个原生 DropdownMenu——左选模型，右选思考强度；模型菜单底部保留上下文压缩开关
export default function ChatModelMenu({ sessionId, className }: Props): ReactElement {
  const [models, setModels] = useState<ModelDTO[]>([])
  const [currentModelId, setCurrentModelId] = useState('')
  const [currentModelName, setCurrentModelName] = useState('')
  const [agentSettings, setAgentSettings] = useState<AgentSettingsDTO | null>(null)
  const [busy, setBusy] = useState(false)

  const reload = useCallback(async (): Promise<void> => {
    try {
      const res = await window.tutorApi.listModels()
      setModels(res.models)
      setCurrentModelId(res.currentModelId)
      setCurrentModelName(res.currentModelName)
      const agent = await window.tutorApi.getAgentSettings()
      setAgentSettings(agent)
    } catch {
      setModels([])
    }
  }, [])

  useEffect(() => {
    void reload()
  }, [reload, sessionId])

  const current = models.find((item) => item.id === currentModelId) ?? null
  const currentThinking =
    THINKING_LEVELS.find((item) => item.value === (agentSettings?.thinkingLevel ?? 'medium')) ??
    THINKING_LEVELS[3]

  // 选中项用「配置 id::模型名」唯一标识，同时更新全局与当前会话
  const handleSelectModel = async (modelId: string, modelName: string): Promise<void> => {
    setBusy(true)
    try {
      await window.tutorApi.selectModel({
        sessionId: sessionId ?? null,
        modelId,
        modelName,
      })
      setCurrentModelId(modelId)
      setCurrentModelName(modelName)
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
    <div className={cn('flex shrink-0 items-center gap-1.5', className)}>
      {/* 模型菜单：单选模型 + 底部上下文压缩开关 */}
      <DropdownMenu
        onOpenChange={(open) => {
          if (open) void reload()
        }}
      >
        <DropdownMenuTrigger asChild>
          <InputGroupButton
            size="sm"
            variant="outline"
            className="max-w-[190px] rounded-full text-xs text-muted-foreground"
            aria-label="选择模型"
            title="选择模型"
          >
            <Sparkles />
            <span className="truncate">{current ? currentModelName || current.name : '未配置模型'}</span>
            <ChevronDown className="opacity-60" />
          </InputGroupButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" side="top" className="w-60">
          <DropdownMenuLabel>模型</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={current ? `${currentModelId}::${currentModelName}` : ''}
            onValueChange={(value) => {
              const idx = value.indexOf('::')
              if (idx <= 0) return
              void handleSelectModel(value.slice(0, idx), value.slice(idx + 2))
            }}
          >
            {models.length === 0 ? (
              <div className="px-2 py-1.5 text-xs text-muted-foreground">还没有配置模型</div>
            ) : (
              models.map((item) => (
                <div key={item.id}>
                  <DropdownMenuLabel className="text-[11px] font-normal text-muted-foreground">
                    {item.name}
                  </DropdownMenuLabel>
                  {item.modelNames.map((modelName) => (
                    <DropdownMenuRadioItem
                      key={`${item.id}::${modelName}`}
                      value={`${item.id}::${modelName}`}
                      disabled={busy}
                    >
                      <span className="min-w-0 flex-1 truncate">{modelName}</span>
                    </DropdownMenuRadioItem>
                  ))}
                </div>
              ))
            )}
          </DropdownMenuRadioGroup>
          <DropdownMenuSeparator />
          <div className="flex items-center justify-between gap-2 px-2 py-1.5 text-xs">
            <span className="text-muted-foreground">上下文压缩</span>
            <Switch
              checked={agentSettings?.compactionEnabled ?? true}
              disabled={!agentSettings}
              onCheckedChange={(checked) => void patchAgent({ compactionEnabled: checked })}
              aria-label="上下文压缩"
            />
          </div>
        </DropdownMenuContent>
      </DropdownMenu>

      {/* 思考强度菜单 */}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <InputGroupButton
            size="sm"
            variant="outline"
            className="rounded-full text-xs text-muted-foreground"
            aria-label="思考强度"
            title="思考强度"
          >
            <span className="hidden text-muted-foreground/70 sm:inline">思考强度</span>
            <span>{currentThinking.label}</span>
            <ChevronDown className="opacity-60" />
          </InputGroupButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" side="top" className="w-40">
          <DropdownMenuLabel>思考强度</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={agentSettings?.thinkingLevel ?? 'medium'}
            onValueChange={(value) =>
              void patchAgent({ thinkingLevel: value as ThinkingLevelValue })
            }
          >
            {THINKING_LEVELS.map((item) => (
              <DropdownMenuRadioItem key={item.value} value={item.value} disabled={!agentSettings}>
                {item.label}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
