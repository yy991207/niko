// 会话删除时需要提前中止的 AbortController 登记表：避免 IPC 删除会话后仍在进行的 AI 回复继续广播/落库
export interface AbortControllerRegistry {
  abort: (sessionId: string | null) => number
}

// 统一由 wsServer 注入注册/中止实现，避免 services/library 与 wsServer 循环依赖
let registry: AbortControllerRegistry | null = null

export function setSessionAbortRegistry(next: AbortControllerRegistry | null): void {
  registry = next
}

// 删除会话前调用：中止对应会话的运行中请求，返回命中数量
export function abortSessionControllers(sessionId: string): number {
  return registry?.abort(sessionId) ?? 0
}
