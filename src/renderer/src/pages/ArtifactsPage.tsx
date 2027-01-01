import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactElement,
} from "react";
import {
  Check,
  ChevronRight,
  Ellipsis,
  Folder,
  FolderOpen,
  FolderPlus,
  ListChecks,
  MessagesSquare,
  PanelLeft,
  Pencil,
  Pin,
  PinOff,
  Trash2,
  X,
} from "lucide-react";
import type {
  ArtifactDTO,
  ArtifactFolderDTO,
} from "@shared/schemas/ipc";
import { cn } from "@renderer/lib/utils";
import { useIsNarrow } from "@renderer/lib/useIsNarrow";
import { useLessonStore } from "../stores/useLessonStore";
import { useThemeStore } from "../stores/useThemeStore";
import { useLibraryTabsStore } from "../stores/useLibraryTabsStore";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Checkbox } from "../components/ui/checkbox";
import { ScrollArea } from "../components/ui/scroll-area";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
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

// 资料库左侧产物列表的展示视图：按会话汇总 / 自定义文件夹归类
type ViewMode = "session" | "folder";
const DEFAULT_VIEW_KEY = "artifacts.defaultView";

function readSavedView(): ViewMode | null {
  const saved = localStorage.getItem(DEFAULT_VIEW_KEY);
  return saved === "session" || saved === "folder" ? saved : null;
}

interface ArtifactGroup {
  key: string;
  label: string;
  kind: "session" | "folder" | "unfiled";
  folderId: string;
  // 父文件夹 id：文件夹视图用于折叠祖先时隐藏后代，顶层为空串
  parentId: string;
  // 缩进层级：会话分组为 0，文件夹按树深度递增
  depth: number;
  // 直接子文件夹数量与包含子文件夹产物的总数
  childCount: number;
  subtreeCount: number;
  items: ArtifactDTO[];
}

