// Agent 服务向页面推送流式事件的最小发送接口，由 Agent WebSocket 连接适配实现
export interface AgentSender {
  // sessionId 用于在 WS 信封顶层标注事件所属会话
  send(channel: string, payload: unknown, sessionId?: string | null): void
  isDestroyed(): boolean
}
