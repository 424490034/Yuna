// 一周的起止时间（本地时间，周一 00:00 到下周一 00:00，含起不含止）
export interface TeamWeekRange {
  from: number
  to: number
}

// 取 now 所在的自然周：周一为一周之始，周日算第 6 天
export function currentWeekRange(now: number): TeamWeekRange {
  // 当前本地时间
  const date = new Date(now)
  // 距本周一的天数偏移（周日为 6）
  const sinceMonday = (date.getDay() + 6) % 7
  // 本周一 00:00
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate() - sinceMonday)
  // 下周一 00:00
  const nextMonday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 7)
  return { from: monday.getTime(), to: nextMonday.getTime() }
}

// 周报下载文件名：team-weekly-2026-12-21.md（用周一日期）
export function weeklyReportFileName(from: number): string {
  // 周一对应的本地时间
  const date = new Date(from)
  // 两位月份
  const month = String(date.getMonth() + 1).padStart(2, '0')
  // 两位日期
  const day = String(date.getDate()).padStart(2, '0')
  return `team-weekly-${date.getFullYear()}-${month}-${day}.md`
}
