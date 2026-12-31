import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactElement,
} from "react";
import {
  EllipsisVertical,
  ListChecks,
  MessagesSquare,
  PanelLeft,
  Pencil,
  Trash2,
} from "lucide-react";
import type { ArtifactDTO } from "@shared/schemas/ipc";
import { cn } from "@renderer/lib/utils";
import { useLessonStore } from "../stores/useLessonStore";
import { useLibraryTabsStore } from "../stores/useLibraryTabsStore";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Checkbox } from "../components/ui/checkbox";
import { ScrollArea } from "../components/ui/scroll-area";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from "../components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../components/ui/dropdown-menu";
import ActionButton from "../components/common/ActionButton";
import ListItem from "../components/common/ListItem";
import EmptyState from "../components/common/EmptyState";
import ConfirmDialog from "../components/common/ConfirmDialog";
import ArtifactFormatIcon from "../components/artifacts/ArtifactFormatIcon";
import ArtifactPreviewPanel from "../components/artifacts/ArtifactPreviewPanel";
import { formatLabel } from "../components/artifacts/ArtifactViewer";
import { formatDateTime } from "../utils/time";

interface Props {
  // 进入目标对话后切到学习页
  onOpenConversation?: () => void;
  // 左侧栏是否展开：收起时列表面板顶到窗口左侧，需要给 macOS 红黄绿控制按钮留出顶部空间
  sidebarOpen: boolean;
  // 展开左侧栏（仅侧栏收起时显示按钮）
  onToggleSidebar: () => void;
}

