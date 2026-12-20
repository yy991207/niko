import { create } from 'zustand'
import type { AppSettingsDTO, SaveSettingsInput } from '@shared/schemas/settings.schema'

interface SettingsState {
  settings: AppSettingsDTO | null
  loadSettings: () => Promise<void>
  saveSettings: (input: SaveSettingsInput) => Promise<void>
}

export const useSettingsStore = create<SettingsState>((set) => ({
  settings: null,
  loadSettings: async () => {
    const settings = await window.tutorApi.getSettings()
    set({ settings })
  },
  saveSettings: async (input) => {
    await window.tutorApi.saveSettings(input)
    const settings = await window.tutorApi.getSettings()
    set({ settings })
  },
}))
