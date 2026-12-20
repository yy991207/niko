import type { TutorBridgeApi } from '@shared/schemas/ipc'

declare global {
  interface Window {
    tutorApi: TutorBridgeApi
  }
}

export {}
