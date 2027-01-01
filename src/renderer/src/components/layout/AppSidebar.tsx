import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactElement,
  type ReactNode,
} from "react";
import {
  ChevronsUpDown,
  Check,
  ChevronRight,
  CircleAlert,
  Clock3,
  Download,
  Ellipsis,
  ExternalLink,
  Folder,
  FolderOpen,
  GitBranch,
  Inbox,
  Loader2,
  ListChecks,
  LogOut,
  Library,
  PanelLeft,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Settings,
  Trash2,
  X,
} from "lucide-react";
import type {
  AccountDTO,
  LearningSessionDTO,
  WorkspaceDTO,
} from "@shared/schemas/ipc";
import { useLessonStore } from "../../stores/useLessonStore";
import { useThemeStore } from "../../stores/useThemeStore";
import { formatMonthDayTime } from "../../utils/time";
import {
  SIDEBAR_MAX_WIDTH,
  SIDEBAR_MIN_WIDTH,
  readSidebarWidth,
  saveSidebarWidth,
} from "@renderer/lib/sidebarWidth";
import { cn, isMacPlatform } from "@renderer/lib/utils";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { ScrollArea } from "../ui/scroll-area";
import { Checkbox } from "../ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover";
import ConfirmDialog from "../common/ConfirmDialog";
import EmptyState from "../common/EmptyState";

export type AppView = "study" | "library";

interface Props {
  view: AppView;
  onNavigate: (v: AppView) => void;
  onOpenSettings: () => void;
  account: AccountDTO;
  onLogout: () => void | Promise<void>;
  // 收起左侧栏
  onToggleSidebar: () => void;
  // 侧栏是否展开：收起时宽度过渡到 0，展开时回到保存的宽度
  open: boolean;
  // 窄屏抽屉模式：侧栏固定定位为浮层并渲染半透明遮罩
  overlayMode?: boolean;
  // 关闭窄屏抽屉（点遮罩、点收起按钮或完成导航时调用）
  onCloseOverlay?: () => void;
}

// 侧栏会话展示方式：按时间排序 / 按工作空间分组
type SidebarSessionView = "time" | "workspace";
const SIDEBAR_SESSION_VIEW_KEY = "app.sidebarSessionView";

function readSidebarSessionView(): SidebarSessionView {
  const saved = localStorage.getItem(SIDEBAR_SESSION_VIEW_KEY);
  return saved === "workspace" ? "workspace" : "time";
}

const NAV_ITEMS: { value: AppView; label: string; icon: ReactNode }[] = [
  {
    value: "library",
    label: "资料库",
    icon: <Library className="h-4 w-4 shrink-0" />,
  },
];

// 侧栏通用导航行样式：激活浅灰底加深字重，其余悬停浅灰；字号与对话正文一致（14px）
function navRowClass(active: boolean): string {
  return cn(
    "flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-sm transition-colors",
    active
      ? "bg-accent font-medium text-foreground shadow-sm"
      : "text-sidebar-foreground hover:bg-accent",
  );
}

// 会话标题：优先「学科 章节」，无学科时仅显示章节
function sessionTitle(session: LearningSessionDTO): string {
  return session.subject
    ? `${session.subject} ${session.chapter}`
    : session.chapter;
}

