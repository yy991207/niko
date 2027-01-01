import { create } from "zustand";

export type ThemeMode = "light" | "dark" | "beige";

const STORAGE_KEY = "app.theme";
const BOLD_STORAGE_KEY = "app.boldText";
const DOCK_STORAGE_KEY = "app.dockEffect";
const PAGE_ROUNDED_STORAGE_KEY = "app.pageRounded";
const GLASS_STORAGE_KEY = "app.sidebarGlass";
const GLASS_ENABLED_STORAGE_KEY = "app.sidebarGlassEnabled";
const SHOW_FOLDER_COUNT_KEY = "app.library.showFolderCount";
const SHOW_FILE_DATE_KEY = "app.library.showFileDate";
const RECOMMENDED_QUESTIONS_KEY = "app.home.recommendedQuestions";
// 新会话页推荐提问：默认三条，最多 5 条，可在设置「外观 -> 主页面」中编辑
const DEFAULT_RECOMMENDED_QUESTIONS = [
  "帮我梳理一下今天最该做的事",
  "给我讲一个有意思的知识点",
  "帮我润色一段正在写的文字",
];
export const MAX_RECOMMENDED_QUESTIONS = 5;
// 单条推荐提问最大长度
export const MAX_RECOMMENDED_QUESTION_LENGTH = 30;

// 侧栏毛玻璃强度默认值（0-100）：越高越透、背景越模糊
const GLASS_DEFAULT = 60;

// 把主题写到根元素：CSS 变量按 data-theme 切换，同时兼容 Tailwind 的 dark: 变体
function applyTheme(theme: ThemeMode): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.classList.toggle("dark", theme === "dark");
  // 同步主进程原生外观：macOS 毛玻璃材质跟随深/浅，否则深色主题会透出系统浅色白雾
  void window.tutorApi?.setNativeTheme(theme === "dark" ? "dark" : "light");
}

// 字体加粗：根元素标记由 index.css 统一控制全局字重
function applyBold(bold: boolean): void {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.bold = bold ? "1" : "0";
}

// 侧栏毛玻璃：强度换算成底色透明度与模糊半径，写到根元素 CSS 变量，改一个数值两侧栏同时生效
function applyGlass(glass: number): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const ratio = glass / 100;
  // 0（不透明）到 100（完全透明）：底色透明度随数值线性降低，范围 1 → 0；模糊度同步 0 → 80px
  const alpha = 1 - ratio;
  root.style.setProperty("--sidebar-alpha", alpha.toFixed(3));
  // 最大模糊半径 80px（原来 40px），滑块拉满时模糊与通透差异更明显
  root.style.setProperty("--sidebar-blur", `${Math.round(ratio * 80)}px`);
}

// 把 localStorage 原始值解析成状态：null（键被移除）或非法值回退默认值，供初始读取与跨窗口同步共用
function parseTheme(raw: string | null): ThemeMode {
  return raw === "dark" || raw === "light" || raw === "beige" ? raw : "light";
}

function parseBold(raw: string | null): boolean {
  return raw === "1";
}

// 默认关闭：仅当用户显式开启过才生效
function parseDockEffect(raw: string | null): boolean {
  return raw === "1";
}

// 页面圆角开关：同样默认关闭，仅显式开启过才生效
function parsePageRounded(raw: string | null): boolean {
  return raw === "1";
}

function parseGlass(raw: string | null): number {
  // 保持原有初始读取行为：缺省键按数值 0 处理，非法值才回退默认强度
  const saved = Number(raw);
  if (Number.isFinite(saved) && saved >= 0 && saved <= 100) return saved;
  return GLASS_DEFAULT;
}

// 默认开启，仅显式关闭过（写 "0"）才为 false
function parseEnabled(raw: string | null): boolean {
  return raw !== "0";
}

function parseRecommendedQuestions(raw: string | null): string[] {
  if (!raw) return DEFAULT_RECOMMENDED_QUESTIONS;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_RECOMMENDED_QUESTIONS;
    return parsed
      .filter((item): item is string => typeof item === "string")
      .slice(0, MAX_RECOMMENDED_QUESTIONS)
      .map((item) => item.slice(0, MAX_RECOMMENDED_QUESTION_LENGTH));
  } catch {
    return DEFAULT_RECOMMENDED_QUESTIONS;
  }
}

