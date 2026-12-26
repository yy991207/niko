// TEMP-DEBUG: 临时把渲染进程关键日志回传到本机 8799 端口，排查实时思考过程不刷新
export function dbgTrace(label: string, data?: unknown): void {
  const text = data === undefined ? label : `${label} ${JSON.stringify(data)}`
  console.log('[trace-debug]', text)
  void fetch(`http://127.0.0.1:8799/${encodeURIComponent(text).slice(0, 1800)}`).catch(() => {})
}
