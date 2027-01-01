import { create } from 'zustand'

// 输入框草稿：按会话（或 '__new__'）隔离保存未发送的文字与附件
// 放在全局 store 而不是页面组件内：切到资料库、设置等整页后输入框卸载重建，草稿仍能恢复；
// 文字同时持久化到 localStorage（重启保留），附件 File 对象不可序列化，只保留在运行内存内（跨页面切换不丢）

export interface ComposerDraft {
  text: string
  files: File[]
}

const STORAGE_KEY = 'composer.drafts.v1'

// 读取上次持久化的文字草稿（只存文字，读取失败时忽略）
function loadTextDrafts(): Record<string, ComposerDraft> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return {}
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return {}
    const drafts: Record<string, ComposerDraft> = {}
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === 'string' && value) drafts[key] = { text: value, files: [] }
    }
    return drafts
  } catch {
    return {}
  }
}

// 把文字草稿写回 localStorage（只存非空文字，控制体积）
function persistTextDrafts(drafts: Record<string, ComposerDraft>): void {
  try {
    const texts: Record<string, string> = {}
    for (const [key, draft] of Object.entries(drafts)) {
      if (draft.text) texts[key] = draft.text
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(texts))
  } catch {
    // localStorage 不可用时忽略
  }
}

interface ComposerDraftState {
  drafts: Record<string, ComposerDraft>
  setDraftText: (key: string, text: string) => void
  setDraftFiles: (key: string, files: File[]) => void
  clearDraft: (key: string) => void
}

export const useComposerDraftStore = create<ComposerDraftState>((set) => ({
  drafts: loadTextDrafts(),
  setDraftText: (key, text) =>
    set((prev) => {
      const current = prev.drafts[key] ?? { text: '', files: [] }
      if (current.text === text) return prev
      const drafts = { ...prev.drafts, [key]: { ...current, text } }
      persistTextDrafts(drafts)
      return { drafts }
    }),
  setDraftFiles: (key, files) =>
    set((prev) => {
      const current = prev.drafts[key] ?? { text: '', files: [] }
      if (current.files === files) return prev
      return { drafts: { ...prev.drafts, [key]: { ...current, files } } }
    }),
  clearDraft: (key) =>
    set((prev) => {
      if (!prev.drafts[key]) return prev
      const drafts = { ...prev.drafts, [key]: { text: '', files: [] } }
      persistTextDrafts(drafts)
      return { drafts }
    }),
}))
