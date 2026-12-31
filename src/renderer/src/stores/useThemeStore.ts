import { create } from "zustand";

export type ThemeMode = "light" | "dark" | "beige";

const STORAGE_KEY = "app.theme";
const BOLD_STORAGE_KEY = "app.boldText";
const DOCK_STORAGE_KEY = "app.dockEffect";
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
export const MAX_RECOMMENDED_QUESTION_LENGTH = 10;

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
  // 底色始终取当前肤色的背景色，只调透明度：0 接近实色（0.75），100 时保留一层薄底色。
  // 下限不能压到接近全透：深色主题全透会露出浅色桌面和白色系统材质，文字看不清
  const alpha = 0.75 - 0.6 * ratio;
  const minAlpha = root.dataset.theme === "dark" ? 0.3 : 0.15;
  root.style.setProperty(
    "--sidebar-alpha",
    Math.max(minAlpha, alpha).toFixed(3),
  );
  // 最大模糊半径 80px（原来 40px），滑块拉满时模糊与通透差异更明显
  root.style.setProperty("--sidebar-blur", `${Math.round(ratio * 80)}px`);
}

function readInitialGlass(): number {
  try {
    const saved = Number(localStorage.getItem(GLASS_STORAGE_KEY));
    if (Number.isFinite(saved) && saved >= 0 && saved <= 100) return saved;
  } catch {
    // 读取失败按默认强度处理
  }
  return GLASS_DEFAULT;
}

// 侧栏磨砂风格开关：默认开启，仅 macOS 生效；关闭后侧栏改用实色底
function readInitialGlassEnabled(): boolean {
  try {
    return localStorage.getItem(GLASS_ENABLED_STORAGE_KEY) !== "0";
  } catch {
    // 读取失败按默认开启处理
    return true;
  }
}

function readInitialRecommendedQuestions(): string[] {
  try {
    const raw = localStorage.getItem(RECOMMENDED_QUESTIONS_KEY);
    if (!raw) return DEFAULT_RECOMMENDED_QUESTIONS;
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_RECOMMENDED_QUESTIONS;
    const list = parsed
      .filter((item): item is string => typeof item === "string")
      .slice(0, MAX_RECOMMENDED_QUESTIONS)
      .map((item) => item.slice(0, MAX_RECOMMENDED_QUESTION_LENGTH));
    return list;
  } catch {
    return DEFAULT_RECOMMENDED_QUESTIONS;
  }
}

// 资料库外观开关：默认开启，仅显式关闭过才为 false
function readInitialShowFolderCount(): boolean {
  try {
    return localStorage.getItem(SHOW_FOLDER_COUNT_KEY) !== "0";
  } catch {
    // 读取失败按默认开启处理
    return true;
  }
}

function readInitialShowFileDate(): boolean {
  try {
    return localStorage.getItem(SHOW_FILE_DATE_KEY) !== "0";
  } catch {
    // 读取失败按默认开启处理
    return true;
  }
}

function readInitialTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === "dark" || saved === "light" || saved === "beige")
      return saved;
  } catch {
    // 读取失败按默认浅色处理
  }
  return "light";
}

function readInitialBold(): boolean {
  try {
    return localStorage.getItem(BOLD_STORAGE_KEY) === "1";
  } catch {
    // 读取失败按默认不加粗处理
    return false;
  }
}

function readInitialDockEffect(): boolean {
  try {
    // 默认关闭：仅当用户显式开启过才生效
    return localStorage.getItem(DOCK_STORAGE_KEY) === "1";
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

// 全局外观：肤色、字体加粗、侧栏毛玻璃强度、Dock 悬停放大开关，持久化到 localStorage，切换后整页立即生效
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
    set({ bold });
  },
  sidebarGlassEnabled: initialGlassEnabled,
  setSidebarGlassEnabled: (enabled) => {
    try {
      localStorage.setItem(GLASS_ENABLED_STORAGE_KEY, enabled ? "1" : "0");
    } catch {
      // 忽略持久化失败
    }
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
    set({ sidebarGlass });
  },
  showFolderCount: initialShowFolderCount,
  setShowFolderCount: (visible) => {
    try {
      localStorage.setItem(SHOW_FOLDER_COUNT_KEY, visible ? "1" : "0");
    } catch {
      // 忽略持久化失败
    }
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
    set({ recommendedQuestions: next });
  },
  showFileDate: initialShowFileDate,
  setShowFileDate: (visible) => {
    try {
      localStorage.setItem(SHOW_FILE_DATE_KEY, visible ? "1" : "0");
    } catch {
      // 忽略持久化失败
    }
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
    set({ dockEffect });
  },
}));
