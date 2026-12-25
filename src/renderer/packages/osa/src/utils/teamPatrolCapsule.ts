// 巡检胶囊的展示逻辑（不依赖组件环境，可单测）
import type { TeamPatrolState } from '../types'

// 胶囊文案与悬浮明细的入参
export interface PatrolCapsuleInput {
  // 巡检最新状态（可能还没有任何巡检跑过）
  patrol: TeamPatrolState | undefined
  // 群聊是否开启团队协作
  teamEnabled: boolean
  // 本群待审批数量（pending 审批卡）：大于 0 时并入告警段计数
  pendingCount?: number
  // 当前时间（相对时间计算用；默认取真实时钟，测试注入固定值）
  now?: number
}

// 胶囊渲染所需的派生信息
export interface PatrolCapsuleView {
  // 是否显示胶囊（开启团队且有巡检结果才出现）
  visible: boolean
  // 正常（无告警）还是有待关注项
  hasAlerts: boolean
  // 告警或待审批任一存在（胶囊本体 warn 色判断）
  hasAttention: boolean
  // 胶囊主文案：任务状态计数（待认领 n · 进行中 m · 已完成 k）
  statusLabel: string
  // 胶囊告警文案：巡检正常 / N 项待关注（无告警时弱化展示）
  alertLabel: string
  // 悬浮明细行：告警列表（空列表则只显示「一切正常」一行）
  detailLines: string[]
  // 悬浮明细里的任务行文案（「task-1 [进行中] 标题 → member-1」），counts 缺省时为空
  taskLines: string[]
  // 悬浮明细里的检查时间文案（空串表示未知）
  checkedLabel: string
  // 本群待审批数量（原样回传，悬浮层标题用）
  pendingCount: number
}

// 状态原文转中文标签
function statusLabel(status: string): string {
  if (status === 'in_progress') return '进行中'
  if (status === 'completed') return '已完成'
  return '待认领'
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
    return { visible: false, hasAlerts: false, hasAttention: false, statusLabel: '', alertLabel: '', detailLines: [], taskLines: [], checkedLabel: '', pendingCount: 0 }
  }
  const alerts = input.patrol.alerts ?? []
  const hasAlerts = alerts.length > 0
  // 待审批计数：旧调用方不传按 0 算（向后兼容）
  const pendingCount = input.pendingCount ?? 0
  // 告警或待审批任一存在：胶囊本体换 warn 色
  const hasAttention = hasAlerts || pendingCount > 0
  // 任务三态计数文案：巡检帧未携带时（旧版服务）退化为空串不显示
  const counts = input.patrol.counts
  const countsText = counts
    ? `待认领 ${counts.pending} · 进行中 ${counts.inProgress} · 已完成 ${counts.completed}`
    : ''
  // 相对时间在悬浮层里展示，胶囊本体保持极短
  const checkedLabel = formatPatrolCheckedAt(input.patrol.checkedAt, input.now ?? Date.now())
  // 任务行：给悬浮明细的任务段
  const taskLines = (input.patrol.tasks ?? []).map((t) => {
    const owner = t.owner ? ` → ${t.owner}` : ''
    return `${t.id} [${statusLabel(t.status)}] ${t.title}${owner}`
  })
  return {
    visible: true,
    hasAlerts,
    hasAttention,
    statusLabel: countsText,
    // 告警段文案：巡检告警与待审批并成一段，保持两段式紧凑
    alertLabel: hasAlerts && pendingCount > 0
      ? `巡检 · ${alerts.length} 项待关注 · ${pendingCount} 个待审批`
      : hasAlerts ? `巡检 · ${alerts.length} 项待关注`
      : pendingCount > 0 ? `巡检 · ${pendingCount} 个待审批` : '巡检正常',
    detailLines: hasAlerts ? alerts : ['任务板一切正常'],
    taskLines,
    checkedLabel,
    pendingCount,
  }
}
