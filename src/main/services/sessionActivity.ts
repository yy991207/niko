// 会话进行中状态跟踪：页面刷新后通过 session:state 恢复「生成中 / 回复生成中」等状态

// 正在生成课程的会话（sessionId -> artifactId）
const generating = new Map<string, string>()
// 进行中的交互问答请求数量（按会话）
const pendingInteractions = new Map<string, number>()
// 进行中的普通对话/摸底请求数量（按会话）
const pendingConversations = new Map<string, number>()

export function markGenerating(sessionId: string, artifactId: string): void {
  generating.set(sessionId, artifactId)
}

export function clearGenerating(sessionId: string): void {
  generating.delete(sessionId)
}

export function isGenerating(sessionId: string): boolean {
  return generating.has(sessionId)
}

function inc(map: Map<string, number>, sessionId: string): void {
  map.set(sessionId, (map.get(sessionId) ?? 0) + 1)
}

function dec(map: Map<string, number>, sessionId: string): void {
  const next = (map.get(sessionId) ?? 0) - 1
  if (next > 0) map.set(sessionId, next)
  else map.delete(sessionId)
}

export function incPendingInteraction(sessionId: string): void {
  inc(pendingInteractions, sessionId)
}

export function decPendingInteraction(sessionId: string): void {
  dec(pendingInteractions, sessionId)
}

export function getPendingInteractions(sessionId: string): number {
  return pendingInteractions.get(sessionId) ?? 0
}

export function incPendingConversation(sessionId: string): void {
  inc(pendingConversations, sessionId)
}

export function decPendingConversation(sessionId: string): void {
  dec(pendingConversations, sessionId)
}

export function getPendingConversations(sessionId: string): number {
  return pendingConversations.get(sessionId) ?? 0
}
