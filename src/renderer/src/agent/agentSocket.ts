import {
  AGENT_WS_DEFAULT_PORT,
  AgentClientMessage,
  AgentServerEvent,
} from '@shared/schemas/agent.schema'

// 页面与 Agent 服务之间的 WebSocket 客户端：负责请求/响应、事件订阅与断线重连

type EventListener = (
  payload: unknown,
  message: { type: string; session_id?: string | null }
) => void

interface PendingRequest {
  resolve: (value: unknown) => void
  reject: (err: Error) => void
}

class AgentSocket {
  // 当前已连上的唯一连接
  private ws: WebSocket | null = null
  // 正在建立中的连接：用于 setUrl 替换时主动作废/关闭，避免并发创建多条连接同时收事件
  private pendingSocket: WebSocket | null = null
  private connecting: Promise<void> | null = null
  private listeners = new Map<string, Set<EventListener>>()
  private pending = new Map<string, PendingRequest>()
  private seq = 0
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private configuring: Promise<void> | null = null
  private url = `ws://127.0.0.1:${AGENT_WS_DEFAULT_PORT}`
  // 未登录（未拿到访问令牌）时不建立连接，避免无效重连
  private enabled = false

  configure(url: string): void {
    if (url) this.url = url
  }

  // 登录/退出后切换连接地址（带访问令牌）：断开旧连接并清掉待处理请求，监听方会按新地址重连
  setUrl(url: string): void {
    if (!url) return
    const token = (() => {
      try {
        return new URL(url).searchParams.get('token') ?? ''
      } catch {
        return ''
      }
    })()
    const enabled = token.length > 0
    // 地址与启用状态都没变：幂等处理。App 登录态与 ensureConfigured 自愈补配可能同时用同一地址调用，
    // 若在这里重建连接，会把仍在连接中的旧 socket 遗弃在后端继续广播，同一页面收到多份重复事件
    if (this.url === url && this.enabled === enabled) {
      if (this.enabled && this.listeners.size > 0) {
        void this.ensureConnected().catch(() => this.scheduleReconnect())
      }
      return
    }
    this.url = url
    this.enabled = enabled
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
    // 已连上的与仍在连接中的 socket 都要关闭；先清空字段再 close，旧连接的回调会被识别为过期连接直接忽略
    const closing = [this.ws, this.pendingSocket]
    this.ws = null
    this.pendingSocket = null
    this.connecting = null
    for (const [, p] of this.pending) {
      p.reject(new Error('登录状态已变更，请重新操作'))
    }
    this.pending.clear()
    for (const ws of closing) {
      if (!ws) continue
      try {
        ws.close()
      } catch {
        // 关闭旧连接失败不影响后续重连
      }
    }
    if (this.enabled && this.listeners.size > 0) {
      void this.ensureConnected().catch(() => this.scheduleReconnect())
    }
  }

  // 未配置访问令牌时按主进程当前登录态补配一次：开发模式热更新可能重建本模块单例，
  // 而页面里的登录状态没变、不会重新 setUrl，补配后可自愈，避免误报「请先登录」
  private async ensureConfigured(): Promise<void> {
    if (this.enabled) return
    if (!this.configuring) {
      this.configuring = (async () => {
        try {
          const state = await window.tutorApi.getAuthState()
          if (!state.account) return
          this.setUrl(
            `${window.tutorApi.agentWsUrl}?token=${encodeURIComponent(state.ws_token ?? '')}`
          )
        } catch {
          // 获取登录态失败按未登录处理
        }
      })().finally(() => {
        this.configuring = null
      })
    }
    await this.configuring
  }

