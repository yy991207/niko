// 思考过程展开态的本地持久化：只记录用户显式点开/收起过的状态，未操作过一律默认收起
const OUTER_PREFIX = 'chat.trace.open.'
const ROW_PREFIX = 'chat.trace.row.'

function readBool(key: string): boolean | null {
  try {
    const raw = localStorage.getItem(key)
    if (raw === '1') return true
    if (raw === '0') return false
    return null
  } catch {
    return null
  }
}

function writeBool(key: string, value: boolean): void {
  try {
    localStorage.setItem(key, value ? '1' : '0')
  } catch {
    // localStorage 不可用时忽略，展开态退化为默认收起
  }
}

// 读取外层「正在思考/思考过程」面板的展开态；无记录或读取异常时返回 fallback（历史面板默认收起）
export function readTraceOpen(traceKey: string, fallback = false): boolean {
  return readBool(`${OUTER_PREFIX}${traceKey}`) ?? fallback
}

// 保存外层面板展开态
export function writeTraceOpen(traceKey: string, open: boolean): void {
  writeBool(`${OUTER_PREFIX}${traceKey}`, open)
}

// 读取某条内层折叠行（工具/子 agent/来源/错误）的展开态；无记录或读取异常时返回默认收起
export function readTraceRowOpen(traceKey: string, rowKey: string): boolean {
  return readBool(`${ROW_PREFIX}${traceKey}.${rowKey}`) === true
}

// 保存内层折叠行展开态
export function writeTraceRowOpen(traceKey: string, rowKey: string, open: boolean): void {
  writeBool(`${ROW_PREFIX}${traceKey}.${rowKey}`, open)
}