// 与主进程 library.ts 的 ARTIFACT_FOLDER_MAX_DEPTH 保持一致：文件夹最多 5 层
const ARTIFACT_FOLDER_MAX_DEPTH = 5;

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
  // 资料库外观开关：文件夹计数与产物日期由外观设置控制
  const showFolderCount = useThemeStore((s) => s.showFolderCount);
  const showFileDate = useThemeStore((s) => s.showFileDate);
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
  // 视图切换：默认取上次用图钉钉住的视图，未钉住时按会话汇总
  const [viewMode, setViewMode] = useState<ViewMode>(
    () => readSavedView() ?? "session",
  );
  const [defaultView, setDefaultView] = useState<ViewMode | null>(() =>
    readSavedView(),
  );
  // 自定义文件夹与所属会话（按会话汇总视图需要会话标题）
  const [folders, setFolders] = useState<ArtifactFolderDTO[]>([]);
  // 会话列表直接取全局 store：侧栏重命名会话后，资料库「按会话汇总」分组名同步更新
  const sessions = useLessonStore((s) => s.sessions);
  // 重命名文件夹：与新建文件夹一致，直接在分组头位置显示内联输入框
  const [renamingFolderId, setRenamingFolderId] = useState<string | null>(null);
  const [renamingFolderName, setRenamingFolderName] = useState("");
  const [renamingFolderError, setRenamingFolderError] = useState("");
  // 新建文件夹：在目标父文件夹下直接插入一行内联输入，失焦或点 X 取消；空串表示新建顶层文件夹
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [creatingParentId, setCreatingParentId] = useState("");
  const [creatingName, setCreatingName] = useState("");
  const [creatingError, setCreatingError] = useState("");
  const [folderDeleteTarget, setFolderDeleteTarget] =
    useState<ArtifactFolderDTO | null>(null);
  // 折叠的分组 key（session:<id> / folder:<id> / folder:unfiled）
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(
    () => new Set(),
  );
  // 左侧产物列表宽度：可拖动分隔条调整，并记住上次宽度（220~460）
  const [listWidth, setListWidth] = useState<number>(() => {
    const saved = Number(localStorage.getItem("artifacts.listWidth"));
    return Number.isFinite(saved) && saved >= 220 && saved <= 460 ? saved : 300;
  });
  const isNarrow = useIsNarrow();
  // 窄屏预览覆盖层：点击产物后在列表上方全屏打开，关闭后回到列表
  const [narrowPreviewOpen, setNarrowPreviewOpen] = useState(false);

  const load = useCallback(async (): Promise<void> => {
    try {
      const [artifactList, folderList] = await Promise.all([
        window.tutorApi.listArtifacts(),
        window.tutorApi.listArtifactFolders(),
      ]);
      setArtifacts(artifactList);
      setFolders(folderList);
      await useLessonStore.getState().loadSessions();
    } finally {
      setLoading(false);
    }
  }, []);

  // 打开产物：右侧预览面板负责加载内容并按页签展示；窄屏改为覆盖层打开
  const open = useCallback(
    (id: string): void => {
      setAddError("");
      setActiveId(id);
      if (isNarrow) setNarrowPreviewOpen(true);
    },
    [isNarrow, setActiveId],
  );

  // 跳转到产物绑定的源对话：该会话已在独立窗口打开时只聚焦该窗口，主窗口不切换
  const goToSession = async (sessionId: string): Promise<void> => {
    try {
      const focused = await window.tutorApi.focusSessionWindow(sessionId);
      if (focused.found) return;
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
    // 窄屏不自动打开预览覆盖层，保留列表供用户选择；窗口拉宽后再自动打开
    if (isNarrow) return;
    initialOpenedRef.current = true;
    // 已有记住的激活产物（如从主对话返回）时不覆盖
    if (activeId && artifacts.some((item) => item.id === activeId)) return;
    open(artifacts[0].id);
  }, [loading, artifacts, open, activeId, isNarrow]);

  // 开始重命名产物：改为在列表原行内联输入，不再弹窗
  const openRename = (artifact: ArtifactDTO): void => {
    setRenameTarget(artifact);
    setRenameTitle(artifact.title);
    setError("");
  };

  const cancelRename = (): void => {
    setRenameTarget(null);
    setError("");
  };

  // 提交内联重命名：名称为空时提示，成功后收起输入行并刷新列表
  const submitRename = async (): Promise<void> => {
    if (!renameTarget) return;
    const title = renameTitle.trim();
    if (!title) {
      setError("名称不能为空");
      return;
    }
    try {
      await window.tutorApi.renameArtifact(renameTarget.id, title);
      setRenameTarget(null);
      await load();
    } catch (err) {
      setError(readErrorMessage(err, "重命名失败"));
    }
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

  // 图钉按钮：把当前视图钉为默认视图，再次点击取消（下次进资料库按默认视图显示）
  const toggleDefaultView = (): void => {
    if (defaultView === viewMode) {
      localStorage.removeItem(DEFAULT_VIEW_KEY);
      setDefaultView(null);
      return;
    }
    localStorage.setItem(DEFAULT_VIEW_KEY, viewMode);
    setDefaultView(viewMode);
  };

  // 提取主进程错误里的可读文案（去掉 Electron 包装的 "Error: " 前缀）
  const readErrorMessage = (err: unknown, fallback: string): string => {
    const message = err instanceof Error ? err.message : fallback;
    const idx = message.lastIndexOf("Error: ");
    return idx >= 0 ? message.slice(idx + 7) : message;
  };

  // 开始重命名文件夹：在分组头位置内联编辑，不再弹窗
  const startRenameFolder = (folder: ArtifactFolderDTO): void => {
    setRenamingFolderId(folder.id);
    setRenamingFolderName(folder.name);
    setRenamingFolderError("");
  };

  const cancelRenameFolder = (): void => {
    setRenamingFolderId(null);
    setRenamingFolderName("");
    setRenamingFolderError("");
  };

  // 提交文件夹重命名：校验非空后提交并重新加载列表
  const submitRenameFolder = async (folderId: string): Promise<void> => {
    const name = renamingFolderName.trim();
    if (!name) {
      setRenamingFolderError("文件夹名称不能为空");
      return;
    }
    try {
      await window.tutorApi.renameArtifactFolder(folderId, name);
      cancelRenameFolder();
      await load();
    } catch (err) {
      setRenamingFolderError(readErrorMessage(err, "操作失败"));
    }
  };

  // 开始内联新建文件夹：parentId 为空新建顶层，否则在该文件夹下新建子文件夹；父文件夹折叠时先展开
  const startCreateFolder = (parentId = ""): void => {
    if (parentId) {
      setCollapsedGroups((prev) => {
        const key = `folder:${parentId}`;
        if (!prev.has(key)) return prev;
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    }
    setCreatingParentId(parentId);
    setCreatingFolder(true);
    setCreatingName("");
    setCreatingError("");
  };

  const cancelCreateFolder = (): void => {
    setCreatingFolder(false);
    setCreatingParentId("");
    setCreatingName("");
    setCreatingError("");
  };

  // 提交内联新建文件夹：名称为空时提示，成功后收起输入行并刷新列表
  const submitCreateFolder = async (): Promise<void> => {
    const name = creatingName.trim();
    if (!name) {
      setCreatingError("文件夹名称不能为空");
      return;
    }
    try {
      await window.tutorApi.createArtifactFolder(name, creatingParentId);
      cancelCreateFolder();
      await load();
    } catch (err) {
      setCreatingError(readErrorMessage(err, "创建失败"));
    }
  };

  const handleFolderDelete = async (): Promise<void> => {
    if (!folderDeleteTarget) return;
    await window.tutorApi.deleteArtifactFolder(folderDeleteTarget.id);
    setFolderDeleteTarget(null);
    await load();
  };

  // 把产物移动到指定文件夹（空串表示未归类）；同一目标不重复提交
  const moveArtifactToFolder = async (
    artifact: ArtifactDTO,
    folderId: string,
  ): Promise<void> => {
    if (artifact.folder_id === folderId) return;
    await window.tutorApi.moveArtifactToFolder(artifact.id, folderId);
    await load();
  };

  // 产物置顶/取消置顶：成功后重新加载列表（后端已按置顶优先排序）
  const toggleArtifactPinned = async (artifact: ArtifactDTO): Promise<void> => {
    try {
      await window.tutorApi.setArtifactPinned(
        artifact.id,
        artifact.pinned_at === 0,
      );
      await load();
    } catch (err) {
      setError(readErrorMessage(err, "置顶失败"));
    }
  };

  const toggleGroupCollapsed = (key: string): void => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  // 文件夹树：按父子关系展开为带深度与路径的顺序列表，供分组展示和「移动到文件夹」菜单共用
  const folderTree = (() => {
    const childrenByParent = new Map<string, ArtifactFolderDTO[]>();
    for (const folder of folders) {
      const parentKey = folder.parent_id || "";
      const list = childrenByParent.get(parentKey) ?? [];
      list.push(folder);
      childrenByParent.set(parentKey, list);
    }
    const rows: { folder: ArtifactFolderDTO; depth: number; path: string }[] = [];
    const walk = (parentId: string, depth: number, prefix: string): void => {
      for (const folder of childrenByParent.get(parentId) ?? []) {
        const path = prefix ? `${prefix}/${folder.name}` : folder.name;
        rows.push({ folder, depth, path });
        walk(folder.id, depth + 1, path);
      }
    };
    walk("", 0, "");
    return { rows, childrenByParent };
  })();
  const folderParentById = new Map(
    folders.map((folder) => [folder.id, folder.parent_id || ""]),
  );

  // 按当前视图生成分组：按会话汇总（会话标题取自章节名，缺失归到已删除会话）或自定义文件夹归类（树形顺序）
  const groups: ArtifactGroup[] = (() => {
    if (viewMode === "session") {
      const titleById = new Map<string, string>();
      const orderIds: string[] = [];
      for (const session of sessions) {
        titleById.set(session.id, session.chapter || "未命名会话");
        orderIds.push(session.id);
      }
      const bucket = new Map<string, ArtifactDTO[]>();
      for (const artifact of artifacts) {
        const key = artifact.session_id ?? "__deleted__";
        const list = bucket.get(key) ?? [];
        list.push(artifact);
        bucket.set(key, list);
      }
      const result: ArtifactGroup[] = [];
      for (const key of orderIds) {
        const items = bucket.get(key);
        if (items?.length) {
          result.push({
            key: `session:${key}`,
            label: titleById.get(key) ?? "未命名会话",
            kind: "session",
            folderId: "",
            parentId: "",
            depth: 0,
            childCount: 0,
            subtreeCount: items.length,
            items,
          });
        }
        bucket.delete(key);
      }
      for (const [key, items] of bucket) {
        result.push({
          key: `session:${key}`,
          label: key === "__deleted__" ? "已删除会话" : "未命名会话",
          kind: "session",
          folderId: "",
          parentId: "",
          depth: 0,
          childCount: 0,
          subtreeCount: items.length,
          items,
        });
      }
      return result;
    }
    // 先统计每个文件夹子树内的产物总数（自身 + 所有后代文件夹），用于分组头计数
    const subtreeCounts = new Map<string, number>();
    for (let index = folderTree.rows.length - 1; index >= 0; index -= 1) {
      const { folder } = folderTree.rows[index];
      const own = artifacts.filter((item) => item.folder_id === folder.id).length;
      const children = folderTree.childrenByParent.get(folder.id) ?? [];
      const childTotal = children.reduce(
        (sum, child) => sum + (subtreeCounts.get(child.id) ?? 0),
        0,
      );
      subtreeCounts.set(folder.id, own + childTotal);
    }
    const result: ArtifactGroup[] = folderTree.rows.map(({ folder, depth }) => ({
      key: `folder:${folder.id}`,
      label: folder.name,
      kind: "folder",
      folderId: folder.id,
      parentId: folder.parent_id || "",
      depth,
      childCount: folderTree.childrenByParent.get(folder.id)?.length ?? 0,
      subtreeCount: subtreeCounts.get(folder.id) ?? 0,
      items: artifacts.filter((item) => item.folder_id === folder.id),
    }));
    const unfiled = artifacts.filter((item) => !item.folder_id);
    if (unfiled.length > 0) {
      result.push({
        key: "folder:unfiled",
        label: "未归类",
        kind: "unfiled",
        folderId: "",
        parentId: "",
        depth: 0,
        childCount: 0,
        subtreeCount: unfiled.length,
        items: unfiled,
      });
    }
    return result;
  })();

  // 某个文件夹被祖先折叠时隐藏（会话视图没有父子关系，始终可见）
  const isGroupHidden = (group: ArtifactGroup): boolean => {
    if (group.kind !== "folder") return false;
    let parentId = group.parentId;
    const seen = new Set<string>();
    while (parentId) {
      if (seen.has(parentId)) break;
      seen.add(parentId);
      if (collapsedGroups.has(`folder:${parentId}`)) return true;
      parentId = folderParentById.get(parentId) ?? "";
    }
    return false;
  };
  const visibleGroups = groups.filter((group) => !isGroupHidden(group));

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

  // 新建文件夹的内联输入行：depth 控制缩进；失焦且焦点未落在行内时取消
  const renderCreateFolderInput = (depth: number): ReactElement => (
    <div
      className="space-y-1 rounded-md bg-accent/60 px-1.5 py-1"
      style={depth > 0 ? { paddingLeft: 6 + depth * 14 } : undefined}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          cancelCreateFolder();
        }
      }}
    >
      <div className="flex h-7 items-center gap-1">
        <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        <Folder className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        <Input
          name="newFolderName"
          aria-label="新文件夹名称"
          value={creatingName}
          maxLength={30}
          autoFocus
          autoComplete="off"
          placeholder="输入文件夹名称"
          className="h-6 min-w-0 flex-1 bg-transparent px-1.5 py-0 text-[12px] dark:bg-transparent"
          onChange={(e) => {
            setCreatingName(e.target.value);
            if (creatingError) setCreatingError("");
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void submitCreateFolder();
            }
            if (e.key === "Escape") cancelCreateFolder();
          }}
        />
        <Button
          variant="ghost"
          size="icon-sm"
          className="h-6 w-6 shrink-0"
          aria-label="保存文件夹"
          title="保存"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => void submitCreateFolder()}
        >
          <Check className="h-3.5 w-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          className="h-6 w-6 shrink-0"
          aria-label="取消新建文件夹"
          title="取消"
          onMouseDown={(e) => e.preventDefault()}
          onClick={cancelCreateFolder}
        >
          <X className="h-3.5 w-3.5" />
        </Button>
      </div>
      {creatingError && (
        <p className="pl-6 text-[12px] text-destructive">{creatingError}</p>
      )}
    </div>
  );

  return (
    <div className="app-content-root flex min-h-0 min-w-0 flex-1 bg-background">
      <aside
        className={cn(
          "app-content-panel flex min-h-0 flex-col bg-background",
          // 分隔线只由右侧拖动条绘制，这里不再画边框，避免出现两条边界线
          isNarrow ? "min-w-0 flex-1" : hasArtifacts ? "shrink-0" : "flex-1",
        )}
        style={hasArtifacts && !isNarrow ? { width: listWidth } : undefined}
      >
        {/* 顶部拖拽条：窗口隐藏系统标题栏，此区域用于拖动窗口；视图切换、新建文件夹与图钉都收在这一行 */}
        <div
          className={cn(
            "flex h-12 shrink-0 items-center justify-between gap-2 px-2 transition-[padding] duration-200 ease-out [-webkit-app-region:drag]",
            !sidebarOpen && "pl-20",
          )}
        >
          {batchMode ? (
            /* 批量选中状态：顶部整行切换为批量操作控件，取消后恢复普通图标 */
            <div className="flex min-w-0 flex-1 items-center gap-1 [-webkit-app-region:no-drag]">
              <span className="min-w-0 flex-1 truncate px-1 text-xs text-muted-foreground">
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
          ) : (
            <>
          <div className="flex min-w-0 items-center gap-1 [-webkit-app-region:no-drag]">
            {!sidebarOpen && (
              <Button
                variant="ghost"
                size="icon-sm"
                className="text-muted-foreground hover:text-foreground"
                aria-label="展开左边栏"
                title="展开左边栏"
                onClick={onToggleSidebar}
              >
                <PanelLeft />
              </Button>
            )}
            <div
              role="tablist"
              aria-label="产物分组视图"
              className="inline-flex items-center gap-0.5 rounded-md bg-accent p-0.5"
            >
              <Button
                variant="ghost"
                size="icon-sm"
                role="tab"
                aria-selected={viewMode === "session"}
                className={cn(
                  "h-6 w-7 rounded-[5px]",
                  viewMode === "session"
                    ? "bg-background text-foreground shadow-sm hover:bg-background"
                    : "text-muted-foreground",
                )}
                aria-label="按会话汇总"
                title="按会话汇总"
                onClick={() => setViewMode("session")}
              >
                <MessagesSquare className="h-3.5 w-3.5" />
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                role="tab"
                aria-selected={viewMode === "folder"}
                className={cn(
                  "h-6 w-7 rounded-[5px]",
                  viewMode === "folder"
                    ? "bg-background text-foreground shadow-sm hover:bg-background"
                    : "text-muted-foreground",
                )}
                aria-label="自定义文件夹"
                title="自定义文件夹"
                onClick={() => setViewMode("folder")}
              >
                <Folder className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-0.5 [-webkit-app-region:no-drag]">
            {viewMode === "folder" && !batchMode && (
              <Button
                variant="ghost"
                size="icon-sm"
                className="text-muted-foreground hover:text-foreground"
                aria-label="新建文件夹"
                title="新建文件夹"
                onClick={() => startCreateFolder()}
              >
                <FolderPlus className="h-3.5 w-3.5" />
              </Button>
            )}
            <Button
              variant="ghost"
              size="icon-sm"
              className={cn(
                defaultView === viewMode
                  ? "text-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
              aria-label={
                defaultView === viewMode ? "取消默认视图" : "设为默认视图"
              }
              title={
                defaultView === viewMode
                  ? "取消默认视图"
                  : "设为默认视图（下次打开资料库按此视图显示）"
              }
              aria-pressed={defaultView === viewMode}
              onClick={toggleDefaultView}
            >
              <Pin
                className={cn(
                  "h-3.5 w-3.5",
                  defaultView === viewMode && "fill-current",
                )}
              />
            </Button>
          </div>
            </>
          )}
        </div>

        {/* 列表顶部不再额外加内边距，第一条紧贴顶部拖拽条下方，与侧栏导航首项对齐 */}
        <ScrollArea
          className="min-h-0 flex-1"
          viewportClassName="space-y-0.5 px-2 pb-2"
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
            <div className="relative space-y-1">
              {visibleGroups.map((group) => {
                const collapsed = collapsedGroups.has(group.key);
                // 文件夹图标按展开/收起显示打开或闭合样式，悬停时才切换为展开/收起箭头
                return (
                  <div key={group.key} className="space-y-0.5">
                    {/* 分组头：点击折叠/展开；文件夹可重命名或删除，按树深度缩进 */}
                    <div
                      className="group/header flex h-8 items-center gap-1 rounded-md px-1.5 text-[13px] font-semibold text-foreground/85 hover:bg-accent/60"
                      style={
                        group.depth > 0
                          ? { paddingLeft: 6 + group.depth * 14 }
                          : undefined
                      }
                    >
                      {group.kind === "folder" &&
                      renamingFolderId === group.folderId ? (
                        <>
                          {collapsed ? (
                            <Folder className="h-[18px] w-[18px] shrink-0 text-foreground/75" />
                          ) : (
                            <FolderOpen className="h-[18px] w-[18px] shrink-0 text-foreground/75" />
                          )}
                          <Input
                            name="renameFolderName"
                            aria-label="文件夹名称"
                            value={renamingFolderName}
                            maxLength={30}
                            autoFocus
                            autoComplete="off"
                            className="h-6 min-w-0 flex-1 bg-transparent px-1.5 py-0 text-[12px] dark:bg-transparent"
                            onChange={(e) => {
                              setRenamingFolderName(e.target.value);
                              if (renamingFolderError) {
                                setRenamingFolderError("");
                              }
                            }}
                            onFocus={(e) => e.currentTarget.select()}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                void submitRenameFolder(group.folderId);
                              }
                              if (e.key === "Escape") cancelRenameFolder();
                            }}
                          />
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            className="h-6 w-6 shrink-0"
                            aria-label="保存文件夹名称"
                            title="保存"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() =>
                              void submitRenameFolder(group.folderId)
                            }
                          >
                            <Check className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            className="h-6 w-6 shrink-0"
                            aria-label="取消重命名"
                            title="取消"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={cancelRenameFolder}
                          >
                            <X className="h-3.5 w-3.5" />
                          </Button>
                        </>
                      ) : (
                      <button
                        type="button"
                        className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                        aria-expanded={!collapsed}
                        onClick={() => toggleGroupCollapsed(group.key)}
                      >
                        {/* 收起显示闭合文件夹，展开显示打开文件夹；悬停时临时切换为展开/收起箭头 */}
                        <span className="relative flex h-[18px] w-[18px] shrink-0 items-center justify-center">
                          <ChevronRight
                            className={cn(
                              "h-3.5 w-3.5 text-muted-foreground transition-transform",
                              !collapsed && "rotate-90",
                              "opacity-0 group-hover/header:opacity-100",
                            )}
                          />
                          {collapsed ? (
                            <Folder
                              className={cn(
                                "absolute h-[18px] w-[18px] text-foreground/75 transition-opacity",
                                "opacity-100 group-hover/header:opacity-0",
                              )}
                            />
                          ) : (
                            <FolderOpen
                              className={cn(
                                "absolute h-[18px] w-[18px] text-foreground/75 transition-opacity",
                                "opacity-100 group-hover/header:opacity-0",
                              )}
                            />
                          )}
                        </span>
                        <span className="min-w-0 truncate">{group.label}</span>
                        {showFolderCount && (
                          <span className="shrink-0 text-[12px] font-normal tabular-nums text-muted-foreground">
                            {group.subtreeCount}
                          </span>
                        )}
                      </button>
                      )}
                      {group.kind === "folder" &&
                        !batchMode &&
                        renamingFolderId !== group.folderId && (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              className="h-6 w-6 opacity-0 group-hover/header:opacity-100 data-[state=open]:opacity-100"
                              aria-label={`${group.label} 文件夹操作`}
                              title="文件夹操作"
                            >
                              <Ellipsis className="h-3.5 w-3.5" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" side="bottom">
                            {group.depth + 1 < ARTIFACT_FOLDER_MAX_DEPTH && (
                              <DropdownMenuItem
                                onSelect={() =>
                                  startCreateFolder(group.folderId)
                                }
                              >
                                <FolderPlus /> 新建子文件夹
                              </DropdownMenuItem>
                            )}
                            <DropdownMenuItem
                              onSelect={() => {
                                const folder = folders.find(
                                  (item) => item.id === group.folderId,
                                );
                                if (folder) startRenameFolder(folder);
                              }}
                            >
                              <Pencil /> 重命名
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              onSelect={() => {
                                const folder = folders.find(
                                  (item) => item.id === group.folderId,
                                );
                                if (folder) setFolderDeleteTarget(folder);
                              }}
                              aria-label="删除文件夹"
                            >
                              <Trash2 />
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      )}
                    </div>
                    {!collapsed &&
                      (group.items.length === 0 ? (
                        group.childCount === 0 &&
                        !(
                          creatingFolder &&
                          creatingParentId === group.folderId
                        ) && (
                          <p
                            className="pb-1 text-[12px] text-muted-foreground/70"
                            style={{
                              paddingLeft: 28 + group.depth * 14,
                            }}
                          >
                            暂无产物
                          </p>
                        )
                      ) : (
                        <div
                          className="space-y-0.5"
                          style={{
                            paddingLeft: 12 + group.depth * 14,
                          }}
                        >
                          {group.items.map((artifact) => {
                          const selected = selectedIds.has(artifact.id);
                          // 重命名中的产物：原行替换为内联输入框，交互与新建文件夹一致
                          if (renameTarget?.id === artifact.id) {
                            return (
                              <div key={artifact.id} className="space-y-0.5">
                                <div className="flex items-center gap-1 rounded-lg bg-accent px-2 py-1.5">
                                  <ArtifactFormatIcon
                                    format={artifact.format}
                                    kind={artifact.kind}
                                    path={artifact.path}
                                    className="h-[18px] w-[18px] shrink-0 text-foreground/75"
                                  />
                                  <Input
                                    name="artifactTitle"
                                    aria-label="产物名称"
                                    value={renameTitle}
                                    maxLength={100}
                                    autoFocus
                                    autoComplete="off"
                                    className="h-7 min-w-0 flex-1 bg-transparent px-1.5 py-0 text-[13px] dark:bg-transparent"
                                    onChange={(e) => {
                                      setRenameTitle(e.target.value);
                                      if (error) setError("");
                                    }}
                                    onFocus={(e) => e.currentTarget.select()}
                                    onKeyDown={(e) => {
                                      if (e.key === "Enter") {
                                        e.preventDefault();
                                        void submitRename();
                                      }
                                      if (e.key === "Escape") cancelRename();
                                    }}
                                  />
                                  <Button
                                    variant="ghost"
                                    size="icon-sm"
                                    className="h-6 w-6 shrink-0"
                                    aria-label="保存产物名称"
                                    title="保存"
                                    onMouseDown={(e) => e.preventDefault()}
                                    onClick={() => void submitRename()}
                                  >
                                    <Check className="h-3.5 w-3.5" />
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="icon-sm"
                                    className="h-6 w-6 shrink-0"
                                    aria-label="取消重命名"
                                    title="取消"
                                    onMouseDown={(e) => e.preventDefault()}
                                    onClick={cancelRename}
                                  >
                                    <X className="h-3.5 w-3.5" />
                                  </Button>
                                </div>
                                {error && (
                                  <p className="pl-6 text-[12px] text-destructive">
                                    {error}
                                  </p>
                                )}
                              </div>
                            );
                          }
                          return (
                            <ListItem
                              key={artifact.id}
                              active={activeId === artifact.id}
                              pinned={artifact.pinned_at > 0}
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
                                  className="h-[18px] w-[18px] text-foreground/75"
                                />
                              }
                              title={artifact.title}
                              meta={
                                showFileDate ? (
                                  <span className="tabular-nums">
                                    {formatLabel(artifact.format)}
                                    {artifact.kind === "lesson"
                                      ? ` · ${artifact.block_count} 张卡片`
                                      : ""}{" "}
                                    · {formatDateTime(artifact.updated_at)}
                                  </span>
                                ) : undefined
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
                                      <Ellipsis />
                                    </Button>
                                  </DropdownMenuTrigger>
                                  <DropdownMenuContent
                                    align="end"
                                    side="bottom"
                                  >
                                    <DropdownMenuItem
                                      onSelect={() =>
                                        void toggleArtifactPinned(artifact)
                                      }
                                    >
                                      {artifact.pinned_at > 0 ? (
                                        <>
                                          <PinOff /> 取消置顶
                                        </>
                                      ) : (
                                        <>
                                          <Pin /> 置顶
                                        </>
                                      )}
                                    </DropdownMenuItem>
                                    {artifact.session_id ? (
                                      <DropdownMenuItem
                                        onSelect={() =>
                                          void goToSession(
                                            artifact.session_id as string,
                                          )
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
                                    <DropdownMenuSub>
                                      <DropdownMenuSubTrigger>
                                        <Folder /> 移动到文件夹
                                      </DropdownMenuSubTrigger>
                                      <DropdownMenuSubContent>
                                        {folderTree.rows.map(
                                          ({ folder, depth, path }) => (
                                            <DropdownMenuItem
                                              key={folder.id}
                                              onSelect={() =>
                                                void moveArtifactToFolder(
                                                  artifact,
                                                  folder.id,
                                                )
                                              }
                                            >
                                              <span
                                                className="flex w-4 shrink-0 items-center justify-center"
                                                style={{
                                                  marginLeft: depth * 12,
                                                }}
                                              >
                                                {artifact.folder_id ===
                                                  folder.id && (
                                                  <Check className="h-3.5 w-3.5" />
                                                )}
                                              </span>
                                              <span
                                                className="max-w-[160px] truncate"
                                                title={path}
                                              >
                                                {folder.name}
                                              </span>
                                            </DropdownMenuItem>
                                          ),
                                        )}
                                        {folders.length > 0 && (
                                          <DropdownMenuSeparator />
                                        )}
                                        <DropdownMenuItem
                                          onSelect={() =>
                                            void moveArtifactToFolder(
                                              artifact,
                                              "",
                                            )
                                          }
                                        >
                                          <span className="flex w-4 items-center justify-center">
                                            {!artifact.folder_id && (
                                              <Check className="h-3.5 w-3.5" />
                                            )}
                                          </span>
                                          未归类
                                        </DropdownMenuItem>
                                      </DropdownMenuSubContent>
                                    </DropdownMenuSub>
                                    <DropdownMenuItem onSelect={enterBatchMode}>
                                      <ListChecks /> 批量操作
                                    </DropdownMenuItem>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem
                                      onSelect={() =>
                                        setDeleteTarget(artifact)
                                      }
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
                      ))}
                    {!collapsed &&
                      creatingFolder &&
                      creatingParentId === group.folderId &&
                      renderCreateFolderInput(group.depth + 1)}
                  </div>
                );
              })}
              {viewMode === "folder" &&
                creatingFolder &&
                creatingParentId === "" &&
                renderCreateFolderInput(0)}
            </div>
          )}
        </ScrollArea>
      </aside>

      {hasArtifacts && !isNarrow && (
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
            <div className="app-panel-divider absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-border transition-colors group-hover:bg-muted-foreground/40 group-active:bg-muted-foreground/60" />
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

      {/* 窄屏产物预览：全屏覆盖列表，关闭后回到列表 */}
      {hasArtifacts && isNarrow && activeId && narrowPreviewOpen && (
        <ArtifactPreviewPanel
          overlay
          artifacts={artifacts}
          activeId={activeId}
          onActiveChange={setActiveId}
          onClose={() => {
            setNarrowPreviewOpen(false);
            setActiveId(null);
          }}
          initialTabIds={tabIds}
          onTabIdsChange={setTabs}
        />
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="删除这份产物？"
        description={
          deleteTarget
            ? `「${deleteTarget.title}」删除后无法恢复。`
            : undefined
        }
        confirmText="删除"
        onConfirm={handleDelete}
      />

      <ConfirmDialog
        open={Boolean(folderDeleteTarget)}
        onOpenChange={(open) => {
          if (!open) setFolderDeleteTarget(null);
        }}
        title={
          folderDeleteTarget
            ? `删除文件夹「${folderDeleteTarget.name}」？`
            : "删除文件夹？"
        }
        description="文件夹及其子文件夹内的产物不会被删除，会移到「未归类」。"
        confirmText="删除"
        onConfirm={handleFolderDelete}
      />

      <ConfirmDialog
        open={batchDeleteOpen}
        onOpenChange={(open) => {
          if (!open) setBatchDeleteOpen(false);
        }}
        title={`删除选中的 ${selectedIds.size} 份产物？`}
        description="删除后无法恢复。"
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