  private async ensureConnected(): Promise<void> {
    if (!this.enabled) await this.ensureConfigured()
    if (!this.enabled) {
      throw new Error('请先登录')
    }
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      return
    }
    if (this.connecting) return this.connecting
    this.connecting = new Promise((resolve, reject) => {
      let settled = false
      const ws = new WebSocket(this.url)
      this.pendingSocket = ws
      ws.onopen = () => {
        // 已被 setUrl 替换的过期连接：直接关闭，不接管为当前连接
        if (this.pendingSocket !== ws) {
          try {
            ws.close()
          } catch {
            // 忽略关闭失败
          }
          return
        }
        this.pendingSocket = null
        this.ws = ws
        this.connecting = null
        settled = true
        resolve()
      }
      ws.onerror = () => {
        if (!settled && this.pendingSocket === ws) {
          this.pendingSocket = null
          settled = true
          this.connecting = null
          reject(new Error('无法连接本地教学服务，请重启应用'))
        }
      }
      ws.onclose = () => {
        const wasPending = this.pendingSocket === ws
        const wasCurrent = this.ws === ws
        if (wasPending) this.pendingSocket = null
        if (wasCurrent) this.ws = null
        if (!settled) {
          settled = true
          this.connecting = null
          reject(new Error('与本地教学服务的连接已断开'))
        }
        // 过期连接（已被替换/作废）的关闭不影响当前连接，也不触发重连与请求失败
        if (!wasPending && !wasCurrent) return
        for (const [, p] of this.pending) {
          p.reject(new Error('与本地教学服务的连接已断开'))
        }
        this.pending.clear()
        this.scheduleReconnect()
      }
      ws.onmessage = (event) => {
        // 只处理当前连接的消息：过期的旧连接即使还收到推送也直接丢弃，避免同一事件被重复消费
        if (this.ws !== ws) return
        if (typeof event.data === 'string') this.handleMessage(event.data)
      }
    })
    return this.connecting
  }

  // 断线后自动重连（有订阅或请求失败时按 1.5 秒重试，不叠加）
  private scheduleReconnect(): void {
    if (!this.enabled) return
    if (this.reconnectTimer || this.listeners.size === 0) return
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null
      if (this.listeners.size === 0) return
      this.ensureConnected().catch(() => {
        this.scheduleReconnect()
      })
    }, 1500)
  }

  private handleMessage(data: string): void {
    let msg: {
      type?: string
      id?: string | null
      ok?: boolean
      result?: unknown
      error?: { code?: string; message?: string }
      session_id?: string | null
      payload?: unknown
    }
    try {
      msg = JSON.parse(data)
    } catch {
      return
    }
    if (msg.type === AgentServerEvent.response && typeof msg.id === 'string') {
      const pending = this.pending.get(msg.id)
      if (!pending) return
      this.pending.delete(msg.id)
      if (msg.ok) {
        pending.resolve(msg.result)
      } else {
        const err = new Error(msg.error?.message || '操作失败，请重试') as Error & {
          code?: string
        }
        err.code = msg.error?.code
        pending.reject(err)
      }
      return
    }
    if (!msg.type) return
    const set = this.listeners.get(msg.type)
    if (!set) return
    for (const cb of set) {
      cb(msg.payload, { type: msg.type, session_id: msg.session_id ?? null })
    }
  }

  // 发起请求并等待服务端 response（带 id 配对）
  async request<T>(type: string, payload?: unknown, sessionId?: string | null): Promise<T> {
    await this.ensureConnected()
    const ws = this.ws
    if (!ws) throw new Error('与本地教学服务的连接已断开')
    const id = `r-${++this.seq}`
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, {
        resolve: (value) => resolve(value as T),
        reject,
      })
      try {
        ws.send(JSON.stringify({ type, id, session_id: sessionId ?? null, payload }))
      } catch (err) {
        this.pending.delete(id)
        reject(err instanceof Error ? err : new Error('发送失败，请重试'))
      }
    })
  }

  // 单向通知（不等返回）
  notify(type: string, payload?: unknown, sessionId?: string | null): void {
    void this.ensureConnected()
      .then(() => {
        this.ws?.send(JSON.stringify({ type, session_id: sessionId ?? null, payload }))
      })
      .catch(() => {
        // 连接不可用时忽略，后续用户操作会重连
      })
  }

  // 打断当前会话进行中的模型生成（barge-in）
  interrupt(sessionId?: string | null): void {
    void this.ensureConnected()
      .then(() =>
        this.request(AgentClientMessage.interrupt, {}, sessionId ?? null).catch(() => undefined)
      )
      .catch(() => undefined)
  }

  on(type: string, cb: EventListener): () => void {
    let set = this.listeners.get(type)
    if (!set) {
      set = new Set()
      this.listeners.set(type, set)
    }
    set.add(cb)
    void this.ensureConnected().catch(() => {
      this.scheduleReconnect()
    })
    return () => {
      set?.delete(cb)
    }
  }
}

// 开发态 HMR 会重新求值本模块：复用同一实例，避免出现第二个连接与监听丢失
const hotData = import.meta.hot?.data as { agentSocket?: AgentSocket } | undefined
export const agentSocket: AgentSocket = hotData?.agentSocket ?? new AgentSocket()
if (import.meta.hot) import.meta.hot.data.agentSocket = agentSocket