function readInitialGlass(): number {
  try {
    return parseGlass(localStorage.getItem(GLASS_STORAGE_KEY));
  } catch {
    // 读取失败按默认强度处理
    return GLASS_DEFAULT;
  }
}

// 侧栏磨砂风格开关：默认开启，仅 macOS 生效；关闭后侧栏改用实色底
function readInitialGlassEnabled(): boolean {
  try {
    return parseEnabled(localStorage.getItem(GLASS_ENABLED_STORAGE_KEY));
  } catch {
    // 读取失败按默认开启处理
    return true;
  }
}

function readInitialRecommendedQuestions(): string[] {
  try {
    return parseRecommendedQuestions(localStorage.getItem(RECOMMENDED_QUESTIONS_KEY));
  } catch {
    return DEFAULT_RECOMMENDED_QUESTIONS;
  }
}

// 资料库外观开关：默认开启，仅显式关闭过才为 false
function readInitialShowFolderCount(): boolean {
  try {
    return parseEnabled(localStorage.getItem(SHOW_FOLDER_COUNT_KEY));
  } catch {
    // 读取失败按默认开启处理
    return true;
  }
}

function readInitialShowFileDate(): boolean {
  try {
    return parseEnabled(localStorage.getItem(SHOW_FILE_DATE_KEY));
  } catch {
    // 读取失败按默认开启处理
    return true;
  }
}

function readInitialTheme(): ThemeMode {
  try {
    return parseTheme(localStorage.getItem(STORAGE_KEY));
  } catch {
    // 读取失败按默认浅色处理
    return "light";
  }
}

function readInitialBold(): boolean {
  try {
    return parseBold(localStorage.getItem(BOLD_STORAGE_KEY));
  } catch {
    // 读取失败按默认不加粗处理
    return false;
  }
}

function readInitialDockEffect(): boolean {
  try {
    return parseDockEffect(localStorage.getItem(DOCK_STORAGE_KEY));
  } catch {
    // 读取失败按默认关闭处理
    return false;
  }
}

function readInitialPageRounded(): boolean {
  try {
    return parsePageRounded(localStorage.getItem(PAGE_ROUNDED_STORAGE_KEY));
  } catch {
    // 读取失败按默认关闭处理
    return false;
  }
}

const initialTheme = readInitialTheme();
applyTheme(initialTheme);
const initialBold = readInitialBold();
applyBold(initialBold);
const initialDockEffect = readInitialDockEffect();
applyDock(initialDockEffect);
const initialPageRounded = readInitialPageRounded();
applyPageRounded(initialPageRounded);
const initialGlass = readInitialGlass();
applyGlass(initialGlass);
const initialGlassEnabled = readInitialGlassEnabled();
const initialShowFolderCount = readInitialShowFolderCount();
const initialShowFileDate = readInitialShowFileDate();
const initialRecommendedQuestions = readInitialRecommendedQuestions();

interface ThemeState {
  theme: ThemeMode;
  setTheme: (theme: ThemeMode) => void;
  bold: boolean;
  setBold: (bold: boolean) => void;
  // Dock 悬停放大动效开关：关闭后列表/页签只剩普通悬停底色
  dockEffect: boolean;
  setDockEffect: (dockEffect: boolean) => void;
  // 页面圆角开关：开启后侧栏、对话区/资料库、预览面板各自成为带间隙的圆角卡片
  pageRounded: boolean;
  setPageRounded: (pageRounded: boolean) => void;
  // 侧栏毛玻璃强度（0-100）：仅 macOS 生效，控制底色透明度与背景模糊半径
  sidebarGlass: number;
  setSidebarGlass: (sidebarGlass: number) => void;
  // 是否开启侧栏磨砂风格：关闭后侧栏使用实色背景
  sidebarGlassEnabled: boolean;
  setSidebarGlassEnabled: (enabled: boolean) => void;
  // 资料库列表：是否显示文件夹右侧的产物计数
  showFolderCount: boolean;
  setShowFolderCount: (visible: boolean) => void;
  // 资料库列表：是否显示产物标题下的格式与日期信息
  showFileDate: boolean;
  setShowFileDate: (visible: boolean) => void;
  // 新会话页推荐提问列表：持久化到 localStorage，最多 MAX_RECOMMENDED_QUESTIONS 条
  recommendedQuestions: string[];
  setRecommendedQuestions: (questions: string[]) => void;
}

