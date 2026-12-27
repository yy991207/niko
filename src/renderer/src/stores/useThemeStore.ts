import { create } from 'zustand'

export type ThemeMode = 'light' | 'dark'

const STORAGE_KEY = 'app.theme'

// 把主题写到根元素：CSS 变量按 data-theme 切换，同时兼容 Tailwind 的 dark: 变体
function applyTheme(theme: ThemeMode): void {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  root.dataset.theme = theme
  root.classList.toggle('dark', theme === 'dark')
}

function readInitialTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (saved === 'dark' || saved === 'light') return saved
  } catch {
    // 读取失败按默认浅色处理
  }
  return 'light'
}

const initialTheme = readInitialTheme()
applyTheme(initialTheme)

interface ThemeState {
  theme: ThemeMode
  setTheme: (theme: ThemeMode) => void
}

// 全局主题：黑色 / 白色，持久化到 localStorage，切换后整页立即生效
export const useThemeStore = create<ThemeState>((set) => ({
  theme: initialTheme,
  setTheme: (theme) => {
    applyTheme(theme)
    try {
      localStorage.setItem(STORAGE_KEY, theme)
    } catch {
      // 忽略持久化失败
    }
    set({ theme })
  },
}))
