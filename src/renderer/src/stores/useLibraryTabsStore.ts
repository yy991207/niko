import { create } from 'zustand'

// 资料库产物页签：页面卸载（切到主对话再返回）后仍保留打开过的记录与当前激活项
interface LibraryTabsState {
  tabIds: string[]
  activeId: string | null
  setTabs: (ids: string[]) => void
  setActiveId: (id: string | null) => void
}

export const useLibraryTabsStore = create<LibraryTabsState>((set) => ({
  tabIds: [],
  activeId: null,
  setTabs: (ids) => set({ tabIds: ids }),
  setActiveId: (id) => set({ activeId: id }),
}))
