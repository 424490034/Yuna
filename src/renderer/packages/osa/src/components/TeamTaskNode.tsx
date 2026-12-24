import type { TeamTaskView } from '../types'
import { t } from '../i18n'
import { Icon } from '../icons'
import TeamTaskDetail from './TeamTaskDetail'
import {
  formatOwnerPath,
  formatTeamTaskActivityTime,
  formatTeamTaskDependencies,
  formatTeamTaskStatus,
  formatTeamTaskTime,
  taskDetailLines,
  type OwnerPathContext,
} from '../utils/teamTaskTree'
import type { SubagentFlowRow } from '../utils/teamTaskFlow'

// 单张任务卡的属性：卡头与展开详情共用
export interface TeamTaskNodeProps {
  task: TeamTaskView
  // 全量任务列表：展开详情的依赖行要查其他任务的当前状态
  tasks: TeamTaskView[]
  depth: number
  ownerContext: OwnerPathContext
  now: number
  expanded: boolean
  onToggle: (taskId: string, card: HTMLElement | null) => void
  flow: SubagentFlowRow[] | null
}

// 一张任务卡：卡头（状态/编号/标题/owner/依赖/时间）+ 展开详情（含子代理流水）
export default function TeamTaskNode({ task, tasks, depth, ownerContext, now, expanded, onToggle, flow }: TeamTaskNodeProps) {
  // owner 路径：sub 子代理显示为 member-N / sub-N，未认领为空串
  const owner = task.owner ? formatOwnerPath(task.owner, ownerContext) : ''
  // 依赖文案，无依赖为空串
  const deps = formatTeamTaskDependencies(task.dependsOn)
  // title 上的完整活动时间
  const fullTime = formatTeamTaskTime(task.updatedAt)
  // 人可读的最近活动时间
  const activity = formatTeamTaskActivityTime(task.updatedAt, now)
  // 展开时渲染详情行与子代理流水
  return (
    <li className="team-task-node" data-depth={Math.min(depth, 8)} data-task-id={task.id}>
      <div className={`team-task-card${expanded ? ' is-open' : ''}`}>
        <button
          type="button"
          className="team-task-toggle"
          onClick={(event) => onToggle(task.id, event.currentTarget.closest('li'))}
          aria-expanded={expanded}
          title={t(expanded ? '收起详情' : '展开详情')}
        >
          <span className="team-task-head">
            <span className={`team-task-status s-${task.status}`}>{formatTeamTaskStatus(task.status)}</span>
            <span className="team-task-id">{task.id}</span>
            <span className="team-task-title" title={task.title}>{task.title}</span>
            <span className="team-task-rev" title={t('第 {n} 次修订', { n: task.revision })}>{`r${task.revision}`}</span>
            <Icon name="chevron" size={12} className="team-task-chevron" />
          </span>
          <span className="team-task-meta">
            <span className={owner ? 'team-task-owner' : 'team-task-owner unowned'}>
              <Icon name="bot" size={12} />
              <span>{owner || t('未认领')}</span>
            </span>
            {deps && <span className="team-task-deps">{deps}</span>}
            <span className="team-task-time" title={fullTime}>
              <Icon name="clock" size={12} />
              <span>{activity}</span>
            </span>
          </span>
        </button>
        {expanded && <TeamTaskDetail rows={taskDetailLines(task, tasks, ownerContext)} flow={flow} />}
      </div>
    </li>
  )
}
