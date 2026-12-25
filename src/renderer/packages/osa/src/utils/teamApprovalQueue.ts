// 待审批聚合的纯展示逻辑（不依赖组件环境，可单测）
import type { Approval } from '../types'

// 待审批行的展示字段
export interface ApprovalQueueItem {
  // 审批卡编号（允许 / 拒绝时回传给服务端）
  id: number
  // 所属任务编号
  taskId: number
  // 标题文案：提问摘要或工具名
  title: string
  // 已等待时长的相对时间文案（空串表示时间未知）
  waitLabel: string
}

// 聚合入参
export interface ApprovalQueueInput {
  // 页面持有的全部审批卡（含已处理的）
  approvals: Record<number, Approval>
  // 只聚合与这个群相关的审批（卡片所在群或镜像到的群）
  chatId: number
  // 当前时间（ms），等待时长按它算；测试注入固定值
  now: number
}

// 计数入参（不需要时钟）
export interface ApprovalCountInput {
  // 页面持有的全部审批卡
  approvals: Record<number, Approval>
  // 只数与这个群相关的审批
  chatId: number
}

// 一张卡是否还等着处理：与现有审批卡组件同口径（status 为 pending）
export function isPendingApproval(a: Approval): boolean {
  return a.status === 'pending'
}

// 一张卡是否属于这个群：卡片所在群，或任务在讨论串里时镜像到的群
export function approvalInChat(a: Approval, chatId: number): boolean {
  return a.chat_id === chatId || a.origin_chat_id === chatId
}

// 审批等待时长文案：刚刚 / N 分钟 / N 小时 / N 天；时间非法给空串
export function formatApprovalWait(ts: number, now: number): string {
  if (!Number.isFinite(ts) || ts <= 0) return ''
  const diff = now - ts * 1000
  const minute = 60_000
  const hour = 3_600_000
  const day = 86_400_000
  if (diff < minute) return '刚刚'
  if (diff < hour) return `${Math.floor(diff / minute)} 分钟`
  if (diff < day) return `${Math.floor(diff / hour)} 小时`
  return `${Math.floor(diff / day)} 天`
}

// 单条审批的标题文案：提问卡给问题摘要，请你接手 / 说不准做没做成给固定文案，其余给工具名
export function approvalTitle(a: Approval): string {
  // 提问卡：问题摘要优先，空的问题退回工具名
  if (a.kind === 'question') {
    const q = (a.question ?? '').trim()
    if (q) return q
  }
  // 请你接手电脑的卡片
  if (a.kind === 'help') return '请你接手电脑'
  // 说不准做没成的那一步
  if (a.doubt) return '有一步说不准做没做成'
  // 其余按工具名展示
  return a.tool || '待确认操作'
}

// 由审批聚合推导待审批队列：等最久的排前面
export function approvalQueue(input: ApprovalQueueInput): ApprovalQueueItem[] {
  return Object.values(input.approvals)
    .filter((a) => isPendingApproval(a) && approvalInChat(a, input.chatId))
    .sort((a, b) => a.ts - b.ts)
    .map((a) => ({
      id: a.id,
      taskId: a.task_id,
      title: approvalTitle(a),
      waitLabel: formatApprovalWait(a.ts, input.now),
    }))
}

// 本群待审批数量：与队列同口径，胶囊告警段计数用
export function pendingApprovalCount(input: ApprovalCountInput): number {
  return Object.values(input.approvals).filter((a) => isPendingApproval(a) && approvalInChat(a, input.chatId)).length
}
