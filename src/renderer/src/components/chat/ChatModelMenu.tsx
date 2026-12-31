import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactElement,
} from "react";
import { Check, ChevronDown } from "lucide-react";
import {
  MODEL_THINKING_LEVEL_VALUES,
  THINKING_LEVELS,
  type ModelEntryDTO,
  type ModelProviderDTO,
  type ThinkingLevelValue,
} from "@shared/schemas/settings.schema";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { InputGroupButton } from "../ui/input-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip";
import { cn } from "@renderer/lib/utils";
import { useHoverMenu } from "@renderer/lib/useHoverMenu";
import { useDockList } from "@renderer/lib/useDockList";

interface Props {
  sessionId: string | null;
  className?: string;
}

// AI Elements Model Selector 模式：两个原生 DropdownMenu——左选模型，右选思考强度
export default function ChatModelMenu({
  sessionId,
  className,
}: Props): ReactElement {
  const [providers, setProviders] = useState<ModelProviderDTO[]>([]);
  const [currentEntryId, setCurrentEntryId] = useState("");
  // 当前会话实际生效的思考等级（由主进程按会话与开关规则解析），null 表示尚未拉到数据
  const [thinkingLevel, setThinkingLevel] = useState<ThinkingLevelValue | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  // 下拉菜单宽度：模型菜单按模型名称长度自适应（向右对齐、向左变宽），思考强度菜单跟随胶囊触发器
  const thinkingTriggerRef = useRef<HTMLSpanElement | null>(null);
  const [thinkingWidth, setThinkingWidth] = useState<number | null>(null);
  // 两个菜单均改为鼠标滑过自动展开，移开后延时收起
  const modelMenu = useHoverMenu();
  const thinkingMenu = useHoverMenu();
  // 两个菜单的选项同样跟随指针做 Dock 式放大与景深
  const modelDock = useDockList({ max: 1.05, sigmaRow: 1.2 });
  const thinkingDock = useDockList({ max: 1.05, sigmaRow: 1.2 });

  const reload = useCallback(async (): Promise<void> => {
    try {
      const res = await window.tutorApi.listModels(sessionId);
      setProviders(res.providers);
      setCurrentEntryId(res.currentEntryId);
      setThinkingLevel(res.thinkingLevel);
    } catch {
      setProviders([]);
    }
  }, [sessionId]);

  useEffect(() => {
    void reload();
  }, [reload, sessionId]);

  // 设置页保存/删除模型配置、切换独立开关或更新 Agent 设置后立即刷新下拉菜单数据
  useEffect(() => {
    const onConfigUpdated = (): void => {
      void reload();
    };
    window.addEventListener("tutor:model-config-updated", onConfigUpdated);
    return () =>
      window.removeEventListener("tutor:model-config-updated", onConfigUpdated);
  }, [reload]);

  const entries: ModelEntryDTO[] = providers.flatMap(
    (provider) => provider.models,
  );
  const providerNameById = new Map(
    providers.map((provider) => [provider.id, provider.name]),
  );
  const current = entries.find((item) => item.id === currentEntryId) ?? null;
  const rawThinking = thinkingLevel ?? "medium";
  // 当前模型可用的思考档位：不支持扩展思考时只能关闭；未开放档位不可选
  const allowedLevels: string[] = current
    ? [
        "off",
        ...(current.supportsReasoning
          ? MODEL_THINKING_LEVEL_VALUES.filter((level) =>
              current.thinkingLevels.includes(level),
            )
          : []),
      ]
    : THINKING_LEVELS.map((item) => item.value);
  const effectiveThinking = allowedLevels.includes(rawThinking)
    ? rawThinking
    : "off";
  const currentThinking =
    THINKING_LEVELS.find((item) => item.value === effectiveThinking) ??
    THINKING_LEVELS[0];

  // 选中项用模型配置 id 唯一标识；开关关闭时写全局，开关打开时写当前会话
  const handleSelectModel = async (entryId: string): Promise<void> => {
    setBusy(true);
    try {
      await window.tutorApi.selectModel({
        sessionId: sessionId ?? null,
        entryId,
      });
      setCurrentEntryId(entryId);
    } catch {
      // 切换失败保持原选择
    } finally {
      setBusy(false);
    }
  };

  // 思考等级切换：按开关决定写回当前会话还是全局，失败时回滚到原档位
  const handleSelectThinking = async (
    next: ThinkingLevelValue,
  ): Promise<void> => {
    if (!thinkingLevel) return;
    const previous = thinkingLevel;
    setThinkingLevel(next);
    try {
      await window.tutorApi.setSessionThinkingLevel({
        sessionId: sessionId ?? null,
        thinkingLevel: next,
      });
    } catch {
      setThinkingLevel(previous);
    }
  };

  return (
    <div className={cn("flex shrink-0 items-center gap-1.5", className)}>
      {/* 模型菜单：单选模型 */}
      <DropdownMenu
        modal={false}
        open={modelMenu.open}
        onOpenChange={(open) => {
          modelMenu.setOpen(open);
          if (open) void reload();
        }}
      >
        <span
          {...modelMenu.triggerHandlers}
          className="inline-flex max-w-[190px]"
        >
          <DropdownMenuTrigger asChild>
            <InputGroupButton
              size="sm"
              variant="outline"
              className="max-w-[190px] rounded-full text-xs text-muted-foreground"
              aria-label="选择模型"
              title="选择模型"
            >
              <span className="truncate">
                {current
                  ? current.displayName || current.modelId
                  : "未配置模型"}
              </span>
              <ChevronDown className="opacity-60" />
            </InputGroupButton>
          </DropdownMenuTrigger>
        </span>
        <DropdownMenuContent
          ref={modelDock.listRef}
          align="end"
          side="top"
          className="w-auto max-w-[360px] p-2.5"
          onPointerEnter={modelMenu.contentHandlers.onPointerEnter}
          onPointerMove={modelDock.containerHandlers.onPointerMove}
          onPointerLeave={() => {
            modelMenu.contentHandlers.onPointerLeave();
            modelDock.reset();
          }}
        >
          <DropdownMenuRadioGroup
            value={current ? current.id : ""}
            onValueChange={(value) => {
              if (!value) return;
              void handleSelectModel(value);
            }}
          >
            {entries.length === 0 ? (
              <div className="px-2 py-1.5 text-xs text-muted-foreground">
                还没有配置模型
              </div>
            ) : (
              entries.map((item, index) => (
                <DropdownMenuRadioItem
                  key={item.id}
                  ref={modelDock.registerItem(index)}
                  style={modelDock.itemStyle(index)}
                  value={item.id}
                  disabled={busy}
                  // 模型列表不显示选中圆点，改为整行高亮 + 右侧勾选表示当前选中
                  className="group p-0 transition-[transform,opacity] duration-75 ease-out will-change-transform [&>span:first-child]:hidden data-[state=checked]:bg-accent data-[state=checked]:font-medium data-[state=checked]:text-foreground"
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
                      提供商：
                      {providerNameById.get(item.providerId) || "未知提供商"}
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
        modal={false}
        open={thinkingMenu.open}
        onOpenChange={(open) => {
          thinkingMenu.setOpen(open);
          if (open) {
            void reload();
            setThinkingWidth(
              thinkingTriggerRef.current?.getBoundingClientRect().width ?? null,
            );
          }
        }}
      >
        <span
          ref={thinkingTriggerRef}
          className="inline-flex"
          {...thinkingMenu.triggerHandlers}
        >
          <DropdownMenuTrigger asChild>
            <InputGroupButton
              size="sm"
              variant="outline"
              className="rounded-full text-xs text-muted-foreground"
              aria-label="思考强度"
              title="思考强度"
            >
              <span className="hidden text-muted-foreground/70 sm:inline">
                思考强度
              </span>
              <span>{currentThinking.label}</span>
              <ChevronDown className="opacity-60" />
            </InputGroupButton>
          </DropdownMenuTrigger>
        </span>
        <DropdownMenuContent
          ref={thinkingDock.listRef}
          align="end"
          side="top"
          style={thinkingWidth ? { width: thinkingWidth } : undefined}
          className="p-2.5"
          onPointerEnter={thinkingMenu.contentHandlers.onPointerEnter}
          onPointerMove={thinkingDock.containerHandlers.onPointerMove}
          onPointerLeave={() => {
            thinkingMenu.contentHandlers.onPointerLeave();
            thinkingDock.reset();
          }}
        >
          <DropdownMenuRadioGroup
            value={effectiveThinking}
            onValueChange={(value) =>
              void handleSelectThinking(value as ThinkingLevelValue)
            }
          >
            {THINKING_LEVELS.filter((item) =>
              allowedLevels.includes(item.value),
            ).map((item, index) => (
              <DropdownMenuRadioItem
                key={item.value}
                ref={thinkingDock.registerItem(index)}
                style={thinkingDock.itemStyle(index)}
                value={item.value}
                disabled={!thinkingLevel}
                // 思考强度列表同样不显示选中圆点，改为整行高亮 + 右侧勾选表示当前选中
                className="group pl-2 transition-[transform,opacity] duration-75 ease-out will-change-transform [&>span:first-child]:hidden data-[state=checked]:bg-accent data-[state=checked]:font-medium data-[state=checked]:text-foreground"
              >
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                <Check className="hidden shrink-0 opacity-60 group-data-[state=checked]:block" />
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
