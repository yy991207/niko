import {
  useCallback,
  useEffect,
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
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { InputGroupButton } from "../ui/input-group";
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

// 模型选择胶囊：下拉面板按供应商分组、模型行缩进显示，悬停模型行后右侧子菜单再展开思考等级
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
  // 模型列表与思考等级子菜单单独使用 single 样式：只放大指针所在的选中项，相邻项不缩放；仍受同一个 Dock 开关控制
  const modelDock = useDockList({ max: 1.05, sigmaRow: 1.2, mode: "single" });
  const thinkingDock = useDockList({
    max: 1.05,
    sigmaRow: 1.2,
    mode: "single",
  });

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

  // 校验某模型自己的可用档位，避免子菜单出现不可选项
  const levelsOf = (item: ModelEntryDTO): string[] => allowedLevelsFor(item);

  return (
    <div className={cn("flex shrink-0 items-center", className)}>
      {/* Root 设为 rtl 让子菜单固定从主菜单左侧展开；面板内部再用 ltr 保持正常文字与图标顺序 */}
      <DropdownMenu
        dir="rtl"
        modal={false}
        open={modelMenu.open}
        onOpenChange={(open) => {
          modelMenu.setOpen(open);
          if (open) void reload();
        }}
      >
        <span
          {...modelMenu.triggerHandlers}
          dir="ltr"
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
          className="w-[220px] p-1.5"
          onPointerEnter={modelMenu.contentHandlers.onPointerEnter}
          onPointerMove={modelDock.containerHandlers.onPointerMove}
          onPointerLeave={() => {
            modelMenu.contentHandlers.onPointerLeave();
            modelDock.reset();
            thinkingDock.reset();
          }}
        >
          <div dir="ltr">
          {entries.length === 0 ? (
            <div className="px-2 py-1.5 text-xs text-muted-foreground">
              还没有配置模型
            </div>
          ) : (
            providers
              .filter((provider) => provider.models.length > 0)
              .map((provider) => (
                <div key={provider.id} className="pb-1 last:pb-0">
                  {/* 供应商分组标题：小号灰字，模型行在其下方缩进错位排列 */}
                  <div className="truncate px-2 pb-0.5 pt-1.5 text-[11px] font-medium text-muted-foreground/80">
                    {provider.name}
                  </div>
                  {provider.models.map((item) => {
                    const checked = item.id === currentEntryId;
                    const levelList = levelsOf(item);
                    const rowIndex = entries.indexOf(item);
                    return (
                      <DropdownMenuSub key={item.id}>
                        <DropdownMenuSubTrigger
                          ref={modelDock.registerItem(rowIndex)}
                          style={modelDock.itemStyle(rowIndex)}
                          disabled={busy}
                          className={cn(
                            "gap-2 pl-4 transition-[transform,opacity] duration-75 ease-out will-change-transform",
                            checked && "bg-accent font-medium text-foreground",
                          )}
                          title={provider.name}
                        >
                          <span className="min-w-0 flex-1 truncate">
                            {item.displayName || item.modelId}
                          </span>
                          {checked && <Check className="shrink-0 opacity-60" />}
                        </DropdownMenuSubTrigger>
                        <DropdownMenuSubContent
                          ref={thinkingDock.listRef}
                          sideOffset={8}
                          alignOffset={-6}
                          avoidCollisions={false}
                          className="min-w-[120px] p-1"
                          onPointerMove={
                            thinkingDock.containerHandlers.onPointerMove
                          }
                          onPointerLeave={() => thinkingDock.reset()}
                        >
                          <div dir="ltr">
                          {THINKING_LEVELS.filter((level) =>
                            levelList.includes(level.value),
                          ).map((level, index) => {
                            const levelChecked =
                              item.id === currentEntryId &&
                              level.value === effectiveThinking;
                            return (
                              <DropdownMenuItem
                                key={level.value}
                                ref={thinkingDock.registerItem(index)}
                                style={thinkingDock.itemStyle(index)}
                                className={cn(
                                  "gap-2 transition-[transform,opacity] duration-75 ease-out will-change-transform",
                                  levelChecked &&
                                    "bg-accent font-medium text-foreground",
                                )}
                                onSelect={() => {
                                  if (item.id !== currentEntryId) {
                                    void handleSelectModel(item.id).then(() =>
                                      handleSelectThinking(level.value),
                                    );
                                  } else {
                                    void handleSelectThinking(level.value);
                                  }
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
                          </div>
                        </DropdownMenuSubContent>
                      </DropdownMenuSub>
                    );
                  })}
                </div>
              ))
          )}
          </div>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
