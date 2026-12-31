import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";
import { Maximize2, Minimize2, Plus, X } from "lucide-react";
import type { ArtifactDTO, ArtifactDetailDTO } from "@shared/schemas/ipc";
import { cn } from "@renderer/lib/utils";
import { useDockList } from "@renderer/lib/useDockList";
import { Button } from "../ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import ArtifactViewer from "./ArtifactViewer";
import ArtifactFormatIcon from "./ArtifactFormatIcon";
import MarkdownDocument from "./MarkdownDocument";

interface Props {
  // 可选的产物列表：用于页签标题与「+」菜单
  artifacts: ArtifactDTO[];
  // 当前激活的产物 id；由父级控制，关闭全部页签时回调 null
  activeId: string;
  onActiveChange: (id: string | null) => void;
  onClose: () => void;
  // 学习页拖动调宽时传入固定宽度；资料库页不传，自动铺满右侧
  width?: number;
  // 标题栏右侧额外操作（如资料库的重命名/删除菜单）
  extraActions?: ReactNode;
  className?: string;
}

interface DetailState {
  detail: ArtifactDetailDTO | null;
  loading: boolean;
  error: string;
}

// 产物预览面板（学习页与资料库共用）：多页签切换 + 放大全屏 + 内容按格式渲染
export default function ArtifactPreviewPanel({
  artifacts,
  activeId,
  onActiveChange,
  onClose,
  width,
  extraActions,
  className,
}: Props): ReactElement {
  const [tabIds, setTabIds] = useState<string[]>(() => [activeId]);
  const [fullscreen, setFullscreen] = useState(false);
  const [state, setState] = useState<DetailState>({
    detail: null,
    loading: true,
    error: "",
  });
  const cacheRef = useRef<Map<string, ArtifactDetailDTO>>(new Map());

  // 外部切换激活产物时同步为已打开页签
  useEffect(() => {
    setTabIds((prev) => (prev.includes(activeId) ? prev : [...prev, activeId]));
  }, [activeId]);

  // 产物被删除后清理失效页签；当前页签失效时切到相邻页签，全部关闭则回调关闭面板
  useEffect(() => {
    const valid = tabIds.filter((id) =>
      artifacts.some((item) => item.id === id),
    );
    if (valid.length === tabIds.length) return;
    setTabIds(valid);
    if (!valid.includes(activeId)) {
      onActiveChange(valid[valid.length - 1] ?? null);
    }
  }, [artifacts, tabIds, activeId, onActiveChange]);

  // 加载当前页签产物内容，同一产物切换回来直接走缓存
  useEffect(() => {
    const artifact = artifacts.find((item) => item.id === activeId);
    if (!artifact) return;
    const cached = cacheRef.current.get(activeId);
    if (cached) {
      setState({ detail: cached, loading: false, error: "" });
      return;
    }
    let cancelled = false;
    setState({ detail: null, loading: true, error: "" });
    void (async () => {
      try {
        // 优先按路径读取最新内容；路径不可用时退回按 id 读取
        const loaded = artifact.path
          ? await window.tutorApi.readArtifactByPath(artifact.path)
          : await window.tutorApi.getArtifact(artifact.id);
        if (cancelled) return;
        if (!loaded) {
          setState({
            detail: null,
            loading: false,
            error: "产物不存在或已被删除",
          });
          return;
        }
        cacheRef.current.set(activeId, loaded);
        setState({ detail: loaded, loading: false, error: "" });
      } catch (err) {
        if (!cancelled) {
          setState({
            detail: null,
            loading: false,
            error: err instanceof Error ? err.message : "加载产物失败",
          });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeId, artifacts]);

  const closeTab = useCallback(
    (id: string): void => {
      const index = tabIds.indexOf(id);
      if (index < 0) return;
      const rest = tabIds.filter((item) => item !== id);
      setTabIds(rest);
      if (id !== activeId) return;
      const next = rest[index] ?? rest[index - 1] ?? null;
      if (next) onActiveChange(next);
      else onClose();
    },
    [tabIds, activeId, onActiveChange, onClose],
  );

  // 全屏时按 Esc 退出
  useEffect(() => {
    if (!fullscreen) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") setFullscreen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [fullscreen]);

  // 页签横向 Dock：只放大指针附近页签，远端保持原样（base=1 不回缩、不改透明度），
  // 避免悬停时整条标签栏一起缩放、看起来「右侧也在动」
  const tabDock = useDockList({
    axis: "x",
    max: 1.06,
    base: 1,
    sigmaPx: 140,
    minOpacity: 1,
  });

  const tabs = tabIds
    .map((id) => artifacts.find((item) => item.id === id))
    .filter((item): item is ArtifactDTO => Boolean(item));
  const closedIds = new Set(tabIds);
  const addable = artifacts.filter((item) => !closedIds.has(item.id));

  const header = (
    <header
      className={cn(
        "flex h-12 shrink-0 items-center gap-2 px-2.5",
        fullscreen && "pl-20",
      )}
    >
      <div
        ref={tabDock.listRef}
        {...tabDock.containerHandlers}
        className="relative flex min-w-0 flex-1 items-center gap-1 overflow-x-auto"
      >
        {tabs.map((item, index) => {
          const active = item.id === activeId;
          const title = item.title || "未命名产物";
          return (
            <div
              key={item.id}
              ref={tabDock.registerItem(index)}
              style={tabDock.itemStyle(index)}
              className={cn(
                "flex h-8 min-w-0 max-w-[200px] shrink-0 items-center gap-0.5 rounded-lg border pl-2.5 pr-1 text-[12px] transition-[transform,background-color,color] duration-75 ease-out will-change-transform",
                active
                  ? "border-border bg-accent font-medium text-foreground"
                  : "border-transparent text-muted-foreground hover:bg-accent/60 hover:text-foreground",
              )}
            >
              <button
                type="button"
                title={title}
                aria-current={active ? "true" : undefined}
                onClick={() => onActiveChange(item.id)}
                className="flex min-w-0 flex-1 items-center gap-1.5 py-1 text-left"
              >
                <ArtifactFormatIcon
                  format={item.format}
                  kind={item.kind}
                  path={item.path}
                  className="h-3.5 w-3.5 shrink-0 opacity-70"
                />
                <span className="min-w-0 flex-1 truncate">{title}</span>
              </button>
              <button
                type="button"
                aria-label={`关闭页签：${title}`}
                title="关闭页签"
                onClick={() => closeTab(item.id)}
                className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-background/60 hover:text-foreground"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          );
        })}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="h-8 w-8 shrink-0 rounded-lg"
              aria-label="打开更多产物页签"
              title="打开更多产物页签"
              disabled={addable.length === 0}
            >
              <Plus className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="start"
            side="bottom"
            className="max-h-[320px] w-56 overflow-y-auto"
          >
            {addable.map((item) => (
              <DropdownMenuItem
                key={item.id}
                onSelect={() => onActiveChange(item.id)}
              >
                <ArtifactFormatIcon
                  format={item.format}
                  kind={item.kind}
                  path={item.path}
                  className="h-4 w-4 shrink-0"
                />
                <span className="min-w-0 flex-1 truncate">
                  {item.title || "未命名产物"}
                </span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {extraActions}
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={fullscreen ? "退出全屏预览" : "全屏预览"}
          aria-pressed={fullscreen}
          title={fullscreen ? "退出全屏预览（Esc）" : "全屏预览"}
          onClick={() => setFullscreen((prev) => !prev)}
        >
          {fullscreen ? <Minimize2 /> : <Maximize2 />}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="关闭产物预览"
          title="关闭产物预览"
          onClick={onClose}
        >
          <X />
        </Button>
      </div>
    </header>
  );

  const body = (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {state.error ? (
        <div className="flex flex-1 items-center justify-center p-6 text-sm text-muted-foreground">
          {state.error}
        </div>
      ) : state.loading && !state.detail ? (
        <div className="flex flex-1 items-center justify-center p-6 text-sm text-muted-foreground">
          正在加载产物…
        </div>
      ) : state.detail ? (
        state.detail.format === "md" ? (
          <MarkdownDocument detail={state.detail} className="min-h-0 flex-1" />
        ) : (
          <ArtifactViewer
            detail={state.detail}
            showHeader={false}
            className="min-h-0 flex-1 rounded-none border-0 shadow-none"
          />
        )
      ) : null}
    </div>
  );

  if (fullscreen) {
    return (
      // 全屏层盖住顶部拖拽标题栏，需声明 no-drag，否则顶部按钮点击会被窗框拖拽吞掉
      <div className="fixed inset-0 z-50 flex min-h-0 flex-col bg-background [-webkit-app-region:no-drag]">
        {header}
        {body}
      </div>
    );
  }

  return (
    <aside
      className={cn(
        "flex min-h-0 min-w-0 flex-col bg-background",
        !width && !className && "flex-1",
        className,
      )}
      style={width ? { width } : undefined}
    >
      {header}
      {body}
    </aside>
  );
}
