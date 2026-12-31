import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

// 是否 macOS：主进程仅在 macOS 开启窗口 vibrancy，渲染层据此改用半透明侧栏底色
export const isMacPlatform =
  typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform)

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs))
}
