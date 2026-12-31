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
  DropdownMenuSeparator,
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

// 模型与思考等级合并为一个胶囊：下拉面板内上半部分是模型列表，下半部分直接展开当前模型的思考等级，避免子菜单在窗口右下角重叠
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
  // 模型列表与思考等级选项跟随指针做 Dock 式放大与景深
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
          className="w-[240px] p-2"
          onPointerEnter={modelMenu.contentHandlers.onPointerEnter}
          onPointerMove={modelDock.containerHandlers.onPointerMove}
          onPointerLeave={() => {
            modelMenu.contentHandlers.onPointerLeave();
            modelDock.reset();
            thinkingDock.reset();
          }}
        >
          {entries.length === 0 ? (
            <div className="px-2 py-1.5 text-xs text-muted-foreground">
              还没有配置模型
            </div>
          ) : (
            entries.map((item, index) => {
              const checked = item.id === currentEntryId;
              return (
                <DropdownMenuItem
                  key={item.id}
                  ref={modelDock.registerItem(index)}
                  style={modelDock.itemStyle(index)}
                  disabled={busy}
                  // 模型行不显示选中圆点，改为整行高亮 + 右侧勾选表示当前选中
                  className={cn(
                    "gap-2 transition-[transform,opacity] duration-75 ease-out will-change-transform",
                    checked && "bg-accent font-medium text-foreground",
                  )}
                  onSelect={() => {
                    if (!checked) void handleSelectModel(item.id);
                  }}
                >
                  <span className="min-w-0 flex-1 truncate">
                    {item.displayName || item.modelId}
                  </span>
                  {checked && <Check className="shrink-0 opacity-60" />}
                </DropdownMenuItem>
              );
            })
          )}
          {entries.length > 0 && (
            <>
              <DropdownMenuSeparator />
              {/* 思考等级直接嵌在同一面板内，作为第二步选择，无需再弹出浮层子菜单 */}
              <div className="px-2 pb-1 pt-1 text-[11px] text-muted-foreground">
                思考等级
              </div>
              <div
                ref={thinkingDock.listRef}
                onPointerMove={thinkingDock.containerHandlers.onPointerMove}
                className="relative"
              >
                {THINKING_LEVELS.filter((item) =>
                  allowedLevels.includes(item.value),
                ).map((item, index) => {
                  const checked = item.value === effectiveThinking;
                  return (
                    <DropdownMenuItem
                      key={item.value}
                      ref={thinkingDock.registerItem(index)}
                      style={thinkingDock.itemStyle(index)}
                      disabled={!thinkingLevel}
                      className={cn(
                        "gap-2 transition-[transform,opacity] duration-75 ease-out will-change-transform",
                        checked && "bg-accent font-medium text-foreground",
                      )}
                      onSelect={() =>
                        void handleSelectThinking(item.value)
                      }
                    >
                      <span className="min-w-0 flex-1 truncate">
                        {item.label}
                      </span>
                      {checked && <Check className="shrink-0 opacity-60" />}
                    </DropdownMenuItem>
                  );
                })}
              </div>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