// 悬停放大开关：同步写到根元素，动效在指针事件里读 DOM 标记即可拿到最新值
function applyDock(dockEffect: boolean): void {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.dock = dockEffect ? "1" : "0";
}

// 页面圆角：根元素标记由 index.css 的 :root[data-page-radius='1'] 统一接管圆角卡片样式
function applyPageRounded(pageRounded: boolean): void {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.pageRadius = pageRounded ? "1" : "0";
}

// 全局外观：肤色、字体加粗、侧栏毛玻璃强度、Dock 悬停放大开关、页面圆角，持久化到 localStorage，切换后整页立即生效
export const useThemeStore = create<ThemeState>((set, get) => ({
  theme: initialTheme,
  setTheme: (theme) => {
    applyTheme(theme);
    // 底色透明度下限分深浅主题，切肤色后要按新主题重算
    applyGlass(get().sidebarGlass);
    try {
      localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // 忽略持久化失败
    }
    broadcastAppearance(STORAGE_KEY, theme);
    set({ theme });
  },
  bold: initialBold,
  setBold: (bold) => {
    applyBold(bold);
    try {
      localStorage.setItem(BOLD_STORAGE_KEY, bold ? "1" : "0");
    } catch {
      // 忽略持久化失败
    }
    broadcastAppearance(BOLD_STORAGE_KEY, bold ? "1" : "0");
    set({ bold });
  },
  sidebarGlassEnabled: initialGlassEnabled,
  setSidebarGlassEnabled: (enabled) => {
    try {
      localStorage.setItem(GLASS_ENABLED_STORAGE_KEY, enabled ? "1" : "0");
    } catch {
      // 忽略持久化失败
    }
    broadcastAppearance(GLASS_ENABLED_STORAGE_KEY, enabled ? "1" : "0");
    set({ sidebarGlassEnabled: enabled });
  },
  sidebarGlass: initialGlass,
  setSidebarGlass: (sidebarGlass) => {
    applyGlass(sidebarGlass);
    try {
      localStorage.setItem(GLASS_STORAGE_KEY, String(sidebarGlass));
    } catch {
      // 忽略持久化失败
    }
    broadcastAppearance(GLASS_STORAGE_KEY, String(sidebarGlass));
    set({ sidebarGlass });
  },
  showFolderCount: initialShowFolderCount,
  setShowFolderCount: (visible) => {
    try {
      localStorage.setItem(SHOW_FOLDER_COUNT_KEY, visible ? "1" : "0");
    } catch {
      // 忽略持久化失败
    }
    broadcastAppearance(SHOW_FOLDER_COUNT_KEY, visible ? "1" : "0");
    set({ showFolderCount: visible });
  },
  recommendedQuestions: initialRecommendedQuestions,
  setRecommendedQuestions: (questions) => {
    const next = questions
      .slice(0, MAX_RECOMMENDED_QUESTIONS)
      .map((item) => item.slice(0, MAX_RECOMMENDED_QUESTION_LENGTH));
    try {
      localStorage.setItem(RECOMMENDED_QUESTIONS_KEY, JSON.stringify(next));
    } catch {
      // 忽略持久化失败
    }
    broadcastAppearance(RECOMMENDED_QUESTIONS_KEY, JSON.stringify(next));
    set({ recommendedQuestions: next });
  },
  showFileDate: initialShowFileDate,
  setShowFileDate: (visible) => {
    try {
      localStorage.setItem(SHOW_FILE_DATE_KEY, visible ? "1" : "0");
    } catch {
      // 忽略持久化失败
    }
    broadcastAppearance(SHOW_FILE_DATE_KEY, visible ? "1" : "0");
    set({ showFileDate: visible });
  },
  dockEffect: initialDockEffect,
  setDockEffect: (dockEffect) => {
    applyDock(dockEffect);
    try {
      localStorage.setItem(DOCK_STORAGE_KEY, dockEffect ? "1" : "0");
    } catch {
      // 忽略持久化失败
    }
    broadcastAppearance(DOCK_STORAGE_KEY, dockEffect ? "1" : "0");
    set({ dockEffect });
  },
  pageRounded: initialPageRounded,
  setPageRounded: (pageRounded) => {
    applyPageRounded(pageRounded);
    try {
      localStorage.setItem(PAGE_ROUNDED_STORAGE_KEY, pageRounded ? "1" : "0");
    } catch {
      // 忽略持久化失败
    }
    broadcastAppearance(PAGE_ROUNDED_STORAGE_KEY, pageRounded ? "1" : "0");
    set({ pageRounded });
  },
}));

