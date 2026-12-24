import { t } from '../i18n'
import { formatOwnerPath, formatTeamTaskStatus, type OwnerPathContext } from '../utils/teamTaskTree'
import { memberCompletionRate, type TeamMemberStat } from '../utils/teamMemberStats'

// 成员画像属性
interface TeamMemberPortraitProps {
  // team.stats 返回的成员计数与最近任务
  stats: TeamMemberStat[]
  // owner 路径上下文：把成员 id 映成「member-N（真名）」的称呼
  ownerContext: OwnerPathContext
}

// 成员画像：每人完成率 + 三态计数 + 最近任务（只读，数据来自 team.stats）
export default function TeamMemberPortrait({ stats, ownerContext }: TeamMemberPortraitProps) {
  if (!stats.length) return null
  return (
    <div className="team-portrait" aria-label={t('成员画像')}>
      <div className="team-portrait-title">{t('成员画像')}</div>
      <ul className="team-portrait-list">
        {stats.map((row) => (
          <li key={row.id} className="team-portrait-row" data-member-id={row.id}>
            <span className="team-portrait-head">
              <span className="team-portrait-name">{formatOwnerPath(row.id, ownerContext) || row.name}</span>
              <span className="team-portrait-rate" title={t('完成率 = 已完成任务 / 全部任务')}>{t('完成率 {n}%', { n: memberCompletionRate(row) })}</span>
            </span>
            <span className="team-portrait-counts">
              {t('完成 {done} · 进行中 {doing} · 待认领 {todo}', { done: row.completed, doing: row.inProgress, todo: row.pending })}
            </span>
            {!!row.recent?.length && (
              <span className="team-portrait-recent">
                {t('最近：{list}', {
                  list: (row.recent ?? []).map((task) => `${task.id} ${task.title}（${formatTeamTaskStatus(task.status)}）`).join('、'),
                })}
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}
