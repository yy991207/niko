// 独立会话窗口参数：主进程打开会话窗口时通过 URL query 传入 window=session 与 session=<id>
// 主窗口不带这些参数，仍按原有 localStorage 逻辑恢复上次会话
const params = new URLSearchParams(window.location.search)

// 当前窗口是否为独立会话窗口（隐藏侧栏，只显示单个会话页）
export const isSessionWindow = params.get('window') === 'session'

// 独立会话窗口固定展示的会话 id（主窗口为 null）
export const initialSessionId = isSessionWindow ? params.get('session') : null
