// 时间格式化：列表与消息共用，避免各页面各写一份

function pad(n: number): string {
  return String(n).padStart(2, '0')
}

// 完整日期时间：YYYY-MM-DD HH:mm
export function formatDateTime(timestamp: number): string {
  const date = new Date(timestamp)
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`
}

// 仅时分：HH:mm
export function formatClock(timestamp: number): string {
  const date = new Date(timestamp)
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`
}

// 月日时分：MM-DD HH:mm
export function formatMonthDayTime(timestamp: number): string {
  const date = new Date(timestamp)
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(
    date.getMinutes()
  )}`
}
