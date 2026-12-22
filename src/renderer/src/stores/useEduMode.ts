import { create } from 'zustand'

export type EduMode = 'family' | 'personal' | 'apple'

const STORAGE_KEY = 'edu.mode'

function readSavedMode(): EduMode | null {
  const saved = localStorage.getItem(STORAGE_KEY)
  return saved === 'family' || saved === 'personal' || saved === 'apple' ? saved : null
}

function applyModeToDocument(mode: EduMode): void {
  document.documentElement.dataset.eduMode = mode
}

const savedMode = readSavedMode()
if (savedMode) applyModeToDocument(savedMode)

interface EduModeState {
  // 皮肤风格：家庭教育 / 个人教育 / Apple 风格；只影响界面风格与文案，不影响教学内容
  mode: EduMode
  // 是否已经选过皮肤；未选过时首次进入展示风格选择页
  chosen: boolean
  setMode: (mode: EduMode) => void
}

export const useEduMode = create<EduModeState>((set) => ({
  mode: savedMode ?? 'family',
  chosen: savedMode !== null,
  setMode: (mode) => {
    localStorage.setItem(STORAGE_KEY, mode)
    applyModeToDocument(mode)
    set({ mode, chosen: true })
  },
}))
