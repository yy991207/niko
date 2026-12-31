import {
  useCallback,
  useEffect,
  useState,
  type ReactElement,
} from "react";
import { Check, ChevronDown, ChevronRight } from "lucide-react";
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
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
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

// 取某个模型可用的思考档位：不支持扩展思考时只能关闭，未开放档位不可选
function allowedLevelsFor(item: ModelEntryDTO | null): string[] {
  if (!item) return THINKING_LEVELS.map((level) => level.value);
  return [
    "off",
    ...(item.supportsReasoning
      ? MODEL_THINKING_LEVEL_VALUES.filter((level) =>
          item.thinkingLevels.includes(level),
        )
      : []),
  ];
}

// 模型与思考等级合并为一个胶囊：点击模型名后在其右侧展开思考等级子菜单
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
  // 菜单改为鼠标滑过自动展开，移开后延时收起
  const modelMenu = useHoverMenu();
  // 模型菜单选项跟随指针做 Dock 式放大与景深
  const modelDock = useDockList({ max: 1.05, sigmaRow: 1.2 });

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

  // 设置页保存/删除模型配置、切换独立开关或更新 Agent 设置后立即刷新菜单数据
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
  const allowedLevels = allowedLevelsFor(current);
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
    <div className={cn("flex shrink-0 items-center", className)}>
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
          className="inline-flex max-w-[260px]"
        >
          <DropdownMenuTrigger asChild>
            <InputGroupButton
              size="sm"
              variant="ghost"
              className="max-w-[260px] gap-1.5 rounded-full border-0 bg-transparent text-xs text-muted-foreground shadow-none hover:bg-transparent"
              aria-label="选择模型与思考等级"
              title="选择模型与思考等级"
            >
              <span className="truncate">
                {current
                  ? current.displayName || current.modelId
                  : "未配置模型"}
              </span>
              <span className="shrink-0 text-muted-foreground/70">
                {currentThinking.label}
              </span>
              <ChevronDown className="shrink-0 opacity-60" />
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
          {entries.length === 0 ? (
            <div className="px-2 py-1.5 text-xs text-muted-foreground">
              还没有配置模型
            </div>
          ) : (
            entries.map((item, index) => {
              const checked = item.id === currentEntryId;
              const itemLevels = allowedLevelsFor(item);
              const itemThinking = itemLevels.includes(rawThinking)
                ? rawThinking
                : "off";
              return (
                <DropdownMenuSub key={item.id}>
                  <DropdownMenuSubTrigger
                    ref={modelDock.registerItem(index)}
                    style={modelDock.itemStyle(index)}
                    disabled={busy}
                    // 模型行不显示选中圆点，改为整行高亮 + 右侧勾选表示当前选中
                    className={cn(
                      "transition-[transform,opacity] duration-75 ease-out will-change-transform",
                      checked &&
                        "bg-accent font-medium text-foreground",
                    )}
                    onClick={() => {
                      if (!checked) void handleSelectModel(item.id);
                    }}
                  >
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <span className="flex min-w-0 flex-1 items-center gap-2">
                          <span className="min-w-0 flex-1 truncate">
                            {item.displayName || item.modelId}
                          </span>
                          {checked && (
                            <Check className="shrink-0 opacity-60" />
                          )}
                        </span>
                      </TooltipTrigger>
                      <TooltipContent side="left">
                        提供商：
                        {providerNameById.get(item.providerId) || "未知提供商"}
                      </TooltipContent>
                    </Tooltip>
                    <ChevronRight className="ml-1 shrink-0 opacity-60" />
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent>
                    {THINKING_LEVELS.filter((level) =>
                      itemLevels.includes(level.value),
                    ).map((level) => {
                      const levelChecked = checked && level.value === itemThinking;
                      return (
                        <DropdownMenuItem
                          key={level.value}
                          disabled={!thinkingLevel}
                          className={cn(
                            "group",
                            levelChecked &&
                              "bg-accent font-medium text-foreground",
                          )}
                          onSelect={() => {
                            // 先选中模型，再写入思考等级
                            void (async () => {
                              if (!checked) await handleSelectModel(item.id);
                              await handleSelectThinking(level.value);
                            })();
                          }}
                        >
                          <span className="min-w-0 flex-1 truncate">
                            {level.label}
                          </span>
                          {levelChecked && (
                            <Check className="shrink-0 opacity-60" />
                          )}
                        </DropdownMenuItem>
                      );
                    })}
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
              );
            })
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
