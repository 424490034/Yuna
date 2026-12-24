import { useCallback, useMemo, useState } from 'react'
import { approve, getState, optimisticApproval, useStore } from '../store'
import { notice } from './Dialog'
import { t } from '../i18n'
import { Icon } from '../icons'
import { patrolCapsuleView } from '../utils/teamPatrolCapsule'
import { approvalQueue, pendingApprovalCount } from '../utils/teamApprovalQueue'
import type { ApprovalQueueItem } from '../utils/teamApprovalQueue'
import type { Chat } from '../types'

// 巡检胶囊属性：当前群聊
interface TeamPatrolCapsuleProps {
  // 当前群聊（决定读哪一份巡检状态、是否显示）
  chat: Chat
}

// 待审批行属性：行数据与处理回调
interface ApprovalRowProps {
  // 行数据（卡编号、标题、任务号、等待时长）
  item: ApprovalQueueItem
  // 处理这张卡：ok 为 true 允许、false 拒绝
  onResolve: (id: number, ok: boolean) => void
}

// 悬浮层里的一条待审批：允许 / 拒绝小按钮，处理期间禁用防重复
function ApprovalRow({ item, onResolve }: ApprovalRowProps) {
  // 正在处理中的动作（ok / reject），空串表示空闲
  const [busy, setBusy] = useState<'' | 'ok' | 'reject'>('')

  // 点允许或拒绝：按钮防重复（busy 期间禁用），异步派发结果交给既有审批通道
  const act = (ok: boolean) => {
    if (busy) return
    setBusy(ok ? 'ok' : 'reject')
    onResolve(item.id, ok)
  }

  return (
    <li className="patrol-approval-row">
      <span className="patrol-approval-info">
        <span className="patrol-approval-title">{item.title}</span>
        <span className="patrol-approval-meta">#{item.taskId} · {item.waitLabel}</span>
      </span>
      <span className="patrol-approval-actions">
        <button
          type="button"
          className="patrol-approval-btn ok"
          disabled={busy !== ''}
          title={t('允许 #{id} 执行该操作', { id: item.id })}
          onClick={() => act(true)}
        >
          {t('允许')}
        </button>
        <button
          type="button"
          className="patrol-approval-btn reject"
          disabled={busy !== ''}
          title={t('拒绝 #{id}', { id: item.id })}
          onClick={() => act(false)}
        >
          {t('拒绝')}
        </button>
      </span>
    </li>
  )
}

// 群聊左上角的调度员巡检胶囊：任务三态计数 + 告警文案，悬浮/点击展开明细
export default function TeamPatrolCapsule({ chat }: TeamPatrolCapsuleProps) {
  // 该群最新巡检状态（WS team_patrol 帧更新）
  const patrol = useStore((s) => s.teamPatrol[chat.id])
  // 本群全部审批卡（WS approval 帧，含已处理态）
  const approvals = useStore((s) => s.approvals)
  // 明细浮层开关（悬浮由 CSS 控制，这里兜底点击切换，触屏也能用）
  const [open, setOpen] = useState(false)

  // 派生视图：是否显示、文案、明细行（告警段并入本群待审批计数）
  const view = useMemo(
    () => patrolCapsuleView({
      patrol,
      teamEnabled: Boolean(chat.team_enabled),
      pendingCount: pendingApprovalCount({ approvals, chatId: chat.id }),
    }),
    [patrol, approvals, chat.team_enabled, chat.id],
  )

  // 待审批队列：本群 pending 卡按等待最久排序，悬浮层「待审批」区块用
  const queue = useMemo(
    () => approvalQueue({ approvals, chatId: chat.id, now: Date.now() }),
    [approvals, chat.id],
  )

  // 处理一张待审批卡：走既有审批通道（WS approve 帧 → 服务端 approvals::resolve）。
  // 乐观更新：本地先把卡标成对应结果让它立即从聚合消失；异常时回滚并提示，权威结果仍以服务端 approval 帧为准
  const onResolve = useCallback((id: number, ok: boolean) => {
    const s = getState()
    if (!s.connected) { notice(t('连接已断开，正在重连，请稍后再试')); return }
    const prev = s.approvals[id]
    optimisticApproval(id, { status: ok ? 'approved' : 'rejected' })
    try {
      approve(id, ok, '')
    } catch (e) {
      if (prev) optimisticApproval(id, prev)
      notice((e as Error).message)
    }
  }, [])

  // 未开启团队或还没有巡检结果：不渲染任何东西
  if (!view.visible) return null

  return (
    <div
      className={'patrol-capsule' + (view.hasAttention ? ' warn' : ' ok') + (open ? ' open' : '')}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        className="patrol-capsule-pill"
        onClick={() => setOpen(true)}
        aria-expanded={open}
        aria-label={t('调度员巡检：{label}，任务板：{status}', { label: view.alertLabel, status: view.statusLabel })}
        title={`${view.statusLabel} · ${view.alertLabel}`}
      >
        {view.statusLabel && <span className="patrol-capsule-status">{view.statusLabel}</span>}
        <span className="patrol-capsule-alert">
          <span className="patrol-capsule-dot" aria-hidden="true" />
          <span>{view.alertLabel}</span>
        </span>
      </button>
      {open && (
        <div className="patrol-capsule-pop" role="status">
          <div className="patrol-capsule-head">
            <span>{view.hasAlerts ? t('{n} 项待关注', { n: view.detailLines.length }) : t('任务板一切正常')}</span>
            {view.checkedLabel && <span className="muted small">{view.checkedLabel}</span>}
          </div>
          {view.taskLines.length > 0 && (
            <ul className="patrol-capsule-tasks">
              {view.taskLines.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          )}
          {view.hasAlerts && (
            <ul className="patrol-capsule-list">
              {view.detailLines.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          )}
          {queue.length > 0 && (
            <div className="patrol-approval-block">
              <div className="patrol-approval-head">{t('{n} 个待审批', { n: queue.length })}</div>
              <ul className="patrol-approval-list">
                {queue.map((item) => (
                  <ApprovalRow key={item.id} item={item} onResolve={onResolve} />
                ))}
              </ul>
            </div>
          )}
          <button
            type="button"
            className="patrol-capsule-board"
            onClick={() => window.dispatchEvent(new CustomEvent('osa-open-team-board'))}
          >
            <Icon name="list" size={13} />
            <span>{t('查看任务板')}</span>
          </button>
        </div>
      )}
    </div>
  )
}