// 主侧栏：品牌导航 + 最近会话（含批量删除）+ 底部账户菜单
export default function AppSidebar({
  view,
  onNavigate,
  onOpenSettings,
  account,
  onLogout,
  onToggleSidebar,
  open,
  overlayMode = false,
  onCloseOverlay,
}: Props): ReactElement {
  const sessions = useLessonStore((s) => s.sessions);
  const sessionId = useLessonStore((s) => s.sessionId);
  const loadSessions = useLessonStore((s) => s.loadSessions);
  // 外观设置里的侧栏磨砂开关：关闭后侧栏用实色背景
  const glassEnabled = useThemeStore((s) => s.sidebarGlassEnabled);
  const pageRounded = useThemeStore((s) => s.pageRounded);
  const loadSession = useLessonStore((s) => s.loadSession);
  const deleteSession = useLessonStore((s) => s.deleteSession);
  const deleteSessions = useLessonStore((s) => s.deleteSessions);
  const renameSession = useLessonStore((s) => s.renameSession);
  const setSessionPinned = useLessonStore((s) => s.setSessionPinned);

  // 底部账户菜单：点击展开
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<LearningSessionDTO | null>(
    null,
  );
  const [batchMode, setBatchMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [batchDeleteOpen, setBatchDeleteOpen] = useState(false);
  // 正在导出会话记录的会话 id，导出中禁用该项避免重复点击
  const [exportingId, setExportingId] = useState<string | null>(null);
  // 当前展开更多操作菜单的会话 id：菜单打开时保持该项选中态（Radix modal 会屏蔽 hover，不能靠 hover 维持）
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
  // 会话列表视图与工作空间列表：分工作空间视图需要名称映射
  const [sessionView, setSessionView] = useState<SidebarSessionView>(
    readSidebarSessionView,
  );
  const [workspaces, setWorkspaces] = useState<WorkspaceDTO[]>([]);
  // 按工作空间分组视图里折叠的分组 key：折叠交互与资料库文件夹树一致
  const [collapsedWorkspaceGroups, setCollapsedWorkspaceGroups] = useState<
    Set<string>
  >(() => new Set());
  const toggleWorkspaceGroup = (key: string): void => {
    setCollapsedWorkspaceGroups((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };
  // 会话内联重命名：与资料库一致，在原条目位置显示输入框
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renamingTitle, setRenamingTitle] = useState("");
  const [renamingError, setRenamingError] = useState("");
  // 侧栏宽度：可左右拖动调整（200~420），持久化到 localStorage
  const [sidebarWidth, setSidebarWidth] = useState<number>(() =>
    readSidebarWidth(),
  );
  // 拖动调宽期间关闭宽度过渡动画，避免侧栏与拖拽边相对主内容滞后不同步
  const [resizing, setResizing] = useState(false);
  // 拖动时直接改 DOM 样式（rAF 节流），避免每个 mousemove 都触发整棵侧栏 React 重渲染
  const asideRef = useRef<HTMLElement | null>(null);
  const surfaceRef = useRef<HTMLDivElement | null>(null);
  const handleRef = useRef<HTMLDivElement | null>(null);
  // 窄屏抽屉浮层宽度：不超过侧栏设定宽度与窗口宽度的 82%，超宽时仍需保证能看到遮罩
  const [viewportWidth, setViewportWidth] = useState<number>(() => window.innerWidth);
  useEffect(() => {
    if (!overlayMode) return;
    const onResize = (): void => setViewportWidth(window.innerWidth);
    setViewportWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [overlayMode]);
  const overlayWidth = Math.min(sidebarWidth, Math.round(viewportWidth * 0.82));
  const contentWidth = overlayMode ? overlayWidth : sidebarWidth;

  const beginResize = (event: ReactMouseEvent): void => {
    event.preventDefault();
    setResizing(true);
    const startX = event.clientX;
    const startWidth = sidebarWidth;
    const handleOffset = pageRounded ? 9 : -3;
    let latestWidth = startWidth;
    let frame: number | null = null;
    // 一帧只应用一次宽度变化，减少拖动过程中的布局抖动
    const applyWidth = (): void => {
      frame = null;
      if (asideRef.current) asideRef.current.style.width = `${latestWidth}px`;
      if (surfaceRef.current) surfaceRef.current.style.width = `${latestWidth}px`;
      if (handleRef.current) handleRef.current.style.left = `${latestWidth + handleOffset}px`;
    };
    const onMove = (ev: MouseEvent): void => {
      latestWidth = Math.min(
        SIDEBAR_MAX_WIDTH,
        Math.max(SIDEBAR_MIN_WIDTH, startWidth + ev.clientX - startX),
      );
      if (frame === null) frame = window.requestAnimationFrame(applyWidth);
    };
    const onUp = (): void => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      document.body.style.userSelect = "";
      if (frame !== null) {
        window.cancelAnimationFrame(frame);
        frame = null;
      }
      applyWidth();
      setSidebarWidth(latestWidth);
      saveSidebarWidth(latestWidth);
      setResizing(false);
    };
    document.body.style.userSelect = "none";
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  // 加载工作空间列表：用于「按工作空间分组」视图展示名称；失败不影响时间视图
  const loadWorkspaces = useCallback(async (): Promise<void> => {
    try {
      setWorkspaces(await window.tutorApi.listWorkspaces());
    } catch (err) {
      console.error("加载工作空间列表失败：", err);
    }
  }, []);

  useEffect(() => {
    void loadSessions();
    void loadWorkspaces();
  }, [loadSessions, loadWorkspaces]);

  // 会话列表刷新（新建会话、切换工作空间）后同步刷新工作空间，避免分组落到「其他工作空间」
  useEffect(() => {
    void loadWorkspaces();
  }, [sessions, loadWorkspaces]);

  useEffect(() => {
    const onWorkspacesUpdated = (): void => {
      void loadWorkspaces();
    };
    window.addEventListener("tutor:workspaces-updated", onWorkspacesUpdated);
    return () =>
      window.removeEventListener("tutor:workspaces-updated", onWorkspacesUpdated);
  }, [loadWorkspaces]);

  const switchSessionView = (next: SidebarSessionView): void => {
    setSessionView(next);
    localStorage.setItem(SIDEBAR_SESSION_VIEW_KEY, next);
  };

  const handleNewSession = (): void => {
    useLessonStore.getState().newSession();
    onNavigate("study");
  };

  // 在指定工作空间内新建会话：先重置为新会话，再把工作空间绑定为待创建会话的归属
  const handleNewSessionInWorkspace = (workspaceId: string): void => {
    const state = useLessonStore.getState();
    state.newSession();
    void state.selectWorkspace(workspaceId);
    onNavigate("study");
  };

  // 开始重命名会话：回填当前标题并清空错误
  const startRenameSession = (session: LearningSessionDTO): void => {
    setRenamingId(session.id);
    setRenamingTitle(session.chapter);
    setRenamingError("");
  };

  const cancelRenameSession = (): void => {
    setRenamingId(null);
    setRenamingTitle("");
    setRenamingError("");
  };

  // 提交会话重命名：空名称在原行内提示，失败时保留输入
  const submitRenameSession = async (sessionId: string): Promise<void> => {
    const title = renamingTitle.trim();
    if (!title) {
      setRenamingError("名称不能为空");
      return;
    }
    try {
      await renameSession(sessionId, title);
      cancelRenameSession();
    } catch (err) {
      setRenamingError(err instanceof Error ? err.message : "重命名失败");
    }
  };

  // 把会话开成独立窗口：窗口打开后若主窗口正显示该会话，则回到「新建对话」页，
  // 保证同一会话同一时间只在一个窗口显示
  const openSessionInStandaloneWindow = async (id: string): Promise<void> => {
    try {
      const result = await window.tutorApi.openSessionWindow(id);
      if (!result.success) return;
      const state = useLessonStore.getState();
      if (state.sessionId === id) state.newSession();
    } catch (err) {
      console.error("打开独立窗口失败：", err);
    }
  };

  // 点击侧栏会话：该会话已在独立窗口打开时只聚焦该窗口，主窗口不切换会话
  const handleOpenSession = async (id: string): Promise<void> => {
    try {
      const result = await window.tutorApi.focusSessionWindow(id);
      if (result.found) {
        // 抽屉里点击已在其它窗口打开的会话时也要收起抽屉
        onCloseOverlay?.();
        return;
      }
    } catch (err) {
      console.error("聚焦独立窗口失败：", err);
    }
    void loadSession(id);
    onNavigate("study");
  };

  const handleExportSession = async (
    session: LearningSessionDTO,
  ): Promise<void> => {
    setExportingId(session.id);
    try {
      const result = await window.tutorApi.exportSession(session.id);
      // 用户取消保存不提示；真正的失败把主进程返回的原因打印出来
      if (!result.success && result.message) {
        console.error("导出会话记录失败：", result.message);
      }
    } catch (err) {
      console.error("导出会话记录失败：", err);
    } finally {
      setExportingId(null);
    }
  };

  const enterBatchMode = (): void => {
    setSelectedIds(new Set());
    setBatchMode(true);
  };

  const exitBatchMode = (): void => {
    setBatchMode(false);
    setSelectedIds(new Set());
  };

  const toggleSelect = (id: string): void => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allSelected =
    sessions.length > 0 && sessions.every((item) => selectedIds.has(item.id));

  const toggleSelectAll = (): void => {
    setSelectedIds(
      allSelected ? new Set() : new Set(sessions.map((item) => item.id)),
    );
  };

  // 时间排序统一取最近活动倒序，但置顶会话始终排最前（置顶时间倒序）；分工作空间视图保留同样顺序
  const sortedSessions = [...sessions].sort((a, b) => {
    const pinRank = Number(b.pinned_at > 0) - Number(a.pinned_at > 0);
    if (pinRank !== 0) return pinRank;
    if (a.pinned_at !== b.pinned_at) return b.pinned_at - a.pinned_at;
    return b.updated_at - a.updated_at;
  });
  const workspaceGroups = (() => {
    const groups: {
      key: string;
      label: string;
      workspaceId: string | null;
      sessions: LearningSessionDTO[];
    }[] = [];
    for (const workspace of workspaces) {
      const items = sortedSessions.filter(
        (session) => session.workspace_id === workspace.id,
      );
      if (items.length > 0) {
        groups.push({
          key: `ws:${workspace.id}`,
          label: workspace.name,
          workspaceId: workspace.id,
          sessions: items,
        });
      }
    }
    const unassigned = sortedSessions.filter(
      (session) => !session.workspace_id,
    );
    if (unassigned.length > 0) {
      groups.push({
        key: "ws:none",
        label: "未分类",
        workspaceId: null,
        sessions: unassigned,
      });
    }
    // 工作空间已被删除但会话还留着工作空间 id 时兜底归到一起，避免会话消失
    const knownIds = new Set(workspaces.map((workspace) => workspace.id));
    const orphaned = sortedSessions.filter(
      (session) => session.workspace_id && !knownIds.has(session.workspace_id),
    );
    if (orphaned.length > 0) {
      groups.push({
        key: "ws:others",
        label: "其他工作空间",
        workspaceId: null,
        sessions: orphaned,
      });
    }
    return groups;
  })();

  // 单个会话条目：按时间排序与按工作空间分组两种视图共用同一套渲染
  const renderSession = (session: LearningSessionDTO): ReactElement => {
              // 仅学习视图下会话才显示选中态：切到资料库后不再同时高亮会话
              const active =
                view === "study" &&
                (batchMode
                  ? selectedIds.has(session.id)
                  : sessionId === session.id);
              const selected = selectedIds.has(session.id);
              // 未读小点：回复已处理结束且不是当前打开的会话（打开后即清未读）
              const unreadDot = session.unread_at > 0 && !active;
              // 该项的操作菜单展开时也视为选中，与当前会话同一种高亮
              const highlighted =
                view === "study" &&
                (active || menuOpenId === session.id);
              // 重命名中：原条目位置替换为内联输入框，回车提交、Esc 取消
              if (renamingId === session.id) {
                return (
                  <div key={session.id} className="space-y-0.5">
                    <div className="flex items-center gap-1 rounded-lg bg-accent px-2 py-1.5 shadow-sm">
                      <Input
                        aria-label="会话名称"
                        value={renamingTitle}
                        maxLength={60}
                        autoFocus
                        autoComplete="off"
                        onChange={(e) => {
                          setRenamingTitle(e.target.value);
                          if (renamingError) setRenamingError("");
                        }}
                        onFocus={(e) => e.currentTarget.select()}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            void submitRenameSession(session.id);
                          } else if (e.key === "Escape") {
                            e.preventDefault();
                            cancelRenameSession();
                          }
                        }}
                        className="h-7 min-w-0 flex-1 bg-transparent px-1.5 py-0 text-[13px] dark:bg-transparent"
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label="保存名称"
                        onClick={() => void submitRenameSession(session.id)}
                      >
                        <Check className="h-4 w-4" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label="取消重命名"
                        onClick={cancelRenameSession}
                      >
                        <X className="h-4 w-4" />
                      </Button>
                    </div>
                    {renamingError && (
                      <p className="pl-2 text-[11px] text-destructive">
                        {renamingError}
                      </p>
                    )}
                  </div>
                );
              }
              return (
                <div
                  key={session.id}
                  draggable={!batchMode}
                  onDragStart={
                    batchMode
                      ? undefined
                      : (event) => {
                          // 拖动会话项：写入文本数据满足浏览器拖拽协议，松手在窗外时开独立窗口
                          event.dataTransfer.setData("text/plain", session.id);
                          event.dataTransfer.effectAllowed = "copy";
                        }
                  }
                  onDragEnd={
                    batchMode
                      ? undefined
                      : (event) => {
                          // 松手位置落在窗口外（或系统未给出坐标的 0,0）时，把该会话开成独立窗口
                          const outside =
                            event.screenX < window.screenX ||
                            event.screenX > window.screenX + window.outerWidth ||
                            event.screenY < window.screenY ||
                            event.screenY > window.screenY + window.outerHeight ||
                            (event.screenX === 0 && event.screenY === 0);
                          if (outside) {
                            void openSessionInStandaloneWindow(session.id);
                          }
                        }
                  }
                  onClick={
                    batchMode ? () => toggleSelect(session.id) : undefined
                  }
                  className={cn(
                    "group relative flex items-center rounded-lg transition-colors",
                    highlighted
                      ? "bg-accent shadow-sm"
                      : "hover:bg-accent",
                  )}
                >
                  {batchMode && (
                    <span
                      className="pointer-events-none flex shrink-0 items-center pl-2.5"
                      aria-hidden
                    >
                      <Checkbox checked={selected} tabIndex={-1} />
                    </span>
                  )}
                  <button
                    type="button"
                    aria-pressed={batchMode ? selected : undefined}
                    onClick={
                      batchMode
                        ? undefined
                        : () => void handleOpenSession(session.id)
                    }
                    className={cn(
                      "flex min-w-0 flex-1 flex-col gap-0.5 rounded-lg py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-black/10",
                      // 右侧预留给悬停出现的更多操作按钮，避免标题省略号被三点按钮压住
                      batchMode ? "px-2.5" : "pl-2.5 pr-10",
                    )}
                  >
                    <span
                      className={cn(
                        "flex min-w-0 items-center gap-1 text-[13px] leading-5",
                        active
                          ? "font-medium text-foreground"
                          : "text-foreground",
                      )}
                    >
                      {session.pinned_at > 0 && (
                        <span
                          className="flex shrink-0 items-center text-muted-foreground"
                          title="已置顶"
                        >
                          <Pin className="h-3 w-3 fill-current" />
                        </span>
                      )}
                      {session.parent_session_id && (
                        <span
                          className="flex shrink-0 items-center text-muted-foreground"
                          title={
                            (() => {
                              const parent = sessions.find(
                                (item) => item.id === session.parent_session_id,
                              );
                              return parent
                                ? `分支自：${sessionTitle(parent)}`
                                : "分支会话";
                            })()
                          }
                        >
                          <GitBranch className="h-3 w-3" />
                        </span>
                      )}
                      <span className="truncate">{sessionTitle(session)}</span>
                    </span>
                    {/* 仅按时间视图展示会话时间；按工作空间分组视图只保留标题与分支标记 */}
                    {sessionView === "time" && (
                      <span className="truncate text-[11px] leading-4 text-muted-foreground">
                        {formatMonthDayTime(session.updated_at)}
                      </span>
                    )}
                  </button>
                  {!batchMode && (
                    <>
                      {/* 右侧状态位（未悬停时显示）：进行中转圈 > 未读小点 > 失败感叹号；悬停/聚焦时让位三点按钮 */}
                      {(session.replyState === "ing" ||
                        unreadDot ||
                        session.replyState === "error") && (
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute right-2 top-1/2 flex h-4 w-4 -translate-y-1/2 items-center justify-center text-muted-foreground transition-opacity group-hover:opacity-0 group-focus-within:opacity-0"
                        >
                          {session.replyState === "ing" ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : unreadDot ? (
                            <span className="h-2 w-2 rounded-full bg-blue-500" />
                          ) : (
                            <CircleAlert className="h-4 w-4" />
                          )}
                        </span>
                      )}
                      <DropdownMenu
                        onOpenChange={(open) =>
                          setMenuOpenId((current) => {
                            if (open) return session.id;
                            return current === session.id ? null : current;
                          })
                        }
                      >
                        <DropdownMenuTrigger asChild>
                          {/* 菜单打开时隐藏三点按钮，避免与状态图标重合 */}
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label="更多操作"
                            className="absolute right-1 top-1/2 h-6 w-6 -translate-y-1/2 border-0 opacity-0 transition-opacity hover:bg-transparent focus-visible:ring-0 group-hover:opacity-100 group-focus-within:opacity-100 data-[state=open]:opacity-0"
                          >
                            <Ellipsis />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent
                          align="end"
                          side="bottom"
                          onCloseAutoFocus={(event) => event.preventDefault()}
                        >
                          <DropdownMenuItem
                            onSelect={() =>
                              void setSessionPinned(
                                session.id,
                                session.pinned_at === 0,
                              )
                            }
                          >
                            {session.pinned_at > 0 ? (
                              <>
                                <PinOff /> 取消置顶
                              </>
                            ) : (
                              <>
                                <Pin /> 置顶
                              </>
                            )}
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onSelect={() => startRenameSession(session)}
                          >
                            <Pencil /> 重命名
                          </DropdownMenuItem>
                          <DropdownMenuItem onSelect={enterBatchMode}>
                            <ListChecks /> 批量操作
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            disabled={exportingId === session.id}
                            onSelect={() => void handleExportSession(session)}
                          >
                            <Download /> 导出会话记录
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onSelect={() =>
                              void openSessionInStandaloneWindow(session.id)
                            }
                          >
                            <ExternalLink /> 在新窗口打开
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            onSelect={() => setDeleteTarget(session)}
                            aria-label="删除会话"
                          >
                            <Trash2 />
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </>
                  )}
                </div>
              );

  };

  return (
    <>
      {/* 窄屏抽屉：遮罩盖住主内容区，点击关闭 */}
      {overlayMode && open && (
        <div
          className="fixed inset-0 z-30 bg-black/30"
          onClick={onCloseOverlay}
          aria-hidden="true"
        />
      )}
      {/* 展开/收起做宽度过渡动画：外层裁剪切边，内层固定宽度，避免动画过程中文字被挤压换行 */}
      <aside
        ref={asideRef}
        className={cn(
          "app-sidebar-panel h-full shrink-0 overflow-hidden",
          !resizing && "transition-[width] duration-200 ease-out",
          overlayMode
            ? "app-sidebar-overlay fixed inset-y-0 left-0 z-40"
            : "relative",
          overlayMode && open && "shadow-xl",
          overlayMode && !open && "pointer-events-none",
        )}
        style={{ width: open ? contentWidth : 0 }}
        aria-hidden={!open}
      >
        <div
          ref={surfaceRef}
          // macOS 窗口带 vibrancy：侧栏用 glass-sidebar（透明度与模糊半径由外观设置控制），让桌面壁纸透出来
          className={cn(
            "app-sidebar-surface relative flex h-full flex-col",
            isMacPlatform && glassEnabled
              ? "glass-sidebar"
              : "border-r border-sidebar-border bg-sidebar",
            !open && "pointer-events-none",
          )}
          style={{ width: contentWidth }}
        >
      {/* 顶部拖拽条：避开窗口左上角红黄绿控制按钮，同时提供拖动窗口的热区；右侧为收起侧栏按钮 */}
      <div className="flex h-12 shrink-0 items-center justify-end px-2 [-webkit-app-region:drag]">
        <Button
          variant="ghost"
          size="icon-sm"
          className="text-muted-foreground hover:text-foreground [-webkit-app-region:no-drag]"
          aria-label="收起左边栏"
          title="收起左边栏"
          onClick={overlayMode ? (onCloseOverlay ?? onToggleSidebar) : onToggleSidebar}
        >
          <PanelLeft />
        </Button>
      </div>
      {/* 导航区 */}
      <nav className="space-y-0.5 px-2">
        <button
          type="button"
          onClick={handleNewSession}
          className={navRowClass(false)}
        >
          <Plus className="h-4 w-4 shrink-0" />
          新建会话
        </button>
        {NAV_ITEMS.map((item) => (
          <button
            key={item.value}
            type="button"
            onClick={() => onNavigate(item.value)}
            aria-current={view === item.value ? "page" : undefined}
            className={navRowClass(view === item.value)}
          >
            {item.icon}
            {item.label}
          </button>
        ))}
      </nav>

      {/* 最近会话：普通状态显示「最近」标题，批量状态同一位置切换为批量操作控件 */}
      {batchMode ? (
        <div className="flex flex-wrap items-center gap-1 px-2.5 pb-1.5 pt-4">
          <span className="mr-auto truncate text-[11px] text-muted-foreground">
            已选 {selectedIds.size} 项
          </span>
          <Button variant="ghost" size="xs" onClick={toggleSelectAll}>
            {allSelected ? "取消全选" : "全选"}
          </Button>
          <Button
            variant="ghost"
            size="xs"
            className="px-2"
            disabled={selectedIds.size === 0}
            onClick={() => setBatchDeleteOpen(true)}
            aria-label="删除选中的会话"
            title="删除选中的会话"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
          <Button variant="ghost" size="xs" onClick={exitBatchMode}>
            取消
          </Button>
        </div>
      ) : (
        <div className="flex items-center px-3 pb-1.5 pt-4">
          <div
            role="tablist"
            aria-label="会话展示方式"
            className="inline-flex items-center gap-0.5 rounded-md bg-accent p-0.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={sessionView === "time"}
              aria-label="按时间排序"
              title="按时间排序"
              onClick={() => switchSessionView("time")}
              className={cn(
                "flex h-5 w-6 items-center justify-center rounded-[4px] transition-colors",
                sessionView === "time"
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Clock3 className="h-3 w-3" />
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={sessionView === "workspace"}
              aria-label="按工作空间分组"
              title="按工作空间分组"
              onClick={() => switchSessionView("workspace")}
              className={cn(
                "flex h-5 w-6 items-center justify-center rounded-[4px] transition-colors",
                sessionView === "workspace"
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Folder className="h-3 w-3" />
            </button>
          </div>
        </div>
      )}
      <ScrollArea className="min-h-0 flex-1" viewportClassName="px-2 pb-2">
        {sessions.length === 0 ? (
          <EmptyState compact title="还没有对话记录" />
        ) : (
          <div className="relative space-y-0.5">
            {sessionView === "time" ? (
              sortedSessions.map((session) => renderSession(session))
            ) : (
              workspaceGroups.map((group) => {
                const collapsed = collapsedWorkspaceGroups.has(group.key);
                // 收起显示闭合文件夹，展开显示打开文件夹；未分类/无工作空间分组仍用收件箱图标
                const GroupIcon = group.workspaceId
                  ? collapsed
                    ? Folder
                    : FolderOpen
                  : Inbox;
                return (
                  <div key={group.key} className="space-y-0.5 pt-1">
                    {/* 分组头：样式与展开/收起交互与资料库文件夹树一致，悬停时文件夹图标切换为箭头 */}
                    <div className="group/ws flex h-8 items-center gap-1 rounded-md px-1.5 text-[13px] font-semibold text-foreground/85 hover:bg-accent/60">
                      <button
                        type="button"
                        className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                        aria-expanded={!collapsed}
                        onClick={() => toggleWorkspaceGroup(group.key)}
                      >
                        <span className="relative flex h-[18px] w-[18px] shrink-0 items-center justify-center">
                          <ChevronRight
                            className={cn(
                              "h-3.5 w-3.5 text-muted-foreground transition-transform",
                              !collapsed && "rotate-90",
                              "opacity-0 group-hover/ws:opacity-100",
                            )}
                          />
                          <GroupIcon
                            className={cn(
                              "absolute h-[18px] w-[18px] text-foreground/75 transition-opacity",
                              "opacity-100 group-hover/ws:opacity-0",
                            )}
                          />
                        </span>
                        <span className="min-w-0 truncate">{group.label}</span>
                      </button>
                      {group.workspaceId && (
                        <button
                          type="button"
                          aria-label={`在 ${group.label} 中新建会话`}
                          title="在该工作空间新建会话"
                          onClick={() =>
                            handleNewSessionInWorkspace(group.workspaceId as string)
                          }
                          className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-muted-foreground opacity-0 transition-[opacity,background-color,color] group-hover/ws:opacity-100 focus-visible:opacity-100 hover:bg-accent hover:text-foreground"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                    {!collapsed && (
                      <div className="space-y-0.5" style={{ paddingLeft: 12 }}>
                        {group.sessions.map((session) => renderSession(session))}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}
      </ScrollArea>

      {/* 底部账户区：macOS 玻璃侧栏不画上分隔线，避免在透明底上多出一横 */}
      <div
        className={cn(
          "p-2",
          !isMacPlatform && "border-t border-sidebar-border",
        )}
      >
        <Popover open={accountMenuOpen} onOpenChange={setAccountMenuOpen}>
          <span className="block">
            <PopoverTrigger asChild>
              <button
                type="button"
                className={cn(
                  "flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left transition-colors focus:outline-none",
                  accountMenuOpen ? "bg-accent shadow-sm" : "hover:bg-accent",
                )}
              >
                <span className="min-w-0 flex-1 truncate text-[13px]">
                  {account.username}
                </span>
                <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              </button>
            </PopoverTrigger>
          </span>
          {/* 菜单宽度按最长菜单项自适应，不固定宽度避免右侧大片空白 */}
          <PopoverContent
            side="top"
            align="start"
            className="w-auto p-0"
          >
            <div className="p-1">
              <button
                type="button"
                onClick={() => {
                  setAccountMenuOpen(false);
                  onOpenSettings();
                }}
                className="flex w-full items-center gap-2.5 whitespace-nowrap rounded-lg px-2.5 py-2 text-[13px] transition-colors hover:bg-accent focus:outline-none"
              >
                <Settings className="h-4 w-4 shrink-0" />
                设置
              </button>
              <button
                type="button"
                onClick={() => {
                  setAccountMenuOpen(false);
                  void onLogout();
                }}
                className="flex w-full items-center gap-2.5 whitespace-nowrap rounded-lg px-2.5 py-2 text-[13px] transition-colors hover:bg-accent focus:outline-none"
              >
                <LogOut className="h-4 w-4 shrink-0" />
                退出登录
              </button>
            </div>
          </PopoverContent>
        </Popover>
      </div>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="删除这条对话记录？"
        description={
          deleteTarget
            ? `「${deleteTarget.chapter}」的对话记录将被删除，已生成的产物内容会保留。`
            : undefined
        }
        confirmText="删除"
        onConfirm={async () => {
          if (deleteTarget) await deleteSession(deleteTarget.id);
          setDeleteTarget(null);
        }}
      />

      <ConfirmDialog
        open={batchDeleteOpen}
        onOpenChange={(open) => {
          if (!open) setBatchDeleteOpen(false);
        }}
        title={`删除选中的 ${selectedIds.size} 条对话记录？`}
        description="这些会话的对话记录将被删除。"
        confirmText="删除"
        onConfirm={async () => {
          const ids = [...selectedIds];
          if (ids.length > 0) await deleteSessions(ids);
          setBatchDeleteOpen(false);
          exitBatchMode();
        }}
      />

      </div>
    </aside>
      {/* 右侧拖动条：固定在主内容区左边缘，拖动改变侧栏宽度；窄屏抽屉浮层不提供拖拽调宽 */}
      {!overlayMode && open && (
        <div
          ref={handleRef}
          role="separator"
          aria-orientation="vertical"
          aria-label="拖动调整左侧栏宽度"
          title="拖动调整左侧栏宽度"
          onMouseDown={beginResize}
          className={cn(
            "group fixed z-30 w-[6px] cursor-col-resize [-webkit-app-region:no-drag]",
            !resizing && "transition-[left] duration-200 ease-out",
          )}
          style={{
            left: sidebarWidth + (pageRounded ? 9 : -3),
            top: pageRounded ? 6 : 0,
            bottom: pageRounded ? 6 : 0,
          }}
        >
          <div className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-transparent transition-colors group-hover:bg-muted-foreground/40 group-active:bg-muted-foreground/60" />
        </div>
      )}
    </>
  );
}
