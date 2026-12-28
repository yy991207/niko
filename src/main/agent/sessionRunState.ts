// 会话运行状态实时广播：由 wsServer 注入 broadcast，避免 services/sessionRunState 与 wsServer 循环依赖
import type { SessionRunState } from '../services/sessionRunState'
import { AgentServerEvent } from '@shared/schemas/agent.schema'

type Broadcaster = (sessionId: string, state: SessionRunState) => void

let broadcaster: Broadcaster | null = null

export function setSessionRunStateBroadcaster(next: Broadcaster | null): void {
  broadcaster = next
}

export function broadcastSessionRunState(sessionId: string, state: SessionRunState): void {
  broadcaster?.(sessionId, state)
}