// 独立会话窗口与主窗口共享同源 localStorage：其他窗口改动外观设置后同步到当前窗口。
// 写操作只更新本窗口状态与视觉效果，不再回写 localStorage，避免窗口之间循环触发。
let appearanceChannel: BroadcastChannel | null = null;

function broadcastAppearance(key: string, value: string): void {
  appearanceChannel?.postMessage({ key, value });
}

function applyExternalAppearance(key: string, raw: string | null): void {
  const state = useThemeStore.getState();
  switch (key) {
    case STORAGE_KEY: {
      const theme = parseTheme(raw);
      if (state.theme === theme) return;
      applyTheme(theme);
      // 深浅主题的毛玻璃透明度下限不同，切换肤色后按当前强度重算
      applyGlass(state.sidebarGlass);
      useThemeStore.setState({ theme });
      break;
    }
    case BOLD_STORAGE_KEY: {
      const bold = parseBold(raw);
      if (state.bold === bold) return;
      applyBold(bold);
      useThemeStore.setState({ bold });
      break;
    }
    case DOCK_STORAGE_KEY: {
      const dockEffect = parseDockEffect(raw);
      if (state.dockEffect === dockEffect) return;
      applyDock(dockEffect);
      useThemeStore.setState({ dockEffect });
      break;
    }
    case PAGE_ROUNDED_STORAGE_KEY: {
      const pageRounded = parsePageRounded(raw);
      if (state.pageRounded === pageRounded) return;
      applyPageRounded(pageRounded);
      useThemeStore.setState({ pageRounded });
      break;
    }
    case GLASS_STORAGE_KEY: {
      const sidebarGlass = parseGlass(raw);
      if (state.sidebarGlass === sidebarGlass) return;
      applyGlass(sidebarGlass);
      useThemeStore.setState({ sidebarGlass });
      break;
    }
    case GLASS_ENABLED_STORAGE_KEY: {
      const sidebarGlassEnabled = parseEnabled(raw);
      if (state.sidebarGlassEnabled === sidebarGlassEnabled) return;
      useThemeStore.setState({ sidebarGlassEnabled });
      break;
    }
    case SHOW_FOLDER_COUNT_KEY: {
      const showFolderCount = parseEnabled(raw);
      if (state.showFolderCount === showFolderCount) return;
      useThemeStore.setState({ showFolderCount });
      break;
    }
    case SHOW_FILE_DATE_KEY: {
      const showFileDate = parseEnabled(raw);
      if (state.showFileDate === showFileDate) return;
      useThemeStore.setState({ showFileDate });
      break;
    }
    case RECOMMENDED_QUESTIONS_KEY: {
      useThemeStore.setState({
        recommendedQuestions: parseRecommendedQuestions(raw),
      });
      break;
    }
  }
}

// 模块级单例 store，注册一次即可
function registerAppearanceSync(): void {
  if (typeof window === "undefined") return;
  window.addEventListener("storage", (event) => {
    if (!event.key) return;
    applyExternalAppearance(event.key, event.newValue);
  });
  // Electron 下 storage 事件偶有延迟或丢失，用同源 BroadcastChannel 再广播一份
  if (typeof BroadcastChannel !== "undefined") {
    try {
      const channel = new BroadcastChannel("app-appearance");
      appearanceChannel = channel;
      channel.addEventListener("message", (event: MessageEvent<unknown>) => {
        const data = event.data as { key?: unknown; value?: unknown } | null;
        if (!data || typeof data.key !== "string") return;
        applyExternalAppearance(
          data.key,
          typeof data.value === "string" ? data.value : null,
        );
      });
    } catch {
      // 当前环境不支持同源广播时仅依赖 storage 事件
    }
  }
}

registerAppearanceSync();
