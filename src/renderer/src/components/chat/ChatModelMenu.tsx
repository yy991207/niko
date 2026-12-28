import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react'
import { Check, ChevronDown } from 'lucide-react'
import {
  MODEL_THINKING_LEVEL_VALUES,
  THINKING_LEVELS,
  type AgentSettingsDTO,
  type ModelEntryDTO,
  type ModelProviderDTO,
  type ThinkingLevelValue,
} from '@shared/schemas/settings.schema'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu'
import { InputGroupButton } from '../ui/input-group'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'
import { cn } from '@renderer/lib/utils'

interface Props {
  sessionId: string | null
  className?: string
}

// AI Elements Model Selector 模式：两个原生 DropdownMenu——左选模型，右选思考强度
export default function ChatModelMenu({ sessionId, className }: Props): ReactElement {
  const [providers, setProviders] = useState<ModelProviderDTO[]>([])
  const [currentEntryId, setCurrentEntryId] = useState('')
  const [agentSettings, setAgentSettings] = useState<AgentSettingsDTO | null>(null)
  const [busy, setBusy] = useState(false)
  // 下拉菜单宽度跟随各自胶囊触发器，避免菜单比胶囊更宽或更窄
  const modelTriggerRef = useRef<HTMLSpanElement | null>(null)
  const thinkingTriggerRef = useRef<HTMLSpanElement | null>(null)
  const [modelWidth, setModelWidth] = useState<number | null>(null)
  const [thinkingWidth, setThinkingWidth] = useState<number | null>(null)

  const reload = useCallback(async (): Promise<void> => {
    try {
      const res = await window.tutorApi.listModels()
      setProviders(res.providers)
      setCurrentEntryId(res.currentEntryId)
      const agent = await window.tutorApi.getAgentSettings()
      setAgentSettings(agent)
    } catch {
      setProviders([])
    }
  }, [])

  useEffect(() => {
    void reload()
  }, [reload, sessionId])

  // 设置页保存/删除模型配置或更新 Agent 设置后立即刷新下拉菜单数据
  useEffect(() => {
    const onConfigUpdated = (): void => {
      void reload()
    }
    window.addEventListener('tutor:model-config-updated', onConfigUpdated)
    return () => window.removeEventListener('tutor:model-config-updated', onConfigUpdated)
  }, [reload])

  const entries: ModelEntryDTO[] = providers.flatMap((provider) => provider.models)
  const providerNameById = new Map(providers.map((provider) => [provider.id, provider.name]))
  const current = entries.find((item) => item.id === currentEntryId) ?? null
  const rawThinking = agentSettings?.thinkingLevel ?? 'medium'
  // 当前模型可用的思考档位：不支持扩展思考时只能关闭；未开放档位不可选
  const allowedLevels: string[] = current
    ? [
        'off',
        ...(current.supportsReasoning
          ? MODEL_THINKING_LEVEL_VALUES.filter((level) => current.thinkingLevels.includes(level))
          : []),
      ]
    : THINKING_LEVELS.map((item) => item.value)
  const effectiveThinking = allowedLevels.includes(rawThinking) ? rawThinking : 'off'
  const currentThinking =
    THINKING_LEVELS.find((item) => item.value === effectiveThinking) ?? THINKING_LEVELS[0]

  // 选中项用模型配置 id 唯一标识，同时更新全局与当前会话
  const handleSelectModel = async (entryId: string): Promise<void> => {
    setBusy(true)
    try {
      await window.tutorApi.selectModel({
        sessionId: sessionId ?? null,
        entryId,
      })
      setCurrentEntryId(entryId)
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
      {/* 模型菜单：单选模型 */}
      <DropdownMenu
        onOpenChange={(open) => {
          if (open) {
            void reload()
            setModelWidth(modelTriggerRef.current?.getBoundingClientRect().width ?? null)
          }
        }}
      >
        <span ref={modelTriggerRef} className="inline-flex">
          <DropdownMenuTrigger asChild>
            <InputGroupButton
              size="sm"
              variant="outline"
              className="max-w-[190px] rounded-full text-xs text-muted-foreground"
              aria-label="选择模型"
              title="选择模型"
            >
              <span className="truncate">{current ? current.displayName || current.modelId : '未配置模型'}</span>
              <ChevronDown className="opacity-60" />
            </InputGroupButton>
          </DropdownMenuTrigger>
        </span>
        <DropdownMenuContent
          align="end"
          side="top"
          style={modelWidth ? { width: modelWidth } : undefined}
        >
          <DropdownMenuRadioGroup
            value={current ? current.id : ''}
            onValueChange={(value) => {
              if (!value) return
              void handleSelectModel(value)
            }}
          >
            {entries.length === 0 ? (
              <div className="px-2 py-1.5 text-xs text-muted-foreground">还没有配置模型</div>
            ) : (
              entries.map((item) => (
                <DropdownMenuRadioItem
                  key={item.id}
                  value={item.id}
                  disabled={busy}
                  // 模型列表不显示选中圆点，改为整行高亮 + 右侧勾选表示当前选中
                  className="group p-0 [&>span:first-child]:hidden data-[state=checked]:bg-accent data-[state=checked]:font-medium data-[state=checked]:text-foreground"
                >
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5">
                        <span className="min-w-0 flex-1 truncate">
                          {item.displayName || item.modelId}
                        </span>
                        <Check className="hidden shrink-0 opacity-60 group-data-[state=checked]:block" />
                      </span>
                    </TooltipTrigger>
                    <TooltipContent side="left">
                      提供商：{providerNameById.get(item.providerId) || '未知提供商'}
                    </TooltipContent>
                  </Tooltip>
                </DropdownMenuRadioItem>
              ))
            )}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>

      {/* 思考强度菜单 */}
      <DropdownMenu
        onOpenChange={(open) => {
          if (open) {
            void reload()
            setThinkingWidth(thinkingTriggerRef.current?.getBoundingClientRect().width ?? null)
          }
        }}
      >
        <span ref={thinkingTriggerRef} className="inline-flex">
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
        </span>
        <DropdownMenuContent
          align="end"
          side="top"
          style={thinkingWidth ? { width: thinkingWidth } : undefined}
        >
          <DropdownMenuRadioGroup
            value={effectiveThinking}
            onValueChange={(value) =>
              void patchAgent({ thinkingLevel: value as ThinkingLevelValue })
            }
          >
            {THINKING_LEVELS.filter((item) => allowedLevels.includes(item.value)).map((item) => (
              <DropdownMenuRadioItem
                key={item.value}
                value={item.value}
                disabled={!agentSettings}
                // 思考强度列表同样不显示选中圆点，改为整行高亮 + 右侧勾选表示当前选中
                className="group pl-2 [&>span:first-child]:hidden data-[state=checked]:bg-accent data-[state=checked]:font-medium data-[state=checked]:text-foreground"
              >
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                <Check className="hidden shrink-0 opacity-60 group-data-[state=checked]:block" />
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
