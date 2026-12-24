// 巡检胶囊的展示逻辑（不依赖组件环境，可单测）
import type { TeamPatrolState } from '../types'

// 胶囊文案与悬浮明细的入参
export interface PatrolCapsuleInput {
  // 巡检最新状态（可能还没有任何巡检跑过）
  patrol: TeamPatrolState | undefined
  // 群聊是否开启团队协作
  teamEnabled: boolean
  // 当前时间（相对时间计算用；默认取真实时钟，测试注入固定值）
  now?: number
}

// 胶囊渲染所需的派生信息
export interface PatrolCapsuleView {
  // 是否显示胶囊（开启团队且有巡检结果才出现）
  visible: boolean
  // 正常（无告警）还是有待关注项
  hasAlerts: boolean
  // 胶囊主文案：巡检正常 / N 项待关注
  label: string
  // 悬浮明细行（空列表则只显示「一切正常」一行）
  detailLines: string[]
  // 悬浮明细里的检查时间文案（空串表示未知）
  checkedLabel: string
}

// 相对时间文案：刚刚 / N 分钟前 / N 小时前 / N 天前，更早给完整时间
export function formatPatrolCheckedAt(checkedAt: number, now: number): string {
  if (!Number.isFinite(checkedAt) || checkedAt <= 0) return ''
  const diff = now - checkedAt
  if (diff < 0) return new Date(checkedAt).toLocaleString()
  const minute = 60_000
  const hour = 3_600_000
  const day = 86_400_000
  if (diff < minute) return '刚刚'
  if (diff < hour) return `${Math.floor(diff / minute)} 分钟前`
  if (diff < day) return `${Math.floor(diff / hour)} 小时前`
  if (diff < 7 * day) return `${Math.floor(diff / day)} 天前`
  return new Date(checkedAt).toLocaleString()
}

// 由巡检状态推导胶囊视图
export function patrolCapsuleView(input: PatrolCapsuleInput): PatrolCapsuleView {
  // 团队未开启时不显示；没有任何巡检结果时也不显示（避免空胶囊占位）
  if (!input.teamEnabled || !input.patrol) {
    return { visible: false, hasAlerts: false, label: '', detailLines: [], checkedLabel: '' }
  }
  const alerts = input.patrol.alerts ?? []
  const hasAlerts = alerts.length > 0
  // 相对时间在悬浮层里展示，胶囊本体保持极短
  const checkedLabel = formatPatrolCheckedAt(input.patrol.checkedAt, input.now ?? Date.now())
  return {
    visible: true,
    hasAlerts,
    label: hasAlerts ? `巡检 · ${alerts.length} 项待关注` : '巡检正常',
    detailLines: hasAlerts ? alerts : ['任务板一切正常'],
    checkedLabel,
  }
}
