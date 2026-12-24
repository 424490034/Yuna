import type { TeamTaskStatus } from '../types'

// 最近任务摘要：成员最近活跃的任务（编号/标题/状态/更新时间）
export interface TeamMemberRecentTask {
  id: string
  title: string
  status: TeamTaskStatus
  updatedAt: number
}

// 成员画像行：team.stats 返回的每成员「已完成 / 进行中 / 待认领」计数与最近任务
export interface TeamMemberStat {
  id: string
  name: string
  completed: number
  inProgress: number
  pending: number
  recent?: TeamMemberRecentTask[]
}

// 完成率：已完成 / 全部任务，四舍五入成整数百分比；没有任务时为 0
export function memberCompletionRate(row: TeamMemberStat): number {
  // 该成员名下任务总数
  const total = row.completed + row.inProgress + row.pending
  return total > 0 ? Math.round((row.completed / total) * 100) : 0
}
