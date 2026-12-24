import { useMemo, useState } from 'react'
import { useStore } from '../store'
import { t } from '../i18n'
import { Icon } from '../icons'
import { patrolCapsuleView } from '../utils/teamPatrolCapsule'
import type { Chat } from '../types'

// 巡检胶囊属性：当前群聊
interface TeamPatrolCapsuleProps {
  // 当前群聊（决定读哪一份巡检状态、是否显示）
  chat: Chat
}

// 群聊左上角的调度员巡检胶囊：任务三态计数 + 告警文案，悬浮/点击展开明细
export default function TeamPatrolCapsule({ chat }: TeamPatrolCapsuleProps) {
  // 该群最新巡检状态（WS team_patrol 帧更新）
  const patrol = useStore((s) => s.teamPatrol[chat.id])
  // 明细浮层开关（悬浮由 CSS 控制，这里兜底点击切换，触屏也能用）
  const [open, setOpen] = useState(false)

  // 派生视图：是否显示、文案、明细行
  const view = useMemo(
    () => patrolCapsuleView({ patrol, teamEnabled: Boolean(chat.team_enabled) }),
    [patrol, chat.team_enabled],
  )

  // 未开启团队或还没有巡检结果：不渲染任何东西
  if (!view.visible) return null

  return (
    <div
      className={'patrol-capsule' + (view.hasAlerts ? ' warn' : ' ok') + (open ? ' open' : '')}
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
