import { create } from "zustand";

export type ThemeMode = "light" | "dark" | "beige";

const STORAGE_KEY = "app.theme";
const BOLD_STORAGE_KEY = "app.boldText";

// 把主题写到根元素：CSS 变量按 data-theme 切换，同时兼容 Tailwind 的 dark: 变体
function applyTheme(theme: ThemeMode): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.classList.toggle("dark", theme === "dark");
}

// 字体加粗：根元素标记由 index.css 统一控制全局字重
function applyBold(bold: boolean): void {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.bold = bold ? "1" : "0";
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

const initialTheme = readInitialTheme();
applyTheme(initialTheme);
const initialBold = readInitialBold();
applyBold(initialBold);

interface ThemeState {
  theme: ThemeMode;
  setTheme: (theme: ThemeMode) => void;
  bold: boolean;
  setBold: (bold: boolean) => void;
}

// 全局外观：黑色 / 白色 / 米色三种肤色 + 字体加粗开关，持久化到 localStorage，切换后整页立即生效
export const useThemeStore = create<ThemeState>((set) => ({
  theme: initialTheme,
  setTheme: (theme) => {
    applyTheme(theme);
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
}));