// 资料库「产物」页签内容：左侧产物列表（可拖动宽度）+ 右侧只读预览
export default function ArtifactsPage({
  onOpenConversation,
  sidebarOpen,
  onToggleSidebar,
}: Props): ReactElement {
  const [artifacts, setArtifacts] = useState<ArtifactDTO[]>([]);
  // 当前打开的产物与页签记录：存在全局 store，切到主对话再返回不丢失
  const activeId = useLibraryTabsStore((s) => s.activeId);
  const setActiveId = useLibraryTabsStore((s) => s.setActiveId);
  const tabIds = useLibraryTabsStore((s) => s.tabIds);
  const setTabs = useLibraryTabsStore((s) => s.setTabs);
  const [loading, setLoading] = useState(true);
  const [renameTarget, setRenameTarget] = useState<ArtifactDTO | null>(null);
  const [renameTitle, setRenameTitle] = useState("");
  const [error, setError] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<ArtifactDTO | null>(null);
  const [addError, setAddError] = useState("");
  const [batchMode, setBatchMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [batchDeleteOpen, setBatchDeleteOpen] = useState(false);
  // 左侧产物列表宽度：可拖动分隔条调整，并记住上次宽度（220~460）
  const [listWidth, setListWidth] = useState<number>(() => {
    const saved = Number(localStorage.getItem("artifacts.listWidth"));
    return Number.isFinite(saved) && saved >= 220 && saved <= 460 ? saved : 300;
  });

  const load = useCallback(async (): Promise<void> => {
    try {
      setArtifacts(await window.tutorApi.listArtifacts());
    } finally {
      setLoading(false);
    }
  }, []);

  // 打开产物：右侧预览面板负责加载内容并按页签展示
  const open = useCallback((id: string): void => {
    setAddError("");
    setActiveId(id);
  }, []);

  // 跳转到产物绑定的源对话
  const goToSession = async (sessionId: string): Promise<void> => {
    try {
      await useLessonStore.getState().loadSession(sessionId);
      onOpenConversation?.();
    } catch (err) {
      setAddError(err instanceof Error ? err.message : "打开对话失败");
    }
  };

  useEffect(() => {
    void load();
  }, [load]);

  // 首次加载完成后自动打开第一份产物；列表清空后重置标记，下次新增产物仍可自动打开
  const initialOpenedRef = useRef(false);
  useEffect(() => {
    if (loading) return;
    if (artifacts.length === 0) {
      initialOpenedRef.current = false;
      return;
    }
    if (initialOpenedRef.current) return;
    initialOpenedRef.current = true;
    // 已有记住的激活产物（如从主对话返回）时不覆盖
    if (activeId && artifacts.some((item) => item.id === activeId)) return;
    open(artifacts[0].id);
  }, [loading, artifacts, open, activeId]);

  const openRename = (artifact: ArtifactDTO): void => {
    setRenameTarget(artifact);
    setRenameTitle(artifact.title);
    setError("");
  };

  const submitRename = async (): Promise<void> => {
    if (!renameTarget) return;
    const title = renameTitle.trim();
    if (!title) {
      setError("名称不能为空");
      return;
    }
    await window.tutorApi.renameArtifact(renameTarget.id, title);
    setRenameTarget(null);
    await load();
  };

  // 删除产物后，若当前学习会话绑定过被删产物则重新载入，使会话按产物 id 查不到已删产物
  const reloadSessionIfBound = async (ids: string[]): Promise<void> => {
    const store = useLessonStore.getState();
    const sid = store.sessionId;
    if (!sid) return;
    const affected =
      ids.includes(store.artifactId ?? "") ||
      store.sessionArtifacts.some((item) => ids.includes(item.id));
    if (!affected) return;
    await store.loadSession(sid);
  };

  const handleDelete = async (): Promise<void> => {
    if (!deleteTarget) return;
    const deletedId = deleteTarget.id;
    await window.tutorApi.deleteArtifact(deletedId);
    await load();
    await reloadSessionIfBound([deletedId]);
  };

  const enterBatchMode = (): void => {
    setSelectedIds(new Set());
    setBatchMode(true);
  };
  const exitBatchMode = (): void => {
    setBatchMode(false);
    setSelectedIds(new Set());
  };
  const toggleSelectArtifact = (id: string): void => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  // 拖动左侧列表与右侧预览之间的分隔条，实时改变列表宽度
  const beginResizeList = (event: React.MouseEvent): void => {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = listWidth;
    const onMove = (ev: MouseEvent): void => {
      const next = Math.min(
        460,
        Math.max(220, startWidth + ev.clientX - startX),
      );
      setListWidth(next);
      localStorage.setItem("artifacts.listWidth", String(next));
    };
    const onUp = (): void => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      document.body.style.userSelect = "";
    };
    document.body.style.userSelect = "none";
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const allArtifactsSelected =
    artifacts.length > 0 && artifacts.every((item) => selectedIds.has(item.id));
  const toggleSelectAllArtifacts = (): void => {
    setSelectedIds(
      allArtifactsSelected
        ? new Set()
        : new Set(artifacts.map((item) => item.id)),
    );
  };

  // 有产物时才渲染右侧详情分区；无产物时只显示产物列表区
  const hasArtifacts = artifacts.length > 0;

  return (
    <div className="flex min-h-0 min-w-0 flex-1 bg-card">
      <aside
        className={cn(
          "flex min-h-0 flex-col bg-muted",
          // 分隔线只由右侧拖动条绘制，这里不再画边框，避免出现两条边界线
          hasArtifacts ? "shrink-0" : "flex-1",
        )}
        style={hasArtifacts ? { width: listWidth } : undefined}
      >
        {/* 顶部拖拽条：窗口隐藏系统标题栏，此区域用于拖动窗口；侧栏收起时在左侧显示展开按钮 */}
        <div
          className={cn(
            "flex h-12 shrink-0 items-center px-2 transition-[padding] duration-200 ease-out [-webkit-app-region:drag]",
            sidebarOpen ? "justify-end" : "pl-20",
          )}
        >
          {!sidebarOpen && (
            <Button
              variant="ghost"
              size="icon-sm"
              className="text-muted-foreground hover:text-foreground [-webkit-app-region:no-drag]"
              aria-label="展开左边栏"
              title="展开左边栏"
              onClick={onToggleSidebar}
            >
              <PanelLeft />
            </Button>
          )}
        </div>
        {/* 批量操作条：从列表项三点菜单进入批量模式后显示，可全选、删除或取消 */}
        {batchMode && (
          <div className="flex shrink-0 items-center gap-2 px-3 pb-2 pt-3">
            <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
              已选 {selectedIds.size} 项
            </span>
            <Button
              variant="ghost"
              size="xs"
              onClick={toggleSelectAllArtifacts}
            >
              {allArtifactsSelected ? "取消全选" : "全选"}
            </Button>
            <Button
              variant="ghost"
              size="xs"
              className="px-2"
              disabled={selectedIds.size === 0}
              onClick={() => setBatchDeleteOpen(true)}
              aria-label="删除选中的产物"
              title="删除选中的产物"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
            <Button variant="ghost" size="xs" onClick={exitBatchMode}>
              取消
            </Button>
          </div>
        )}
        {/* 列表顶部不再额外加内边距，第一条紧贴顶部拖拽条下方，与侧栏导航首项对齐 */}
        <ScrollArea
          className="min-h-0 flex-1"
          viewportClassName={cn("space-y-0.5 px-2 pb-2", batchMode && "pt-1")}
        >
          {loading ? (
            <div className="space-y-0.5">
              {[0, 1, 2].map((index) => (
                <div
                  key={index}
                  className="animate-pulse rounded-lg px-2.5 py-3"
                >
                  <div className="h-3.5 w-2/3 rounded bg-accent" />
                  <div className="mt-2 h-3 w-1/2 rounded bg-accent" />
                </div>
              ))}
            </div>
          ) : artifacts.length === 0 ? (
            // 无产物时空状态在列表区域内水平、垂直居中
            <div className="flex h-full items-center justify-center">
              <EmptyState
                compact
                title="还没有产物"
                action={
                  onOpenConversation && (
                    <ActionButton
                      variant="soft"
                      size="sm"
                      onClick={onOpenConversation}
                    >
                      去对话
                    </ActionButton>
                  )
                }
              />
            </div>
          ) : (
            <div className="relative space-y-0.5">
              {artifacts.map((artifact) => {
                const selected = selectedIds.has(artifact.id);
                return (
                  <ListItem
                    key={artifact.id}
                    active={activeId === artifact.id}
                    selectable={batchMode}
                    selection={
                      batchMode ? (
                        <Checkbox
                          checked={selected}
                          onCheckedChange={() =>
                            toggleSelectArtifact(artifact.id)
                          }
                          aria-label={`选择 ${artifact.title}`}
                        />
                      ) : undefined
                    }
                    onSelect={
                      batchMode
                        ? () => toggleSelectArtifact(artifact.id)
                        : () => void open(artifact.id)
                    }
                    icon={
                      <ArtifactFormatIcon
                        format={artifact.format}
                        kind={artifact.kind}
                        path={artifact.path}
                        className="h-4 w-4 text-muted-foreground"
                      />
                    }
                    title={artifact.title}
                    meta={
                      <span className="tabular-nums">
                        {formatLabel(artifact.format)}
                        {artifact.kind === "lesson"
                          ? ` · ${artifact.block_count} 张卡片`
                          : ""}{" "}
                        · {formatDateTime(artifact.updated_at)}
                      </span>
                    }
                    actions={
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label="更多操作"
                            title="更多操作"
                          >
                            <EllipsisVertical />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" side="bottom">
                          {artifact.session_id ? (
                            <DropdownMenuItem
                              onSelect={() =>
                                void goToSession(artifact.session_id as string)
                              }
                            >
                              <MessagesSquare /> 前往会话
                            </DropdownMenuItem>
                          ) : (
                            <DropdownMenuItem disabled>
                              源对话已删除
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuItem
                            onSelect={() => openRename(artifact)}
                          >
                            <Pencil /> 重命名
                          </DropdownMenuItem>
                          <DropdownMenuItem onSelect={enterBatchMode}>
                            <ListChecks /> 批量操作
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            onSelect={() => setDeleteTarget(artifact)}
                            aria-label="删除产物"
                          >
                            <Trash2 />
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    }
                  />
                );
              })}
            </div>
          )}
        </ScrollArea>
      </aside>

      {hasArtifacts && (
        <>
          {/* 左右分栏拖动条：拖动改变产物列表宽度 */}
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="拖动调整产物列表宽度"
            title="拖动调整产物列表宽度"
            onMouseDown={beginResizeList}
            className="group relative w-[5px] shrink-0 cursor-col-resize"
          >
            <div className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-border transition-colors group-hover:bg-muted-foreground/40 group-active:bg-muted-foreground/60" />
          </div>

          <section className="flex min-w-0 flex-1 flex-col">
            {activeId ? (
              <>
                {addError && (
                  <p className="shrink-0 px-4 pt-2 text-[12px] text-destructive">
                    {addError}
                  </p>
                )}
                <ArtifactPreviewPanel
                  artifacts={artifacts}
                  activeId={activeId}
                  onActiveChange={setActiveId}
                  onClose={() => setActiveId(null)}
                  initialTabIds={tabIds}
                  onTabIdsChange={setTabs}
                />
              </>
            ) : (
              // 未选中产物时不展示详情内容与空状态，只保留顶部拖拽条
              <header className="flex h-12 shrink-0 items-center justify-end gap-1.5 px-4" />
            )}
          </section>
        </>
      )}

      {/* 重命名弹窗：回车提交，保留名称非空校验 */}
      <Dialog
        open={Boolean(renameTarget)}
        onOpenChange={(open) => {
          if (!open) {
            setRenameTarget(null);
            setError("");
          }
        }}
      >
        <DialogContent className="max-w-[400px] overflow-hidden">
          <DialogTitle>重命名产物</DialogTitle>
          <DialogDescription>
            给这份产物起一个容易记住的名字。
          </DialogDescription>
          <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              void submitRename();
            }}
          >
            <Input
              name="artifactTitle"
              aria-label="产物名称"
              value={renameTitle}
              maxLength={100}
              required
              autoFocus
              autoComplete="off"
              onChange={(e) => {
                setRenameTitle(e.target.value);
                if (error) setError("");
              }}
              onFocus={(e) => e.currentTarget.select()}
              placeholder="例如：相反数"
              className="h-10"
            />
            {error && <p className="text-[13px] text-destructive">{error}</p>}
            <DialogFooter>
              <DialogClose asChild>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setRenameTarget(null);
                    setError("");
                  }}
                >
                  取消
                </Button>
              </DialogClose>
              <Button type="submit" size="sm">
                保存
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="删除这份产物？"
        description={
          deleteTarget
            ? `「${deleteTarget.title}」删除后无法恢复，对应的对话记录会保留。`
            : undefined
        }
        confirmText="删除"
        onConfirm={handleDelete}
      />

      <ConfirmDialog
        open={batchDeleteOpen}
        onOpenChange={(open) => {
          if (!open) setBatchDeleteOpen(false);
        }}
        title={`删除选中的 ${selectedIds.size} 份产物？`}
        description="删除后无法恢复，对应的对话记录会保留。"
        confirmText="删除"
        onConfirm={async () => {
          const ids = [...selectedIds];
          await window.tutorApi.deleteArtifacts(ids);
          if (activeId && ids.includes(activeId)) {
            close();
          }
          await load();
          await reloadSessionIfBound(ids);
          setBatchDeleteOpen(false);
          exitBatchMode();
        }}
      />
    </div>
  );
}
